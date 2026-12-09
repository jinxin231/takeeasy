# 07 NIO：手撸一个简易的主从多 Reactor 线程模型

> 来源：[极客时间《中间件核心技术与实战》丁威（基础篇 07）](https://time.geekbang.org/column/article/532729)
> 整理日期：2026-12-09

---

## 一、内容总结

本讲围绕一个问题展开：**如何用少量线程服务大量网络连接？**

答案是：

> **用非阻塞 Channel 避免线程空等，用 Selector 只处理就绪事件，再用主从 Reactor 将连接接入、网络读写和业务计算分离开。**

### 1. 先区分 IO 的两个阶段

一次网络读取可抽象为两个阶段：

1. **等待数据就绪**：数据到达网卡、内核协议栈， socket 变得可读；
2. **复制数据**：应用程序发起 read，把数据从内核缓冲区复制到用户缓冲区。

由此区分几个概念：

| 模型 | 等待数据阶段 | 数据复制阶段 |
|---|---|---|
| BIO | 阻塞等待 | 当前线程同步完成复制 |
| NIO | 未就绪时 read 立即返回 | 当前线程仍同步完成复制 |
| AIO | 提交操作后不等待 | 完成后由系统通知，应用程序读取结果 |

“同步/异步”与“阻塞/非阻塞”不是同一维度。Java NIO 通常称**同步非阻塞 IO**，因为真正读取和复制数据时仍由调用线程执行。

### 2. BIO：连接与线程绑定

BIO 常见模型是一连接一线程：

```text
客户端连接 → 分配线程 → read 阻塞等待 → 数据到达 → 读取并处理
```

大量连接长时间不发数据时，线程仍然被占用。线程数增长会带来内存、上下文切换和调度成本，所以不适合海量长连接。

但 BIO 不是“落后就不可用”：

- 编程模型简单，调用顺序直观；
- 少量连接下性能未必差；
- 阻塞天然限制单连接的请求推进速度；
- 配合有界连接池，能形成明确的客户端容量边界。

MySQL 驱动常采用阻塞式请求—响应模型，与数据库连接池配合，业务线程拿到连接后发送 SQL、等待结果、归还连接。它首先服务于有限连接和事务调用语义，而不是海量长连接。

> 不能由此推出“NIO 客户端会无节制发送请求”。请求并发是否受控取决于协议和客户端实现，NIO 本身既不是背压，也不会自动破坏背压。

### 3. NIO 三组件

| 组件 | 作用 |
|---|---|
| Channel | 非阻塞网络连接通道，如 ServerSocketChannel、SocketChannel |
| Buffer | 承载读写数据，维护 position、limit、capacity 等状态 |
| Selector | 监听多个 Channel 的 ACCEPT、CONNECT、READ、WRITE 就绪事件 |

没有 Selector 时，应用程序需要反复调用 read 检查各连接是否可读；有 Selector 后：

```text
Channel 注册感兴趣事件
  → 线程调用 select/select(timeout)
  → 内核返回就绪事件集合
  → 只处理真正有事件的 Channel
```

NIO 的优势不是“数据不再经过带宽”，而是**线程不再随空闲连接数量膨胀**。

就绪也不等于完整请求已经到达：socket 可读只说明有数据可读取，应用仍要处理半包、粘包和多次读取。

#### 3.1 底层多路复用演进：`select` / `poll` / `epoll`

JDK `Selector` 在 Linux 下底层默认基于 `epoll`，它相比早期 `select`/`poll` 解决了连接数上限与无效扫描问题：

| 机制 | fd 数量限制 | 每次调用 fd 拷贝 | 内核检测复杂度 | 底层结构 |
|---|---|---|---|---|
| `select` | 受 `FD_SETSIZE` 限制（常见 1024） | 每次全量拷贝到内核 | O(n) 轮询全部 fd | 定长位图 |
| `poll` | 无硬限制 | 每次全量拷贝到内核 | O(n) 轮询全部 fd | 动态数组/链表 |
| `epoll` | 仅受系统最大 fd 限制 | `epoll_ctl` 注册一次即可，无需每次全量拷贝 | O(活跃事件数) | **红黑树**管全量 fd + **就绪链表**回调 |

- **红黑树 + 回调**：`epoll` 用红黑树高效增删注册的 fd（联动 [04 红黑树](../04-red-black-tree/04-red-black-tree.md)），网卡数据到达时通过回调 `ep_poll_callback` 将就绪 fd 挂入就绪链表，`epoll_wait` 直接返回就绪链表即可；
- **LT（水平触发）vs ET（边缘触发）**：LT 只要缓冲区还有未读数据就会持续通知（JDK NIO 默认，编程容错率高）；ET 只在状态变化瞬间通知一次，必须一次性循环读到 `EAGAIN`（减少重复通知，Netty Linux Native Epoll 支持）；
- **JDK NIO 的 epoll 空轮询 Bug**：Linux 某些场景下 `epoll_wait` 可能在无事件时提前返回 0，导致 `select()` 死循环空转 CPU 100%。Netty 的做法是统计短时间内连续空轮询次数（默认超过 512 次），自动新建 `Selector` 并迁移 Channel。

#### 3.2 `ByteBuffer` 的读写切换陷阱

JDK `ByteBuffer` 只用单一 `position` 指针配合 `limit`、`capacity`，读写切换极易出错：

- 写完准备读：必须调用 `flip()`（`limit = position; position = 0`）；
- 半包解析完一批字节、还剩半截未读字节时：不能调用 `clear()`（会直接丢弃剩余字节），必须调用 `compact()` 将未读字节挪到数组头部再继续写。这也是下一讲 Netty 引入双指针 `ByteBuf`（`readerIndex` / `writerIndex`）的直接动因。

### 4. 为什么需要 Reactor

NIO 只提供 Channel、Buffer、Selector 等机制，没有规定线程如何分工。Reactor 是基于事件分发的线程模型：

```text
IO 就绪事件 → Reactor 事件循环 → 分发给对应 Handler
```

从简单到高并发，Reactor 有三种经典演进形态：

| 形态 | 线程分工 | 优点 | 瓶颈与代表 |
|---|---|---|---|
| **单 Reactor 单线程** | 1 个线程包办 accept、read/write 和业务计算 | 无锁、无线程切换，模型最简单 | 无法利用多核，单次慢业务阻塞全部连接（如 Redis 6.0 前，见 [redis-core-tech 03 讲](../../../redis-core-tech/1.fundamentals/03-io-model/03-io-model.md)） |
| **单 Reactor 多线程** | 1 个 IO 线程负责 accept + 读写，业务交给线程池 | 业务可并行利用多核 | 高并发建连/大流量读写时，单个 IO 线程成为瓶颈 |
| **主从多 Reactor** | Main Reactor 只做 accept，Sub Reactor 组做读写，业务线程池做计算 | 接入、IO、计算彻底隔离，充分利用多核 | 实现复杂度最高（Netty、RocketMQ、Dubbo 标准模型） |

主从多 Reactor 进一步拆分职责：

| 角色 | 主要职责 |
|---|---|
| Acceptor / Main Reactor | 监听端口、处理 OP_ACCEPT、接收新连接 |
| Sub Reactor / IO 线程组 | 管理已接入连接，处理 OP_READ、OP_WRITE |
| 编解码器 | 将字节流切分为完整消息，并与业务对象互转 |
| 业务线程池 | 执行耗时业务、数据库访问、下游 RPC 等 |

典型链路：

```text
启动监听
  → Main Reactor 接收连接
  → 按轮询等策略选择一个 Sub Reactor
  → SocketChannel 在该 Sub Reactor 上注册 OP_READ
  → 读事件就绪 → 读取字节 → 解码出完整请求
  → 短任务可直接在 IO 线程执行
  → 慢任务提交业务线程池
  → 业务完成 → 将写任务交回该连接所属 IO 线程
  → 编码并写回客户端
```

### 5. 为什么同一个 Channel 固定给一个 IO 线程

连接绑定到固定事件循环后，该连接的读、写、状态变更由同一线程串行处理：

- 减少并发修改 SelectionKey 和连接状态的复杂度；
- 保证同连接上的协议处理顺序；
- 减少锁竞争和线程切换；
- 让连接上下文可以安全地依附于事件循环。

业务线程算完结果后，不应随意从任意线程直接操作 NIO Channel，而应向所属 IO 线程提交写任务，由它统一编码、写 socket 和管理写事件。

### 6. 编解码和业务处理放在哪里

没有绝对规则，按任务成本决定：

| 任务类型 | 常见选择 |
|---|---|
| 心跳 ping/pong、极短内存操作 | 可直接在 IO 线程执行 |
| 轻量协议解析 | 通常在 IO 线程或 Pipeline 中执行 |
| 数据库、HTTP、磁盘 IO、复杂计算 | 提交独立业务线程池 |
| 可能无限等待的第三方调用 | 必须隔离，并设置超时和容量限制 |

IO 线程的核心约束是：**不能阻塞、不能长时间执行单任务**。一个 Sub Reactor 上的多个 Channel 由同一线程串行处理，任何慢操作都会放大为其他连接的延迟。

### 7. 手写 Reactor 的生产级缺口

课程示例适合理解模型，但不能原样用于生产。至少需要补齐：

- 跨线程注册时唤醒 Selector，避免 `select()` 一直睡眠；
- 使用线程安全任务队列，并控制任务队列容量；
- 正确处理 `read()` 返回 0 和 -1，-1 表示对端关闭；
- 读取循环、半包缓存、协议解码和非法包处理；
- `ByteBuffer.flip()` 等读写模式切换；
- 非阻塞写可能只写一部分，保存剩余 Buffer；
- 仅在写不出去时关注 OP_WRITE，可写后及时取消，避免写事件空转；
- 连接关闭、异常清理、SelectorKey 取消和资源释放；
- 业务线程池有界化、超时、拒绝和优雅关闭；
- 单个 Channel 的读取公平性，避免大请求长期独占 IO 线程。

Netty 等框架的价值，就在于把这些高频陷阱沉淀为成熟组件。

---

## 二、设计问答 Q&A

### Q1：NIO 为什么能用少量线程支撑大量连接？

线程不再阻塞在某个连接上等待数据，而是阻塞在 Selector 的事件等待上。一个线程可以监听许多 Channel，只有连接出现读、写等就绪事件时才处理。资源消耗更接近“活跃事件数”，而不是“总连接数”。

但如果所有连接都持续高活跃，瓶颈仍会转移到 CPU、带宽和业务处理能力；NIO 不是无限扩容手段。

### Q2：为什么 NIO 不适合简单理解为“大请求场景”？

问题不是 NIO 无法处理大请求，而是单个事件循环串行处理多个 Channel：大请求需要更多读取、复制、解码和内存分配，容易延长其他连接的等待时间。大请求还会带来带宽和堆内存压力，这些问题与 BIO/NIO 无关。

Netty 可通过 `maxMessagesPerRead` 等机制限制单次事件循环中每个 Channel 的读取次数，提升公平性，但不会降低总带宽和总数据量。

### Q3：Selector 为什么比应用程序轮询高效？

应用轮询需要不断遍历连接并发起系统调用，即使大多数连接没有数据也消耗 CPU。Selector 将就绪监测交给操作系统，由 epoll 等机制返回活跃事件，应用只处理有效工作。它减少的是无效轮询和线程空等，不是消除所有系统调用。

### Q4：Main Reactor 为什么通常线程很少？

Main Reactor 主要负责 accept，不处理具体请求数据。accept 路径短且可集中管理，一个监听端口通常少量线程足够。真正耗时的读写和业务处理分给 Sub Reactor 与业务线程池，避免新连接接入受慢请求影响。

### Q5：为什么业务结果要交回原 IO 线程写出？

因为连接由所属事件循环管理。回到原线程可以串行维护写缓冲、SelectionKey 和连接状态，避免多个业务线程并发写同一 Channel 导致协议交织和状态竞争。跨线程任务提交必须有正确的唤醒与内存可见性保障。

### Q6：Reactor 和 Proactor 的核心差别是什么？

Reactor 通知“现在可以读写了”，应用程序仍主动调用 read/write 完成操作；Proactor 通知“异步操作已经完成”，应用程序接收完成结果。前者围绕就绪事件，后者围绕完成事件。

---

## 三、实践要点

### 1. NIO 读写不是一次调用就结束

```java
int n = channel.read(buffer);
if (n > 0) {
    // 只读到了当前可用的一部分字节，交给累积缓冲和协议解码器
} else if (n == 0) {
    // 当前没有更多数据，等待下一次读就绪
} else {
    // n == -1：对端正常关闭，清理连接
}
```

写入同理：`write()` 返回值小于 Buffer 剩余量时，需要保留未写部分，等待下一次可写事件。

### 2. OP_WRITE 不应长期注册

socket 大多数时间都可写，长期关注 OP_WRITE 可能让事件循环不断收到写就绪。正确策略是：

```text
正常写入成功 → 不关注 OP_WRITE
写缓冲区已满、数据未写完 → 注册 OP_WRITE
剩余数据写完 → 取消 OP_WRITE，恢复 READ
```

### 3. 为事件循环设置“不能做什么”

- 不同步访问数据库；
- 不调用无超时的远程接口；
- 不执行无限循环或大规模序列化；
- 不在共享业务线程池中无限排队；
- 不忽略关闭和异常；
- 不让单个 Channel 长期垄断循环。

### 4. 学习手写 Reactor 的正确顺序

1. 单线程 Selector 完成 accept/read/write；
2. 拆出 Main Reactor 与 Sub Reactor；
3. 增加长度字段协议，处理半包和粘包；
4. 增加业务线程池及跨线程写回；
5. 增加背压、关闭、超时和异常处理；
6. 最后对照 Netty 的 EventLoop、Pipeline 和 ByteBuf 理解框架封装。

---

## 四、深入追问

### Q1：NIO 的高性能来自哪里？

来自三个方面：非阻塞减少线程空等，多路复用减少无效轮询，事件循环让少量线程持续处理有效事件。真正的吞吐还取决于协议解析、内存分配、业务耗时和背压。只把 Socket 改为非阻塞，并不会自动得到高性能服务。

### Q2：为什么业务线程池也不能无限扩容？

业务线程池只是将慢操作移出 IO 线程，并没有让下游变快。若无界排队，结果只是从“IO 延迟”变成“内存积压和请求超时”。因此业务池也需要有界队列、拒绝策略、超时和按业务隔离（联动 [05 多线程](../05-multithreading-patterns/05-multithreading-patterns.md)）。

### Q3：Netty 与本讲模型如何对应？

| 本讲概念 | Netty 对应 |
|---|---|
| Main Reactor | boss EventLoopGroup |
| Sub Reactor | worker EventLoopGroup |
| 单个 IO 线程 | EventLoop |
| Channel 状态与事件 | Channel、ChannelHandlerContext |
| 编解码与业务处理链 | ChannelPipeline |
| Buffer | ByteBuf |
| 跨线程任务提交 | EventLoop.execute/submit |

> **跨讲串联**：Netty 对本讲所有生产级缺口的具体工程封装见 [08 Netty](../08-netty-network-protocol/08-netty-network-protocol.md)；消息队列场景下的高性能网络模型与零拷贝实践可对照 [mq-deep-dive 04 讲：高性能网络](../../../mq-deep-dive/02-fundamentals/04-high-performance-network/04-high-performance-network.md)。

### Q4：面试中如何概括本讲？

> BIO 的阻塞模型简单，适合有限连接；NIO 用非阻塞 Channel 和 Selector 将线程从连接中解放出来，适合大量长连接。主从 Reactor 在此基础上做职责拆分：Main Reactor 接收连接，Sub Reactor 固定管理一组连接的读写，慢业务转交独立线程池。生产实现的关键不是 select 调用，而是半包粘包、部分写入、OP_WRITE 管理、连接关闭、背压和 IO 线程不能阻塞。
