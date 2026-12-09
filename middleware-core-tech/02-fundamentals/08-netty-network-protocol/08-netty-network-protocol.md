# 08 Netty：如何优雅地处理网络读写，制定网络通信协议？

> 来源：[极客时间《中间件核心技术与实战》丁威（基础篇 08）](https://time.geekbang.org/column/article/533590)
> 整理日期：2026-12-09

---

## 一、内容总结

本讲将网络编程拆成四件相互独立又必须协作的事：

1. **协议**：如何从 TCP 字节流中识别完整请求；
2. **线程模型**：连接接入、网络读写和业务计算分别由谁执行；
3. **读写机制**：如何处理部分读取、部分写入和读写事件；
4. **资源治理**：缓冲区、连接、队列和异步结果如何释放与限流。

Netty 的价值不是替业务发送请求，而是把这些底层复杂问题封装为可组合的框架能力。

### 1. TCP 为什么会有半包与粘包

TCP 向上提供的是**字节流**，不保留应用层消息边界。发送端连续写入两个请求：

```text
请求 A：0110
请求 B：00110011
```

接收端可能分多次读到：

```text
011 | 000 | 110011
```

也可能一次读到：

```text
011000110011
```

一次 read 的数量受当前内核可读字节、应用缓冲区大小和读取时机影响。应用不能假设“一次 write 对应一次 read”。

- **半包**：一个完整消息被拆到多次读取中；
- **粘包**：多个消息出现在同一次读取结果中。

二者本质相同：**应用层缺少消息边界。**

### 2. Header + Body：给字节流划边界

常见边界方案：

| 方案 | 优点 | 缺点 |
|---|---|---|
| 固定长度 | 解析简单 | 浪费空间，不适合变长消息 |
| 特殊分隔符 | 灵活直观 | 要处理转义，扫描成本较高 |
| 长度字段 | 边界明确，适合二进制协议 | 要校验长度合法性，防止恶意大包 |

经典协议结构：

```text
┌────────────── Header ──────────────┐  ┌──── Body ────┐
│ magic / version / type / requestId │  │ 业务序列化数据 │
│ bodyLength                         │  │              │
└────────────────────────────────────┘  └──────────────┘
```

RPC 协议通常还需要：

- 魔数：快速识别非法协议；
- 版本：支持协议演进；
- 消息类型：请求、响应、心跳、oneway；
- 序列化类型：JSON、Hessian、Protobuf 等；
- requestId：匹配同一条连接上的请求与响应；
- bodyLength：切分消息并限制最大包长；
- 状态码：响应中表达成功或失败。

解码流程：

```text
累积缓冲区可读字节 < Header 长度 → 保留数据，等待下次读取
解析 Header，校验 magic、版本、bodyLength 上限
可读字节 < Header + Body → 保留数据，等待下次读取
读取一个完整包 → 交给后续 Handler → 继续解析剩余字节
```

Netty 可用 `LengthFieldBasedFrameDecoder` 等现成解码器完成帧切分，不必从零维护所有累积逻辑。

### 3. Netty 主从 Reactor 模型

```text
Boss EventLoopGroup
  └─ accept 新连接
       ↓
Worker EventLoopGroup
  └─ 每个 Channel 注册到固定 EventLoop
       ↓
ChannelPipeline
  ├─ 解码器
  ├─ 业务 Handler
  └─ 编码器
       ↓
慢业务可转交 DefaultEventExecutorGroup 或独立业务线程池
```

核心概念：

| 概念 | 作用 |
|---|---|
| EventLoopGroup | 管理一组 EventLoop |
| EventLoop | 单线程事件循环，处理 IO 事件与普通任务 |
| Channel | 一个网络连接及其配置、状态和读写能力 |
| ChannelPipeline | Handler 责任链 |
| ChannelHandler | 处理入站、出站或业务事件 |
| ByteBuf | Netty 的可引用计数缓冲区 |
| ChannelFuture / Promise | 表示异步 IO 操作及结果 |

**一个 Channel 的生命周期内固定属于一个 EventLoop**，该连接的事件循环操作由此线程串行执行。其他线程调用 writeAndFlush 时，Netty 会将任务提交到对应 EventLoop，而不是让多个线程同时修改底层 IO 状态。

> Worker 默认线程数通常按 `CPU 核数 × 2` 计算，并非简单等于 CPU 核数；Boss 线程数取决于应用构造参数，RocketMQ 等框架常显式设为 1。

#### ChannelPipeline 的事件传播方向与写回陷阱

`ChannelPipeline` 本质是双向链表（`HeadContext ⇄ Handler1 ⇄ Handler2 ⇄ ... ⇄ TailContext`）：

- **Inbound（入站事件，如读数据）**：从 `Head → Tail` 正向传播；
- **Outbound（出站事件，如编码、写数据）**：从 `Tail → Head` 逆向传播；
- **`ctx.writeAndFlush()` vs `ctx.channel().writeAndFlush()`**（实战高频坑）：
  - `ctx.writeAndFlush()` 从**当前 Handler 往前**找 Outbound Handler，如果编码器注册在当前 Handler 之后，就会被跳过导致数据未编码；
  - `ctx.channel().writeAndFlush()` 从 **`TailContext` 开始**走完整出站链路，更安全但多经过几层传播。编写 Handler 时务必明确编码器与业务 Handler 的注册顺序。

### 4. Netty 网络读流程

可将 `AbstractNioByteChannel` 的读取主流程概括为：

```text
读事件就绪
  → 根据 RecvByteBufAllocator 分配 ByteBuf
  → 循环调用 SocketChannel.read
      ├─ > 0：pipeline.fireChannelRead(byteBuf)
      ├─ = 0：本次无更多数据，结束读取
      └─ < 0：对端发送方向关闭，进入关闭处理
  → 控制 maxMessagesPerRead，防止单连接长期占用 EventLoop
  → pipeline.fireChannelReadComplete()
  → 记录读取量，调整后续接收缓冲区大小
  → 根据 autoRead 决定是否继续读取
```

#### 为什么限制读取次数

同一 EventLoop 串行服务多个 Channel。如果某连接一次读取无限循环，其他连接就会延迟。默认 `maxMessagesPerRead` 等限制提供公平性，让大请求可以跨事件循环继续处理。

#### 为什么动态调整接收缓冲区

- 固定分配过大：浪费内存；
- 固定分配过小：频繁扩容、读取次数增加；
- 动态策略：参考历史读取量，在内存与读取效率之间调整。

### 5. 读事件不是一次性注册

NIO 的 interestOps 注册不会在触发一次后自动失效。Selector 每次返回的是当前就绪状态，Channel 对 READ 的兴趣会保留，直到主动修改。

Netty 的 `autoRead` 是流量控制机制：

- `autoRead=true`：保持读兴趣，数据到达后持续处理；
- `autoRead=false`：按需移除读兴趣，由应用显式调用 `read()` 恢复；
- 下游处理不过来时，可暂停读事件，避免数据不断进入应用内存。

因此不能表述为“事件触发后注册自动失效，只能重新注册”。

### 6. Netty 网络写流程

`writeAndFlush()` 可拆为：

```text
write：把消息转换为待写项，加入 ChannelOutboundBuffer
flush：在 EventLoop 中尝试将待写数据刷入 Socket
```

底层写流程：

```text
取 ChannelOutboundBuffer
  → 调用 SocketChannel.write / gathering write / FileRegion transferTo
  → 数据全部写完：清理 OP_WRITE
  → write 返回 0：socket 发送缓冲区已满，注册 OP_WRITE
  → 达到写循环上限但未写完：安排后续 flush 任务，避免独占 EventLoop
```

**写之前不需要先注册 OP_WRITE**。大多数时间 socket 可写，长期关注写事件会造成无意义通知。只有写不出去时才关注，可写后恢复写入，全部写完后取消。

写缓冲区与操作系统 socket 缓冲区不同：

- Netty `ChannelOutboundBuffer`：保存应用尚未完整写出的数据，并维持发送顺序；
- OS socket 发送缓冲区：保存已交给内核、等待网络确认与发送的数据。

### 7. writeAndFlush 返回成功意味着什么

它返回 `ChannelFuture`，可监听本地异步写操作是否完成，但不代表：

- 对端业务已经处理成功；
- 对端应用已经读取；
- 请求一定获得了业务响应。

RPC 仍需要应用层 requestId、响应匹配、业务超时和重试语义。

### 8. ByteBuf：双指针、池化与引用计数

相比 JDK `ByteBuffer` 单指针频繁 `flip()`/`compact()` 的痛点，Netty `ByteBuf` 做了三项核心改进：

1. **读写双指针**：维护独立的 `readerIndex` 和 `writerIndex`（`0 <= readerIndex <= writerIndex <= capacity`），读写互不干扰，无需 `flip()`，且支持自动动态扩容；
2. **内存池化（`PooledByteBufAllocator`）**：借鉴 jemalloc 思想（Arena → Chunk → Page → Subpage 分级管理），复用堆外直接内存，大幅降低高并发下频繁申请/回收直接内存与 GC 的开销；
3. **引用计数生命周期**：Netty 的堆外/池化 ByteBuf 不能只依赖 GC，使用引用计数管理释放：

- 继续向后传播：由后续 Handler 接管；
- 阻断传播：当前 Handler 通常必须负责 `release()`；
- 异步保存：需要 `retain()`，并保证最终释放；
- `SimpleChannelInboundHandler`：通常自动释放入站消息；
- 最终无人处理的消息：由 Pipeline 尾部（`TailContext`）处理并释放，不是 Head 自动释放。

内存泄漏排查不能只看堆占用，还应关注 direct memory、引用计数和 `ResourceLeakDetector`。

### 9. RPC 多线程复用一条连接

客户端可在一条连接上同时发出多个请求，通过 requestId 匹配响应：

```text
requestId → ResponseFuture 映射表

发送请求：
生成 requestId → 注册 ResponseFuture → writeAndFlush → 等待或注册回调

收到响应：
根据 requestId 找到 Future → 从映射表移除 → 设置结果/异常 → 唤醒或回调
```

生产实现必须补充：

- 映射表使用并发容器；
- 同步、异步和 oneway 分开定义语义；
- 无论成功、失败、超时都清理映射；
- 定时清理长期未完成请求；
- 连接关闭时统一失败所有在途请求；
- 重试需要考虑幂等性，不能收到超时后直接无脑重发。

### 10. 半关闭与背压

TCP 全双工允许对端只关闭自己的发送方向。read 返回 -1 表示收到 FIN，不一定意味着本地立即失去写能力；是否允许继续写由协议和 `allowHalfClosure` 等配置决定。默认关闭策略与应用协议应保持明确，不要一律把 -1 简化成“整个连接已经没有其他状态”。

Netty 的背压可组合：

- 暂停读：`autoRead=false`；
- 写侧高低水位：检查 `channel.isWritable()`；
- 有界业务队列和超时；
- 限制最大帧长度、单连接缓冲和总内存。

#### 长连接心跳与空闲检测（`IdleStateHandler`）

生产长连接可能因网络断线、防火墙清理或对端宕机变成“假活连接”（本端收不到 FIN/RST）。标准治理方案是在 Pipeline 中加入 `IdleStateHandler`：

- **客户端**：配置写空闲或读写空闲，触发 `userEventTriggered` 时发送轻量心跳包，连续无响应则主动重连；
- **服务端**：配置读空闲（如连续 N 次超时未收到任何业务或心跳包），及时关闭僵尸连接并回收资源（注意：**业务流量正常时本身就证明连接存活，不需要在有业务包时还额外发心跳**）。

---

## 二、设计问答 Q&A

### Q1：Header + Body 为什么能解决粘包？

因为它把应用消息边界写入协议本身。接收端先读固定长度 Header，再根据 bodyLength 计算整包边界；数据不足就等待，数据多余就继续解下一帧。它不依赖 TCP read/write 次数，因而能适应任意字节流切分。

### Q2：为什么所有 Channel 操作要回到所属 EventLoop？

这样可以串行维护连接状态、写缓冲和读写兴趣，避免跨线程竞争。业务线程只提交任务，EventLoop 统一执行实际 IO。该模型用事件循环顺序性替代复杂的锁保护。

### Q3：读事件和写事件的注册策略为什么不同？

读事件通常默认关注，否则无法及时接收数据；过载时可以暂停。写事件则相反：socket 大多时间可写，长期关注会反复触发，因此只在存在未写完数据且 socket 写满时注册，写完后取消。

### Q4：write 返回 0 是连接失败吗？

不是，通常表示当前 socket 发送缓冲区无法继续接收数据。应用保留剩余 Buffer，注册 OP_WRITE，等待可写通知后继续。只有异常、连接关闭或对端状态异常才进入相应失败处理。

### Q5：Netty 的 Gathering Write 与“零拷贝”是一回事吗？

不能等同。面试中常说的 **Netty 零拷贝**实际包含三个不同层次，应拆开表述：

| 层次 | Netty 机制 | 减少了哪次拷贝 |
|---|---|---|
| **应用层视图零拷贝** | `CompositeByteBuf` 逻辑组合多个 Buffer、`slice()`/`duplicate()` 共享底层数组 | 避免在 JVM 内把多个小 Buffer 拼成大数组或切片拷贝 |
| **堆外直接内存** | `DirectByteBuf` + **Gathering Write**（多缓冲区聚合写出） | 避免数据在 JVM 堆内存与堆外内核缓冲之间的额外复制 |
| **操作系统级零拷贝** | `FileRegion.transferTo`（底层 `sendfile` 系统调用） | 文件数据直接从 PageCache 经内核发往网卡，不经过用户态 |

Gathering Write 主要用于减少多个缓冲区的聚合拷贝，与 `FileRegion.transferTo` 的 OS 级零拷贝实现和适用场景都不同。

### Q6：为什么业务 Handler 经常要放到独立线程池？

业务 Handler 默认可能运行在 EventLoop 中。数据库、RPC 或复杂计算会阻塞该 EventLoop 上所有 Channel。转交业务线程池可隔离慢任务，但必须有界、可监控、可超时，否则只是把阻塞转移到另一个队列。

### Q7：如何通过 Netty 实现限流？

可从多个层次实施：

1. 请求入口限制速率或并发；
2. 业务线程池有界化；
3. 写缓冲达到高水位时停止继续生产响应；
4. `autoRead=false` 暂停从该连接读取；
5. 恢复条件满足后重新开启读事件。

读暂停是 TCP 背压向应用层延伸的一种方式，但连接很多时还要控制全局资源，不能只逐连接判断。

---

## 三、实践要点

### 1. 协议设计先考虑异常输入

除了正常编码，还要校验：

- 魔数与版本；
- 最大 bodyLength，负数或超大长度直接拒绝；
- 非法消息类型与序列化类型；
- 心跳、请求和响应的区分；
- 未知版本的兼容或快速失败策略。

否则一个伪造长度字段就可能导致长期等待或大额内存分配。

### 2. Handler 中明确消息所有权

```java
@Override
protected void channelRead0(ChannelHandlerContext ctx, Request request) {
    // SimpleChannelInboundHandler 负责释放原始引用计数消息。
    // 若转交异步任务，不要在任务里再使用已经释放的原始 ByteBuf；
    // 可转换为业务对象，或正确 retain 并保证最终 release。
}
```

**异步处理、日志打印、重试缓存**是最容易误用 ByteBuf 生命周期的路径。

### 3. 写数据前检查可写性

```java
if (channel.isWritable()) {
    channel.writeAndFlush(response);
} else {
    // 暂停生产、排队到受控缓冲区或执行降级，不能无限写入
}
```

`ChannelFuture` 还应添加监听器处理失败，不能只调用 writeAndFlush 就默认成功。

### 4. 连接建立是异步的

`connect()` 和 `bind()` 返回 Future。调用 `sync()/await` 只是等待操作完成，完成后仍要检查结果或异常；连接建立成功后才能发送数据。不要在通用路径中无期限使用 `awaitUninterruptibly`，启动和调用都应有明确超时。

### 5. 从手写 NIO 迁移到 Netty 时的对照

| 手写 NIO 难点 | Netty 机制 |
|---|---|
| 半包、粘包 | Frame Decoder + Pipeline |
| 跨线程注册和写回 | EventLoop 任务队列 |
| 部分写入 | ChannelOutboundBuffer + OP_WRITE |
| 读公平性 | maxMessagesPerRead |
| 写公平性 | writeSpinCount + 后续 flush Task |
| 缓冲区复用 | ByteBufAllocator + Pooled ByteBuf |
| 资源泄漏 | 引用计数 + ResourceLeakDetector |
| 流量控制 | autoRead + 写水位 |

---

## 四、深入追问

### Q1：Netty 为什么既要事件循环又要任务队列？

事件循环处理 socket 就绪事件，任务队列处理跨线程写回、定时任务和注册变更。二者在同一线程执行，可以把 IO 与普通异步任务统一串行化。Netty 还通过 ioRatio 等机制平衡 IO 与普通任务，避免任何一侧长期得不到执行。

### Q2：为什么单连接可并发发送多个 RPC 请求，却仍要保证写顺序？

请求可以并发处于在途状态，但同一条 TCP 连接上的字节必须按确定顺序写入，否则帧内容会交织。Netty 用 EventLoop 和出站队列保证字节写入顺序，再用 requestId 解除“响应必须按请求顺序返回”的限制，从而支持连接复用。

### Q3：Netty 是否天然避免 OOM？

不是。若接收帧长度不设上限、业务队列无界、出站缓冲持续增长、ByteBuf 未释放或 ResponseFuture 不清理，仍会耗尽堆或堆外内存。框架提供机制，容量边界仍由应用设计。

### Q4：本讲有哪些原文细节需要纠正？

| 原文简化或笔误 | 准确理解 |
|---|---|
| Selector 事件注册是一次性的 | interestOps 会持续有效，直到主动修改；autoRead 是读流量控制 |
| Worker 默认线程数等于 CPU 核数 | 通常默认为核数 × 2，实际由构造参数决定 |
| HeadContext 会主动释放未继续传播的 ByteBuf | 未处理消息最终由 TailContext 等机制释放；Handler 阻断传播时要明确所有权 |
| read 返回 -1 就必须立刻完全关闭双向连接 | 表示对端关闭发送方向，半关闭行为取决于配置和协议 |
| Gathering Write 就是零拷贝 | 它主要减少聚合复制，应与 FileRegion transferTo 区分 |

> **跨讲串联**：Netty 线程模型与 NIO 手写缺口对照回看 [07 NIO](../07-nio-reactor/07-nio-reactor.md)；工业级通信协议演进与高性能网络实战可对照 [mq-deep-dive 03 讲：通信协议设计](../../../mq-deep-dive/02-fundamentals/03-communication-protocol-design/03-communication-protocol-design.md) 与 [mq-deep-dive 04 讲：高性能网络](../../../mq-deep-dive/02-fundamentals/04-high-performance-network/04-high-performance-network.md)。

### Q5：面试中如何概括本讲？

> Netty 在主从 Reactor 上用 EventLoop 固定管理 Channel，用 Pipeline 组合解码、业务和编码。协议层通过 Header 加 Body 的长度字段解决 TCP 半包粘包。读取时通过缓冲分配和读取次数限制兼顾效率与公平；写入时先尝试直接写，socket 写满再注册 OP_WRITE，完成后取消。生产使用还要补齐 ByteBuf 引用计数、写水位、autoRead 背压、业务池隔离，以及 RPC requestId 与 ResponseFuture 的超时清理。
