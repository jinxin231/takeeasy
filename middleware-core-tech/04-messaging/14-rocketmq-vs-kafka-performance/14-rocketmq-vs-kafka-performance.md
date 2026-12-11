# 14 性能之道：RocketMQ 与 Kafka 高性能设计对比

> 来源：[极客时间《中间件核心技术与实战》丁威（实战篇·消息中间件 14）](https://time.geekbang.org/column/article/541813)
> 整理日期：2026-12-10

---

## 一、内容总结

本讲可从三个维度比较：

> **文件布局决定 IO 形态，写入路径决定复制与刷盘成本，客户端批处理决定吞吐与延迟的取舍。**

但“Kafka 永远比 RocketMQ 快”不是通用结论。性能依赖版本、磁盘、Topic/Queue 数量、消息大小、副本与刷盘配置，必须基于同一可靠性级别压测。

### 1. Kafka：Topic + Partition 的日志布局

Kafka 每个 Topic 可包含多个 Partition，每个 Partition 是有序、不可变的日志，并由多个 Segment 文件组成：

```text
Topic A
  ├─ Partition 0 → Broker 1 Leader，Broker 2/3 Follower
  ├─ Partition 1 → Broker 2 Leader，Broker 1/3 Follower
  └─ Partition 2 → Broker 3 Leader，Broker 1/2 Follower
```

- 单个分区内顺序写；
- 分区 Leader 通常承担读写，Follower 复制日志；
- 分区副本提供故障切换；
- 负载均衡很大程度取决于分区及 Leader 分布。

大量分区同时写入会形成多个文件写入流。适度并行可利用多盘和多核，过多分区也可能增加文件句柄、元数据、恢复时间和 IO 离散程度。

### 2. RocketMQ：CommitLog + ConsumeQueue

RocketMQ 将同一 Broker 上不同 Topic 的消息顺序追加到 CommitLog：

```text
所有 Topic 消息 → CommitLog（消息主体，全局顺序追加）
                       ↓ 异步构建索引
                 ConsumeQueue（Topic/QueueId 消费索引）
```

ConsumeQueue 的定长条目记录 CommitLog 物理偏移量、消息长度和 Tag HashCode，消费时先定位索引，再读取消息主体。

优点：

- 写入路径统一，Topic 数量增加不会改变 CommitLog 的全局追加模型；
- 新增 Queue 主要影响新消息路由，不需要像搬迁分区日志那样搬移全部历史数据。

潜在限制：

- 单一 CommitLog 写入链路和锁竞争可能限制并行度；
- 单写流不一定能充分利用高队列深度 SSD；
- ConsumeQueue 与 CommitLog 分离，消费需要索引与主体读取协作。

RocketMQ 4.5+ 的 DLedger 多副本与传统 Master-Slave 复制要区分，副本协调粒度不能直接简单等同于 Kafka 分区副本。

### 3. ACK、复制与刷盘是不同维度

Kafka 常见 ACK：

| 配置 | 语义 | 风险与成本 |
|---|---|---|
| `acks=0` | 不等 Broker 响应 | 延迟低，发送结果不确定 |
| `acks=1` | Leader 接收并写入本地日志后响应 | Leader 故障时可能丢失，不等于已刷盘 |
| `acks=all/-1` | 等待当前 ISR 中副本确认 | 延迟更高，需配合 `min.insync.replicas` 等配置 |

**acks=all 不是等待集群所有 Follower，而是等待当前 ISR 集合。**

RocketMQ 需要分别考虑：

- 同步/异步复制：数据是否等待副本；
- 同步/异步刷盘：数据是否等待持久化；
- oneway：只发送，不等待结果。

复制解决副本故障，刷盘解决单机掉电持久性，两者不能互相替代。数据可从 binlog、业务库或上游日志重放时，可以适当降低同步级别；不可重建的核心交易数据则应优先保证可靠性。

### 4. PageCache、mmap、FileChannel 与零拷贝

RocketMQ 常见写入路径：

- 默认使用内存映射，将消息写入映射文件对应的 PageCache，再按刷盘策略持久化；
- 开启 `transientStorePoolEnable` 后，可先写堆外内存池，再批量提交到 FileChannel，之后刷盘。

Kafka 同样利用 PageCache、顺序日志和批量 IO。零拷贝最典型的收益出现在**日志读取后发送给消费者**的路径，减少内核与用户态之间的数据复制；不能把 `FileChannel.transferTo` 简单描述为“所有消息写入日志都必然比普通 write 快”。

原文提到的“超过 64K 后 sendfile 更优”只能视为特定环境与版本下的压测经验，不是跨硬件、JDK 和内核成立的固定阈值。

### 5. Kafka 客户端：按分区积累批次

Kafka Producer 的核心是 `RecordAccumulator + Sender`：

```text
业务线程 producer.send(record)
  → 序列化、分区
  → 按 Broker/Partition 放入 ProducerBatch
  → Sender 线程合并请求并发送
  → Broker ACK 后完成 Future
```

关键参数：

- `batch.size`：单批次目标大小，批次满了可立即发送；
- `linger.ms`：批次愿意等待更多消息的最长时间，**不是每批必须等待的最小时长**；
- `buffer.memory`：客户端总缓冲上限；
- `max.in.flight.requests.per.connection`：在途请求数，影响吞吐和顺序；
- `acks`：Broker 确认级别。

批处理通过摊薄网络请求、压缩和系统调用成本提高吞吐，但会增加等待时间。`linger.ms=0` 表示不主动等待积累，批次较大或分区繁忙时仍可能形成批量。

`producer.send()` 默认是异步操作，返回 Future 代表消息已进入客户端发送流程，不等于 Broker 已确认。若业务只把它当成功就进程退出，缓冲区中未发送消息可能丢失；需要结果时应使用回调或 Future，并正确关闭 Producer 以排空缓冲。

### 6. RocketMQ 客户端与批处理

RocketMQ 常见同步发送路径是选择 Topic Queue、发送请求、等待 SendResult，也支持异步、oneway 和批量消息能力。不能将对比简化成“Kafka 有批量，RocketMQ 没有”。

差异更在于默认使用方式和生态：

- Kafka Producer 天然围绕分区批次积累设计；
- RocketMQ 业务消息常见单条同步/异步发送，更强调业务语义；
- Kafka 客户端提前完成序列化、分区和批次编码，可减少 Broker 合并与编码压力。

### 7. 统一对比

| 维度 | Kafka | RocketMQ |
|---|---|---|
| 主存储单位 | Partition 日志 | Broker 级 CommitLog |
| 消费定位 | Partition + offset | ConsumeQueue → CommitLog |
| 写入形态 | 每分区顺序写，多分区并行 | 全局顺序追加，写链路集中 |
| 客户端 | 分区批次、压缩、Sender 线程 | 单条/批量、同步/异步/oneway |
| 可靠性调节 | acks、ISR、副本、刷盘相关配置 | 主从/DLedger 复制、刷盘策略 |
| 扩展运维 | 分区/副本分布和重平衡重要 | Queue 扩展较轻，但存量数据不会自动重分布 |
| 性能倾向 | 高吞吐批量数据管道优势明显 | 业务消息与功能语义更突出 |

---

## 二、设计问答 Q&A

### Q1：顺序写为什么快？

顺序写减少机械磁盘寻道，也便于文件系统和 PageCache 聚合 IO。但 SSD 没有机械寻道，仍受写入并行度、队列深度、控制器和文件系统影响。因此“顺序写在所有磁盘上都最快”并不成立，单顺序写流还可能无法充分利用 SSD。

### Q2：为什么 RocketMQ 增加 Queue 不等于历史数据迁移？

Queue 是消费路由与索引结构，消息主体统一在 CommitLog。增加 Queue 后新消息可路由到新 Queue，旧消息仍留在原位置，不需要按 Queue 重写历史日志。Kafka 增加 Partition 也不会自动搬移旧消息，但副本重分配和分区 Leader 均衡会涉及实际日志搬迁，两类运维操作要区分。

### Q3：为什么 acks=all 仍要配置 min.insync.replicas？

ISR 缩小时，acks=all 可能只等待当前仍在 ISR 中的少数副本。`min.insync.replicas` 约束可接受写入的最小同步副本数，避免在副本过少时仍以高可用名义接受数据。可靠写入需要 ACK、ISR 和副本部署共同设计。

### Q4：为什么批量会提高吞吐却增加延迟？

批量摊薄每次网络请求、压缩和系统调用的固定成本，提高单连接传输效率；但消息需要等批次填满或 linger 到期，增加发送前等待。可靠性上，客户端缓冲也引入了“尚未发送但进程崩溃”的风险，因此必须明确 Future 和关闭语义。

### Q5：如何公平比较两款 MQ 的性能？

保持消息大小、生产消费比例、分区/队列数、副本数、ACK、刷盘、压缩和硬件一致，同时测量：

- 吞吐；
- P50/P95/P99 RT；
- Broker CPU、磁盘 util、PageCache；
- 故障切换与恢复时间；
- 积压下读写相互影响。

只比“异步、无副本”下的峰值 TPS，对核心生产系统没有意义。

---

## 三、实践要点

- **先确定可靠性级别，再压测性能**，不要拿不同 ACK/刷盘配置的结果横比。
- **Kafka 按分区评估并行度**，分区过少限制扩展，过多增加元数据与恢复成本。
- **Producer 必须处理异步结果与关闭流程**，关键业务不能只看 send 方法是否返回。
- **谨慎调大 linger.ms 和缓冲区**，同时监控客户端待发送量与最老批次等待时间。
- **RocketMQ 关注 CommitLog 写入与 ConsumeQueue 分发延迟**，不能只看 Broker 总 TPS。
- **可重放日志与不可重建交易数据采用不同持久化策略**，避免一刀切。
- **零拷贝是减少某段数据复制，不是整个系统没有拷贝**，要结合具体读写路径分析。

---

## 四、深入追问

### Q1：存储模型为什么会影响功能与运维？

Kafka 的分区日志天然提供分区内顺序、offset 消费和分区副本；RocketMQ 的全局 CommitLog 统一写入，ConsumeQueue 则提供更灵活的 Topic/Queue 消费索引。存储模型决定了扩容、故障恢复、消费定位和消息检索的成本，不只是影响磁盘 TPS。

### Q2：如何理解“吞吐、延迟、可靠性”三角关系？

等待更多副本、同步刷盘会提高可靠性但增加延迟；客户端 linger 和批量提高吞吐但增加等待；oneway、异步刷盘降低延迟却扩大故障丢失窗口。架构调优不是找最高 TPS，而是为每类业务选择可接受的组合。

### Q3：面试中如何概括本讲？

> Kafka 以 Topic/Partition 日志组织数据，单分区顺序写，多分区和客户端批次有利于吞吐；RocketMQ 将消息统一顺序写入 CommitLog，再用 ConsumeQueue 建立消费索引，写入模型统一、Queue 扩展轻，但单写链路可能限制并行。Kafka acks=all 等待 ISR 而非所有副本，RocketMQ 的复制和刷盘也要分开配置。性能对比必须在同一可靠性级别下进行，客户端批处理、PageCache 和零拷贝都只是具体手段。
