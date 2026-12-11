# 05 多线程：多线程编程有哪些常见的设计模式？

> 来源：[极客时间《中间件核心技术与实战》丁威（基础篇 05）](https://time.geekbang.org/column/article/531250)
> 整理日期：2026-12-09｜加餐讨论：2026-12-11

---

## 一、内容总结

本讲的核心不是“如何创建线程”，而是建立一套并发协作框架：

> **用线程池复用执行资源，用阻塞队列连接生产者与消费者，用 Future 获取异步结果，用中断管理生命周期，再用限流和背压守住系统容量。**

### 1. 为什么要复用线程

`new Thread(...)` 最初只是创建 Java 对象，调用 `start()` 后才进入可由 JVM/OS 调度的线程生命周期。线程反复创建和销毁有成本，因此需要复用。

最朴素的复用方法是让 `run()` 不退出：

```java
while (running) {
    // 有任务就执行，无任务就等待
}
```

如果使用 `sleep` 轮询，会有两个问题：

- 无任务时仍反复检查，浪费 CPU；
- 有任务时可能要等休眠结束，响应不及时。

更合理的模型是 **while 循环 + 阻塞队列**：

```java
while (running) {
    Task task = queue.take(); // 无任务时阻塞，不占用 CPU
    task.run();
}
```

这就是线程池工作线程的基本抽象：线程长期存活，任务不断流入，无任务时阻塞等待。

### 2. 如何优雅停止线程

`Thread.stop()` 会在不安全的位置强制终止线程，可能破坏共享状态，因此已废弃，不能使用。协作式停止通常由两部分组成：

```text
running = false：不再接收或开始新任务
interrupt()：唤醒阻塞中的线程，并传递停止信号
```

`interrupt()` 不是立即杀死线程：

- 对 `take()`、`await()`、`sleep()` 等可中断阻塞，会抛出 `InterruptedException`；
- 对正在运行的普通代码，只设置中断标记，需要任务主动检查；
- `isInterrupted()` 读取标记但不清除；
- `interrupted()` 读取并清除当前线程标记。

推荐写法（注意 **`running` 必须用 `volatile` 修饰**，保证跨线程可见性，防止 JIT 将循环条件缓存到寄存器导致线程永不退出）：

```java
private volatile boolean running = true;

public void run() {
    try {
        while (running) {
            Task task = queue.take();
            task.run();
        }
    } catch (InterruptedException e) {
        Thread.currentThread().interrupt(); // 恢复标记
    }
}

public void shutdown() {
    running = false;
    worker.interrupt();
}
```

**不要用 `catch (Throwable)` 打印异常后继续死循环**，否则可能吞掉中断，导致线程永远停不掉；业务异常与线程控制异常应分开处理。

对于 `ThreadPoolExecutor`，标准优雅停机遵循**两阶段关闭**：

```text
shutdown()                → 不再接收新任务，继续执行完队列中已提交任务
  → awaitTermination(T)   → 等待存量任务在预算时间内排空
  → 超时仍未结束 → shutdownNow() → 尝试中断运行中线程并返回未执行任务列表
```

### 3. 线程池与队列：容量治理比线程数更重要

生产环境通常直接构造 `ThreadPoolExecutor`，明确：

- 核心/最大线程数；
- 队列类型与容量；
- 拒绝策略；
- 线程名称；
- 空闲回收与关闭策略。

不建议不加判断地使用 `Executors` 快捷工厂：

- `newFixedThreadPool`、`newSingleThreadExecutor` 使用近似无界队列，任务可能无限堆积；
- `newCachedThreadPool` 使用同步移交队列，但最大线程数近乎无界，可能创建过多线程。

线程命名看似细节，实际直接影响故障定位。线程栈里出现 `order-consumer-17` 远比 `pool-3-thread-2` 更容易判断职责。

#### ThreadPoolExecutor 任务提交流程与拒绝策略

`ThreadPoolExecutor` 的默认提交流程是高频易错点——**核心线程满后是先入队，队列满了才扩非核心线程**：

```text
提交任务
  ├─ 活跃线程 < corePoolSize     → 创建核心线程执行
  ├─ 活跃线程 >= corePoolSize    → 尝试入阻塞队列
  │     ├─ 入队成功              → 等待工作线程拉取
  │     └─ 队列已满              → 尝试创建非核心线程（至 maximumPoolSize）
  └─ 队列满且线程数已达上限      → 执行拒绝策略（RejectedExecutionHandler）
```

> **中间件常见改造**：IO 密集型框架（如 Tomcat 线程池、Dubbo `EagerThreadPoolExecutor`）常通过自定义队列改变上述顺序——**核心线程满后优先扩容到 `maximumPoolSize`，达到上限后再入队**，避免队列积压过长却迟迟不扩容。

四种内置拒绝策略与适用边界：

| 策略 | 行为 | 适用场景与隐患 |
|---|---|---|
| `AbortPolicy`（默认） | 直接抛 `RejectedExecutionException` | 核心接口快速失败，交由上游降级/重试 |
| `CallerRunsPolicy` | 由调用方线程亲自执行任务 | 天然形成背压；**严禁在 Tomcat/Netty IO 线程上游盲用**，否则慢任务会拖死 IO 线程 |
| `DiscardPolicy` | 静默丢弃新任务 | 非关键日志/监控埋点，可接受丢失 |
| `DiscardOldestPolicy` | 丢弃队头最老任务，再尝试提交新任务 | 实时状态刷新类任务（新数据覆盖旧数据）；注意与 `Future.get()` 混用时被丢弃任务可能永久阻塞 |

#### 队列选择与背压

| 场景 | 常见方案 | 目的 |
|---|---|---|
| Request-Response 用户请求 | 有界队列 + 明确拒绝策略 | 防止任务堆积耗尽内存 |
| 单生产者向单队列写入 | 有界队列 | 队列满后阻塞上游，形成背压 |
| 一个拉取线程对应多个独立队列 | 按来源暂停拉取 + 局部/全局阈值 | 避免单个慢队列阻塞所有来源 |

“无界队列 + size”本身并不安全：如果只是无限入队、额外检查一个数字却不限制总量，仍会 OOM。正确做法是**超阈值后停止对应来源的拉取，并保留全局内存上限、批量大小与恢复条件**。

背压的本质是：

> **让下游处理能力反向约束上游生产速度，而不是让差异全部转化为内存中的排队。**

### 4. 阻塞队列如何实现等待与唤醒

以 `LinkedBlockingQueue.put()` 为例，核心过程是：

```java
putLock.lockInterruptibly();
try {
    while (count.get() == capacity) {
        notFull.await();
    }
    enqueue(node);
    count.getAndIncrement();
    // 必要时唤醒其他等待者
} finally {
    putLock.unlock();
}
```

`await()` 会释放对应锁并进入条件等待；被唤醒后仍要重新竞争锁，才能继续执行。

条件判断必须使用 `while` 而不是 `if`：

- 唤醒不代表条件仍成立，其他线程可能先拿到锁并改变队列状态；
- 等待允许出现虚假唤醒；
- 醒来后必须重新检查条件。

> `LinkedBlockingQueue` 使用独立的 `putLock` 和 `takeLock`（底层基于 `ReentrantLock` + `Condition`，见 [06 锁](../06-lock-queues/06-lock-queues.md)），因此不是“同一时刻只能有一个线程操作队列”。生产者之间、消费者之间分别互斥，入队与出队在一定条件下可以并行。

三种常用阻塞队列对比：

| 队列 | 底层结构 | 锁机制 | 容量特征 | 典型场景 |
|---|---|---|---|---|
| `ArrayBlockingQueue` | 定长循环数组 | 单把 `ReentrantLock`（可选公平） | 必须显式指定有界容量，预分配无节点 GC | 容量明确、关注内存稳定与低 GC |
| `LinkedBlockingQueue` | 单向链表 | `putLock` + `takeLock` 双锁分离 | 默认 `Integer.MAX_VALUE`（**务必显式传容量**） | 生产/消费并发度较高、吞吐优先 |
| `SynchronousQueue` | 无缓冲（栈/队列移交） | 无锁 CAS 移交 | 容量为 0，提交必须立即有线程接手 | 直接移交、配合最大线程数弹性扩缩 |

### 5. Future 模式：异步提交，按需取结果

串行调用：

```text
RPC A 1s → RPC B 1.5s → 合并结果
总耗时约 2.5s
```

并行调用：

```text
同时提交 A、B → 分别获得 Future → 等待并合并结果
理想总耗时约 max(1s, 1.5s) = 1.5s
```

`Future` 是异步任务的凭证：

- `get()`：等待结果，未完成则阻塞；
- `get(timeout, unit)`：限时等待；
- `cancel()`：尝试取消；
- 任务异常通过 `ExecutionException` 传回调用方。

```java
Future<Result> user = executor.submit(() -> queryUser());
Future<Result> org = executor.submit(() -> queryOrg());
merge(user.get(2, TimeUnit.SECONDS), org.get(2, TimeUnit.SECONDS));
```

Future 只表示异步结果，**不等于 NIO，也不等于非阻塞调用链**；`get()` 仍会阻塞当前线程。复杂编排可使用 `CompletableFuture`，但生产使用必须避开两个高频坑：

1. **显式传入独立业务线程池**：`supplyAsync` / `thenApplyAsync` 不传 `Executor` 时默认使用全局 `ForkJoinPool.commonPool()`（线程数约 CPU 核数 - 1），一旦混入阻塞 IO 任务，会拖垮进程内所有依赖公共池的任务；
2. **明确超时与降级**：结合 JDK 9+ 的 `orTimeout` / `completeOnTimeout`（或 JDK 8 的定时超时任务）为异步编排设定总预算，防止下游挂起导致回调链长期悬挂。

#### RocketMQ 的轻量 Future 思路

RocketMQ 刷盘等待中，请求对象本身承担结果凭证角色：

```text
GroupCommitRequest
  ├─ CountDownLatch(1)：等待完成通知
  └─ volatile flushOK：保存刷盘结果

发送线程：提交请求 → waitForFlush(timeout)
刷盘线程：设置 flushOK → countDown()
发送线程：被唤醒 → 读取 flushOK
```

它没有用通用线程池提交任务，而是通过请求对象和闩锁完成同样的“提交—等待—通知”语义，减少通用框架开销。

### 6. 生产者—消费者模式

生产者与消费者通过队列解耦：

```text
生产者 → 有界/受控队列 → 消费者
```

收益：

- 职责分离，双方可独立演进；
- 生产与消费速度暂时不一致时由队列缓冲；
- 可分别控制生产、消费并发度。

RocketMQ 消费模型中，队列负载结果可转化为拉取任务，Pull 线程再取任务执行。队列解决了解耦，但也引入积压、延迟和内存风险，所以必须配套背压和监控。

### 7. Semaphore：限制并发度

`Semaphore` 控制同时进入某段逻辑的执行者数量：

```java
boolean acquired = semaphore.tryAcquire(3, TimeUnit.SECONDS);
try {
    if (!acquired) {
        throw new BusyException();
    }
    doSomething();
} finally {
    if (acquired) {
        semaphore.release();
    }
}
```

关键点：

- 只有成功获取许可才能 `release()`；
- 未获取许可时释放，会造成许可超发；
- 多分支、异常和异步回调容易重复释放；
- 可用 `AtomicBoolean` 将释放动作封装为只执行一次，RocketMQ 的 `SemaphoreReleaseOnlyOnce` 即采用该思路。

信号量限制的是**并发数**，不是严格意义上的 QPS；需要控制单位时间速率时，应使用限流器而不是只依赖 Semaphore。

---

## 二、设计问答 Q&A

### Q1：为什么“无任务就 sleep”不如阻塞队列？

sleep 是定时主动轮询，响应延迟与空转开销不可兼得；阻塞队列把等待交给条件队列，任务到达后通知线程，无任务时线程不参与 CPU 调度，有任务时及时唤醒。这体现了从“反复问有没有事”到“有事再通知”的转变。

### Q2：为什么中断必须是协作式的？

线程可能正在修改多项共享数据，强制停止会把对象留在不一致状态。协作式中断由任务在安全点检查并清理资源，保证事务、锁和文件句柄等状态可控。因此中断只是一个信号，是否响应、在哪里退出由任务代码决定。

### Q3：有界队列是不是越小越安全？

不是。队列过小会频繁拒绝或阻塞，降低吞吐；过大则增加峰值内存与排队延迟。容量应结合任务平均大小、可接受等待时间、生产/消费速率和堆内存预算评估，同时配置拒绝、超时、积压监控。

### Q4：一个线程向多个队列写入，为什么要按来源限流？

如果共用一个阻塞点，某个慢消费者会让公共拉取线程停住，其他健康队列也无法获得消息，形成队头阻塞。按来源暂停可以让故障局部化，但仍需全局配额，避免所有队列同时膨胀。

### Q5：Future 模式为什么能缩短耗时？

它把互不依赖的串行 IO 调用并行化，使总耗时从“各调用耗时之和”降为“最慢调用耗时 + 编排成本”。前提是存在可调用的并行资源，且任务确实独立；公共线程池打满或下游限流时，理论收益会消失。

### Q6：为什么 Semaphore 会发生许可超发？

`release()` 会增加许可，并不要求调用线程必须先持有许可。若异常路径重复释放，或者没获取成功也释放，许可数就会超过初始值，后续并发随之失控。因此释放必须和一次成功获取严格对应。

---

## 三、实践要点

- **线程池必须显式治理**：有界容量、拒绝策略、线程命名、超时、关闭流程和监控缺一不可。
- **关闭线程时同时设置状态并中断**，可中断阻塞要立即响应，不能被宽泛异常捕获吞掉。
- **等待条件永远放在循环中**，被唤醒后重新检查。
- **异步任务设置结果等待超时**，并处理异常、取消和线程池隔离。
- **队列积压要监控“数量 + 最老任务年龄”**，只有数量无法反映真实等待时长。
- **限流区分并发与速率**：Semaphore 控并发，RateLimiter 控速率，二者可以组合。
- **面包仓库课后题的最简实现**就是有界阻塞队列：仓库满时生产者 `put()` 阻塞，仓库空时消费者 `take()` 阻塞，无需手写 `wait/notifyAll`。

```java
BlockingQueue<Bread> warehouse = new ArrayBlockingQueue<>(capacity);
// 生产者：warehouse.put(bread);
// 消费者：Bread bread = warehouse.take();
```

---

## 四、深入追问

### Q1：有界队列和拒绝策略如何体现系统可用性？

系统容量不可能无限。有界队列把“无限等待最终 OOM”转化为“达到边界后快速失败或降级”，让调用方能及时重试、切换或放弃。可用性不是永远接受请求，而是在过载时仍能保持核心服务可响应。

### Q2：RocketMQ 为什么可以用请求对象代替 Future？

二者共同点是将“未完成操作”封装为对象，并提供等待完成和结果读取语义。RocketMQ 已明确刷盘请求模型，只需一个 CountDownLatch 和结果字段，无须引入通用 Executor/Future 体系。这是中间件针对固定热点路径做的轻量化实现，不代表业务代码也应重复造轮子。

### Q3：为什么仅监控线程池队列长度还不够？

长度高可能来自突发流量，长度低也可能因大任务导致处理缓慢。还需观察活跃线程数、拒绝次数、任务执行耗时、排队耗时和下游 RT。对延迟敏感系统，“最老任务已等待多久”往往比瞬时队列长度更接近用户体验。

> **跨讲串联**：阻塞队列内部的“等待队列 + 条件唤醒”机制详见 [06 锁](../06-lock-queues/06-lock-queues.md)；线程池作为慢任务隔离层如何与网络 IO 线程配合详见 [07 NIO](../07-nio-reactor/07-nio-reactor.md)。

### Q4：面试中如何概括本讲？

> 多线程设计的核心是资源复用和协作边界。线程池通过 while 加阻塞队列复用线程，阻塞队列通过锁和条件变量完成等待唤醒；Future 将异步任务抽象为结果凭证，生产者消费者通过队列解耦。生产上必须补全生命周期和容量治理：用中断协作停止、用有界队列和背压防积压、用 Semaphore 控制并发，并保证许可只释放一次。真正难的不是启动线程，而是让系统在过载和故障时仍可控。

---

## 五、加餐讨论：学习答疑与源码演进补充（2026-12-11）

### 1. 阻塞队列、`LinkedBlockingQueue` 与 Canal / 面包仓库的统一模型

**阻塞队列（`BlockingQueue`）= 线程安全的队列 + 自动等待/唤醒机制**：
- 队列满时，调用 `put(x)` 的**调用者线程会被阻塞（停在 `put()` 这一行）**，直到有消费者取走数据腾出空位；
- 如果不想让调用者死等，可用 `offer(x)`（满时立刻返回 `false`）或 `offer(x, timeout, unit)`（限时等待）；
- `LinkedBlockingQueue` 底层为单向链表 + `putLock`/`takeLock` 双锁分离（吞吐高于单锁 `ArrayBlockingQueue`），但**无参构造默认容量为 `Integer.MAX_VALUE`**，生产必须显式传容量。

**Canal 增量同步与面包仓库本质是同一个模型**：
- Canal 线程（生产者）→ 有界阻塞队列（缓冲/仓库）→ 写 MQ 线程（消费者）；
- 队列满时 Canal 线程阻塞在 `put()`，**binlog 同步会暂停但不会丢数据**（MySQL binlog 持久化在磁盘且位点未前移，队列腾空后从原位点续拉）；唯一边界是暂停时长不能超过 MySQL 的 `binlog_expire_logs_seconds`，因此生产必须配同步延迟告警。

### 2. `while (count.get() == capacity)` 唤醒后到底执行哪一行？

```java
1  putLock.lockInterruptibly();
2  try {
3      while (count.get() == capacity) {   // ← ⑤ 跳回这里重新检查！
4          notFull.await();                // ← ① 释放锁并睡觉
5                                          // ← ② 被 signal 唤醒后，先在 await() 内重新抢到 putLock
6                                          // ← ③ 抢到锁后 await() 返回
7      }                                   // ← ④ while 循环结束，自动跳回第 3 行
8      enqueue(node);                      // ← ⑥ 确认真的未满才入队
```

关键在于**“被唤醒 ≠ 立刻拿到锁”**：如果线程 A 唤醒到重新抢锁的间隙里，线程 B 抢先拿到锁把队列又塞满了，写成 `if` 会直接执行第 8 行导致超容；写成 `while` 才会跳回第 3 行重检（同时防操作系统虚假唤醒）。

### 3. 线程池“while + 阻塞队列”复用的核心源码轮廓

平时调用 `executor.submit()` 看不到循环，但 `ThreadPoolExecutor.runWorker()` 剥去外壳后核心就是 5 行：

```java
while (task != null || (task = getTask()) != null) {
    task.run();
    task = null;
}
```

- **核心线程**在 `getTask()` 里调用 `workQueue.take()`：队列空时阻塞睡觉、不退出 `while`，线程长期存活复用；
- **非核心线程**调用 `workQueue.poll(keepAliveTime)`：超时拿不到任务返回 `null`，退出 `while`，线程自然销毁回收。

### 4. `CountDownLatch(1)` vs `FutureTask` vs `CompletableFuture`（含 RocketMQ 源码演进）

| 对比维度 | `FutureTask`（JDK 5） | `CountDownLatch(1) + volatile` | `CompletableFuture`（JDK 8+） |
|---|---|---|---|
| **取结果方式** | 只能阻塞 `get()` | 只能阻塞 `await()` | 既可 `get()`，更支持**非阻塞回调**（`thenAccept` / `thenApply`） |
| **谁写结果** | 绑定 `Callable` 自己 `run()` 完写（`set()` 为 `protected`） | 外部线程直接写结果 + `countDown()` | 既可 `supplyAsync`，也可空建对象由**外部线程 `complete(val)`** |
| **编排与异常** | 无内置编排；`get()` 抛 `ExecutionException` | 无编排、无异常封装 | `thenCombine` / `allOf` / `anyOf` / `exceptionally` / `orTimeout` |

**两个关键辨析**：
1. **批量刷盘不是 `CountDownLatch` 带来的**：RocketMQ 的组提交（GroupCommit）靠的是“外部 List 攒批 + 单后台刷盘线程一次 `fsync`”，请求对象只需要一个“可由外部线程批量塞结果并唤醒”的凭证；`FutureTask` 不顺手是因为它把任务执行与结果凭证强绑定，且带了一整套用不上的通用状态机。
2. **与 `CompletableFuture` 相比，`CountDownLatch(1)` 并无成本优势**：两者开销在同一量级，而 `CompletableFuture` 还多了非阻塞回调能力。RocketMQ 早期用 `CountDownLatch` 是因为诞生于 JDK 6/7 时代；升级 JDK 8 后（4.7+ / 5.x），官方已将 `GroupCommitRequest` 重构为 **`CompletableFuture<PutMessageStatus>`**。

> **面试答法（“如何理解与实现 Future 模式？”）**：先讲清思想（异步提交 + 先拿凭证 + 按需阻塞或回调取结果），再分两层答实现——**工程实战**直接用 `CompletableFuture`（显式传自定义业务线程池 + 配超时）；**底层原理**只需 `volatile` 结果字段 + `CountDownLatch(1)`（或 `wait/notify`）即可手写极简 Future。
