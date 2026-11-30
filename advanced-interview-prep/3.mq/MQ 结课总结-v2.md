# MQ 结课总结

## 一、核心心智模型

MQ 的大部分机制都在解决四个根问题：

1. **跨系统的两个动作不天然原子**：可能一个成功、一个失败。
2. **故障恢复需要重放**：重放带来重复，不重放可能丢失。
3. **顺序与并行存在结构边界**：Queue/Partition 同时决定两者。
4. **可靠性与可用性需要交换**：等待副本越多，故障时越容易拒绝写入。

遇到任何 MQ 问题，先问：



```text
现在跨了哪两个系统？哪个动作已经提交？哪个动作还没有确认？宕机后从哪里恢复？恢复后会不会重放？重放是否会产生重复副作用？
```

------

## 二、为什么超时重试会产生重复

Producer 发送消息后超时，可能有三种真实情况：



```text
Broker 没收到Broker 已收到，但响应丢失Broker 已收到并处理，响应仍在路上
```

Producer 无法仅凭超时区分它们，因此：

- 不重试：可能丢失；
- 重试：可能重复；
- 查询一次：查询本身也可能超时，不能从根上消除不确定性。

于是得到三种投递语义：



| 语义         | 实现倾向                       | 风险                       |
| :----------- | :----------------------------- | :------------------------- |
| 至多一次     | 不重试，或先确认再处理         | 可能丢失                   |
| 至少一次     | 失败后重试，处理成功后确认     | 可能重复                   |
| Exactly-once | 在特定系统边界内去重和原子提交 | 不能自动覆盖任意外部副作用 |

工程上最常用的可靠组合是：

> **至少一次投递 + 业务幂等。**

------

## 三、完整的可靠消费链

### 1. 消费端为什么必须幂等

典型故障窗口：



```text
拉取消息→ 业务数据库提交→ MQ offset / SUCCESS 尚未确认→ 消费者宕机→ MQ 重投同一消息
```

MQ 不知道业务数据库已经提交，也不会自动回滚它。

标准处理骨架：



```text
开启数据库事务→ 插入 processed_event(event_id)，利用唯一约束→ 更新业务数据→ 提交数据库事务→ 确认 MQ 消费进度
```

如果唯一键冲突，说明目标业务结果已经完成，应跳过重复副作用并正常确认消息，而不是永久重试。

### 2. 三种 ID 不能混用



| 标识                             | 含义                           |
| :------------------------------- | :----------------------------- |
| `orderId`                        | 业务实体，例如一张订单         |
| `eventId`                        | 一次业务事件，例如订单创建事件 |
| `messageId` / `partition+offset` | MQ 中的一次消息记录或投递位置  |

Producer 超时重发可能产生：



```text
相同 eventId不同 messageId 或 Kafka offset
```

因此业务幂等键应由业务控制，不能只依赖 MQ 消息 ID。

------

## 四、Kafka Producer 幂等不等于业务幂等

Kafka Producer 幂等根据：



```text
Producer ID+ Topic Partition+ 生产会话内的批次序列号
```

识别同一生产会话的技术重试。

它不读取消息 JSON，也不知道 `eventId`。

它解决：



```text
Producer 重试两次→ Broker 只保留一条记录
```

它不解决：



```text
两个独立 Producer 发送相同 eventIdConsumer 崩溃后重新读取同一 offsetConsumer 重投导致业务方法执行两次
```

这些仍需业务 `eventId`、唯一约束等机制。

------

## 五、Exactly-once 的真实边界

### Kafka Exactly-once

主要覆盖 Kafka 边界内部，例如：



```text
消费 Kafka 输入→ 更新流处理状态→ 写出 Kafka 输出→ 原子提交相关 offset 和输出
```

它不意味着：



```text
Kafka + 任意外部数据库 + 任意 RPC
```

都自动 exactly-once。

一旦副作用发生在外部系统，仍需：

- 幂等键；
- 唯一约束；
- 事务性写入；
- Outbox/Inbox；
- 或外部系统参与的一致提交协议。

### RocketMQ 事务消息

事务消息解决的是生产端：



```text
本地数据库事务与消息最终是否可见
```

之间的一致性。

流程：



```text
发送 half 消息→ 执行本地事务→ COMMIT / ROLLBACK→ 若 Producer 未确认，Broker 发起回查
```

回查恢复依赖：



```text
Broker 中保存的 half 消息+ 消息里的 orderId 等关联信息+ 数据库中可查询的持久化事务状态+ 原事务 Topic 上在线的 TransactionChecker
```

不需要恢复原 JVM 或原 `Transaction` 对象，也不能通过重新发送一条消息来“恢复旧事务”。

但事务消息提交后，消费端仍是至少一次投递，业务幂等依然需要。

------

## 六、顺序与并行度

### Kafka

同一 key 在 partition 数不变时进入同一 partition：



```text
orderId 作为 key→ 同一订单进入同一 partition→ 获得该 partition 内的顺序
```

同组分配规则：



```text
一个 partition 同一时间只分给组内一个 consumer组内最大活跃 consumer 数 = partition 数
```

因此：

- 3 个 partition、4 个消费者：三个活跃、一个空闲；
- 哪个实例空闲不保证；
- 增加消费者不能突破 partition 上限；
- 增加 partition 可能改变 key 路由，影响既有顺序假设；
- 热点 key 仍受单 partition 串行处理限制。

### RocketMQ FIFO

本次实验使用：



```text
FIFO Topic+ 顺序 ConsumerGroup+ setMessageGroup(orderId)+ 同步完成业务处理后返回消费结果
```

语义是：



```text
同一 MessageGroup 内串行不同 MessageGroup 之间并行
```

顺序消息失败重试可能造成队头阻塞；超过最大重试次数后可能进入死信，后续消息仍可能继续，因此需要死信告警和补偿。

### 一个常见破坏顺序的写法



```text
监听器收到消息→ 扔进业务线程池→ 立即返回 SUCCESS 或提交 offset
```

MQ 认为前一条已经完成，但业务可能尚未执行，后一条消息随即开始，实际完成顺序失去控制。

------

## 七、副本可靠性

### Kafka ISR



```text
AR / Replicas：全部分配副本ISR：当前保持同步的副本Leader：当前主副本
```

`acks=all` 等待的是**当前 ISR**，不是无限等待所有已分配副本。

可靠写入组合：



```properties
replication.factor=3min.insync.replicas=2acks=all
```

实验结果：



| ISR 状态         | 写入结果     |
| :--------------- | :----------- |
| `{1,2,3}`        | 成功         |
| 任意两个同步副本 | 成功         |
| 只剩 Leader      | 失败         |
| ISR 恢复         | 写入恢复成功 |

这条配置表达的是：

> 宁可拒绝写入，也不把只剩 Leader 单份副本的结果报告为可靠成功。

`acks=1` 不会被 `min.insync.replicas=2` 自动升级为 `acks=all`，仍存在异步复制丢数窗口。

### RocketMQ 复制

不能机械套用 Kafka 的 ISR 配置。



| 模式              | 核心语义                                                     |
| :---------------- | :----------------------------------------------------------- |
| 传统 Master/Slave | 异步或按数量同步确认，不能自动选主                           |
| DLedger CommitLog | Raft 多数派提交、自动选主                                    |
| Controller        | 原生数据复制，Controller 管理自动选主，`SyncStateSet` 最接近 ISR |

传统模式中：



```properties
brokerRole=SYNC_MASTERtotalReplicas=2inSyncReplicas=2
```

才表示两副本确认。`inSyncReplicas=1` 时 Master 自己就能满足数量。

同时必须区分：



```text
SYNC_FLUSH / ASYNC_FLUSH：本地刷盘SYNC_MASTER / ASYNC_MASTER：副本复制确认
```

刷盘和复制是正交维度。

------

## 八、延时消息

RocketMQ 5.x 使用：



```java
.setDeliveryTimestamp(未来的毫秒级绝对时间戳)
```

并调用普通：



```java
producer.send(message);
```

延时语义是：



```text
目标时间后最终处理≠ 恰好目标时刻处理
```

实际处理时间还受：

- 定时调度精度；
- Broker 分发；
- 消费堆积；
- 下游耗时；
- 时钟偏差；

影响。

延时关单不能只收到消息就无条件关闭：



```sql
UPDATE ordersSET status = 'CLOSED'WHERE order_id = ?  AND status = 'UNPAID'  AND pay_deadline <= CURRENT_TIMESTAMP;
```

**延时消息是触发器，不是业务状态真相。**

------

## 九、消费堆积

RocketMQ 中：



```text
Diff = Broker Offset - Consumer Offset
```

`Diff` 是尚未确认的位点差，其中可能包含：



```text
已投递但未确认的 Inflight 消息+ 尚未投递的消息
```

因此：



```text
Inflight 是 Diff 的子集
```

堆积变化由速率决定：



```text
生产速率 > 消费确认速率 → lag 上升生产速率 = 消费确认速率 → lag 大致稳定生产速率 < 消费确认速率 → lag 下降
```

排查顺序：

1. 生产是否突然增大；
2. 下游是否变慢；
3. 是否失败重试或队头阻塞；
4. 是否频繁 rebalance；
5. 消费线程是否不足；
6. partition 数是否限制并行度；
7. 是否存在热点 key。

**CPU 空闲不代表消费产能充足。** 消费者可能一直在等待数据库、HTTP、锁或连接池。

------

## 十、本次实验最终证明了什么



| 实验                | 证明的结论                                 |
| :------------------ | :----------------------------------------- |
| RocketMQ 处理后宕机 | 同一消息会重投，业务可能执行两次           |
| H2 唯一约束幂等     | 重投仍发生，但重复副作用被阻止             |
| FIFO 两个订单       | 同组有序，组间并行                         |
| RocketMQ 事务回查   | 新 Producer 可依据数据库恢复旧 half 消息   |
| 延时消息            | 实际处理时间可以晚于目标时间               |
| RocketMQ lag        | 停止消费者后形成 200 条堆积，恢复后排空    |
| Kafka offset 重投   | 同一 `partition+offset` 会再次投递         |
| Kafka 幂等消费      | 第二次 `DUPLICATE_SKIPPED`，积分不重复增加 |
| Kafka ISR           | ISR=2 可写，ISR=1 在最低副本要求下拒绝写入 |
| Kafka 并行度        | 3 partition、4 consumer 只有一个空闲       |
| 热点 key 推导       | 增加消费者不能拆分一个严格有序的热点 key   |

------

## 十一、生产订单链的最终设计



```text
Producer：稳定 eventId+ orderId 作为顺序 key+ Kafka acks=all / 合适的副本配置+ 超时按结果未知处理
Broker：足够副本+ 最低同步副本要求+ 刷盘与复制策略分别核对
Consumer：eventId 唯一约束+ 去重记录与业务更新同事务+ 业务提交后再推进消费进度+ 不提前异步确认
顺序：同一订单固定顺序边界+ 顺序失败、重试、死信和补偿机制
运维：监控 lag、Inflight、重试、死信、下游耗时+ 定期做宕机和副本故障演练
```

最终应形成的判断不是“Kafka 或 RocketMQ 是否保证不丢、不重、有序”，而是：

> **哪一段由 MQ 保证，哪一段由数据库保证，哪一段需要业务补偿；发生故障后，系统从哪份持久化状态恢复。**