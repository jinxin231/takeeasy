# 06 锁：如何理解锁的同步阻塞队列与条件队列？

> 来源：[极客时间《中间件核心技术与实战》丁威（基础篇 06）](https://time.geekbang.org/column/article/531955)
> 整理日期：2026-12-09

---

## 一、内容总结

本讲的核心是把锁拆成两套等待机制：

- **同步队列**解决互斥：多个线程竞争同一把锁，失败者排队；
- **条件队列**解决协作：线程已经持有锁，但业务条件不满足，于是释放锁并等待通知。

AQS 的价值，就是把“状态竞争、排队、阻塞、唤醒”抽象成公共骨架，让 `ReentrantLock`、`Semaphore`、`CountDownLatch` 等组件只实现各自不同的资源获取规则。

### 1. 锁需要管理哪些状态

一把互斥锁至少需要表达：

| 组成 | 含义 |
|---|---|
| 锁状态 | 当前是否可用、重入次数或许可数量，具体语义由同步器定义 |
| 持有者 | 当前独占锁属于哪个线程 |
| 同步队列 | 竞争锁失败、等待获取锁的线程节点 |
| 条件队列 | 已持锁但主动等待某个业务条件的线程节点 |

以面包仓库为例：

```text
仓库满：
生产者持锁 → 判断不能生产 → await/wait → 释放锁 → 进入条件队列

消费者买走面包：
消费者持锁 → 修改仓库 → signal/notify → 通知生产者
生产者被通知 → 转入锁竞争流程 → 重新获锁 → 再判断仓库状态 → 继续生产
```

**通知不等于立即执行**：被通知线程仍要重新获取锁，而且醒来后必须重新检查条件。

### 2. AQS 的整体结构

`AbstractQueuedSynchronizer` 的核心字段和结构可抽象为：

```text
volatile int state       // 同步状态，语义由子类解释
Thread exclusiveOwnerThread  // 独占持有者，位于父类中
Node head / tail         // 同步队列，双向链表
ConditionObject          // 内部维护条件队列，nextWaiter 串联
```

`ReentrantLock` **实现 `Lock` 接口**，内部 `Sync` 继承 AQS，再派生公平和非公平实现：

```text
ReentrantLock implements Lock
  └─ Sync extends AQS
       ├─ FairSync
       └─ NonfairSync
```

采用组合而不是让 ReentrantLock 直接继承 AQS，可以将公共锁 API 与同步器实现隔离，同时避免 Java 单继承限制。

#### state 不是固定等于“重入次数”

- ReentrantLock：表示持有次数；
- Semaphore：表示剩余许可；
- CountDownLatch：表示尚未完成的计数；
- ReentrantReadWriteLock：将 state 位段拆给读写状态。

AQS 管的是通用状态机，不能把某个子类的解释当成 AQS 本身的定义。

### 3. 锁申请：先尝试，失败后入队

独占获取可简化为：

```text
tryAcquire
  ├─ 成功：设置持有者/增加重入次数，返回
  └─ 失败：封装 Node → 加入同步队列 → 循环竞争或 park
```

以 ReentrantLock 为例：

#### state 为 0

锁空闲，线程尝试通过 CAS 将 state 从 0 改为 1：

- 公平锁：若已有前驱等待者，通常不能插队；
- 非公平锁：允许新到线程先抢一次，可能抢在已唤醒线程之前获得锁。

CAS 成功后设置 `exclusiveOwnerThread = currentThread`。

#### state 不为 0

- 当前线程就是持有者：增加重入计数；
- 其他线程持有：获取失败，进入同步队列。

#### 为什么需要 CAS

“读取 state → 判断为 0 → 写入 1”如果是分离动作，两个线程可能同时判断成功。CAS 将“比较并更新”变成原子操作：

```text
仅当内存中的当前值仍等于预期值时，才写入新值
```

CAS 失败意味着其他线程已修改状态，当前线程重新读取并重试。它依赖 CPU 原子指令（如 x86 的 `lock cmpxchg`）及 JVM 封装，不应简单描述为“操作系统提供的新指令”。

CAS 的三个典型局限与常见对策：

| 局限 | 表现 | 常见对策 |
|---|---|---|
| **ABA 问题** | 值从 A 改成 B 又改回 A，CAS 误认为未曾变化 | 加版本号/时间戳（`AtomicStampedReference` / `AtomicMarkableReference`） |
| **高竞争自旋开销** | 线程冲突激烈时反复 CAS 失败、空耗 CPU | 分段分散热点（如 `LongAdder` 的 `Cell[]`），或转入阻塞队列（AQS） |
| **单变量原子性** | 只能原子更新单个共享变量 | 多变量封装为不可变对象配合 `AtomicReference`，或直接加锁 |

### 4. 同步队列：竞争失败的线程如何等待

获取失败后，线程包装为 Node 加入 AQS 同步队列，然后循环：

1. 检查前驱是否头节点，若是则再尝试 `tryAcquire`；
2. 检查前驱状态，处理已取消节点；
3. 设置合适的等待状态；
4. 调用 `LockSupport.park/parkNanos` 阻塞；
5. 被唤醒后重新竞争，而不是默认已经拿到锁。

`Node.SIGNAL` 的准确含义是：**当前节点负责在释放或取消时唤醒其后继节点**，不是“当前节点自己等待被唤醒”。

同步队列是 CLH 队列的双向链表变体，整体结构与节点状态如下：

```text
head (dummy / 当前持锁占位) ⇄ Node A (waitStatus=SIGNAL) ⇄ Node B (waitStatus=0) ← tail
```

| `waitStatus` 值 | 常量 | 含义 |
|---:|---|---|
| `1` | `CANCELLED` | 线程因超时或中断已取消等待，节点将被踢出队列 |
| `-1` | `SIGNAL` | 当前节点释放或取消时，必须 `unpark` 其有效后继节点 |
| `-2` | `CONDITION` | 当前节点正处于 `Condition` 条件队列中等待 `signal` |
| `-3` | `PROPAGATE` | 共享模式下，向后继节点无条件传播唤醒（如 `Semaphore`、`CountDownLatch`） |
| `0` | 初始状态 | 新建节点的默认状态 |

队列初始化时会有不表示真实等待线程的 dummy 头节点；同步队列头节点可以看作已获锁节点对应的占位，独占持有者另由 `exclusiveOwnerThread` 记录。

> AQS 入队时 `prev` 可以先直接赋值，随后通过 CAS 设置 tail/head 等关键链接；不能笼统说“前驱指针通过 CAS 更新”。

### 5. 锁释放：完全释放后唤醒后继

`ReentrantLock.unlock()` 的关键步骤：

```text
校验当前线程是持有者
  → state 减去本次释放次数
  → state 仍为 0？
       否：仍有重入，锁未完全释放
       是：清空持有者，唤醒同步队列中的有效后继
```

重入 N 次就必须对应释放 N 次。非持有线程调用 unlock 会抛出 `IllegalMonitorStateException`。

唤醒使用 `LockSupport.unpark`。被唤醒线程重新参与竞争；非公平模式下，它还可能被新到线程抢先。

释放时从队尾向前找最靠近头部的有效后继，是因为 AQS 入队过程中 `prev` 链接先于 `next` 链接建立，反向沿 `prev` 遍历更可靠；正向 `next` 在并发入队的瞬间可能尚未接好。

#### 延伸：独占模式 vs 共享模式（Shared Mode）

AQS 除了独占模式（`ReentrantLock`），还支持**共享模式**（`Semaphore`、`CountDownLatch`、`ReentrantReadWriteLock` 的读锁）：

- **级联传播唤醒**：独占模式一次只唤醒 1 个后继；共享模式下，当一个节点获取共享资源成功后，若仍有剩余许可（或 `CountDownLatch` 计数归 0），会通过 `setHeadAndPropagate` **继续唤醒下一个共享节点**（配合 `PROPAGATE` 状态防漏唤醒），让一批等待线程接力醒来；
- **读写锁的位段复用**：`ReentrantReadWriteLock` 将 32 位 `int state` 拆为**高 16 位存读锁重入总计数、低 16 位存写锁重入计数**（同一线程的读重入次数记在 `ThreadLocal` 中）。它支持**锁降级**（持有写锁 → 获取读锁 → 释放写锁，保证数据修改后平滑切到只读视图），但**不支持锁升级**（读锁直接升写锁极易引发多读线程互等死锁）。

### 6. 条件队列：await/signal 的完整闭环

`Condition` 对标 `Object.wait/notify`，但一个锁可以创建多个条件队列。

#### await：释放锁并等待条件

```text
必须已持有锁
  → 节点加入条件队列
  → 完整释放锁，并保存重入状态 savedState
  → 不在同步队列时 park
  → 被 signal 或中断
  → 转入同步队列
  → 重新获取锁，并恢复 savedState
  → 返回调用方
```

`await()` 释放的是当前线程对锁的**全部重入持有**，不是只减一次；返回前必须重新获得锁。

#### signal：转移节点，而非直接分配锁

```text
找到条件队列中有效节点
  → CAS 清除 CONDITION 状态
  → 将节点转移到同步队列
  → 必要时设置前驱 SIGNAL 或唤醒线程
```

节点从条件队列进入同步队列，确保它后续进入统一的锁竞争路径。`signal()` 的调用者仍持有锁，直到释放后，被通知者才可能获得锁。

标准使用方式：

```java
lock.lock();
try {
    while (!conditionSatisfied()) {
        condition.await();
    }
    doBusiness();
} finally {
    lock.unlock();
}
```

### 7. synchronized 与 ReentrantLock

| 维度 | synchronized | ReentrantLock |
|---|---|---|
| 实现层次 | JVM 监视器锁 | JUC，基于 AQS |
| 锁释放 | 代码块结束或异常时自动释放 | 必须在 finally 中 unlock |
| 可重入 | 支持 | 支持 |
| 公平性 | 不提供公平锁语义 | 可选公平/非公平 |
| 超时获取 | 不支持 | `tryLock(timeout)` |
| 可中断获取 | 不支持 | `lockInterruptibly()` |
| 条件队列 | 每个监视器一个等待集 | 可创建多个 Condition |
| 使用建议 | 简单互斥优先 | 需要高级锁语义时使用 |

两者都具有互斥、可重入和内存可见性语义。锁的释放与后续获取之间建立 happens-before 关系，不只是“让代码排队”，也保证临界区内共享状态的可见性。

> **关于 `synchronized` 性能的补充**：现代 JVM 对 `synchronized` 做了锁消除、锁粗化以及“偏向锁 → 轻量级锁（CAS 自旋）→ 重量级锁（OS 互斥量）”的渐进优化（注：因维护撤销成本高，JDK 15+ 已默认废弃偏向锁）。在普通互斥场景下，`synchronized` 性能并不逊于 `ReentrantLock`，优先用更不易漏解锁的 `synchronized` 是更稳妥的工程习惯。

### 8. 本讲源码细节纠偏

| 原文简化或笔误 | 准确理解 |
|---|---|
| ReentrantLock 继承 Lock | Lock 是接口，ReentrantLock 实现 Lock |
| state 固定表示重入次数 | state 的语义由具体同步器定义 |
| SIGNAL 表示前驱等待被唤醒 | 表示前驱需要负责唤醒其后继 |
| 剩余时间大于阈值就自旋，否则 park | 剩余时间足够长才 park；很短时继续自旋 |
| `spinForTimeoutThreshold` 默认 1 秒 | JDK 8 AQS 中约为 1000 纳秒，用于很短超时场景 |
| await 后收到 signal 即可执行 | 还要转入同步队列并重新获锁 |
| 条件判断可用 if | 必须循环检查，防虚假唤醒和条件被其他线程改变 |

---

## 二、设计问答 Q&A

### Q1：为什么需要同步队列和条件队列两套结构？

因为它们等待的事件不同：

- 同步队列等待“锁可用”，由释放锁驱动；
- 条件队列等待“业务条件成立”，由其他线程修改状态并通知驱动。

如果混在一起，释放锁时可能唤醒一个业务条件仍不成立的线程，通知业务条件时也可能误唤醒单纯等锁的线程，调度和语义都会混乱。

### Q2：为什么 await/wait 必须持有锁？

等待条件和共享状态必须作为一个原子判断过程受到保护。若不持锁，可能出现：

```text
线程 A 判断条件不成立
线程 B 修改条件并发送通知
线程 A 此时才进入等待
```

通知就丢失了。持有锁后，其他线程不能在“检查条件—进入等待并释放锁”的临界过程中修改同一受保护状态。

### Q3：为什么 signal 后还要用 while 重新检查？

可能有多名等待者竞争、其他线程提前改变状态、通知对应的是另一个条件变化，也允许虚假唤醒。通知只表示“值得重新检查”，不是“条件必然成立”。while 把一次通知变成可重复验证的保守流程。

### Q4：公平锁一定比非公平锁更好吗？

不是。公平锁减少插队，降低长期饥饿风险，但严格排队会增加上下文切换和锁交接成本；非公平锁允许刚到达或正在运行的线程直接抢锁，常能减少线程切换、提高吞吐，但极端情况下可能让等待线程延迟更久。选择依据是公平性需求与吞吐目标，不是道德上的“公平更好”。

### Q5：AQS 为什么能支撑这么多并发组件？

因为各组件的差异集中在“能否获取状态”和“如何释放状态”，而排队、取消、阻塞、唤醒等逻辑高度通用。子类实现 `tryAcquire/tryRelease` 或共享模式变体，AQS 提供模板流程。这是模板方法与状态机复用的典型案例。

### Q6：park/unpark 与 wait/notify 是同一层机制吗？

不是。`LockSupport.park/unpark` 是线程级阻塞与唤醒原语，许可最多一个，unpark 可以先于 park 生效；`wait/notify` 属于对象监视器条件等待，必须在持有监视器时调用。AQS 使用 park/unpark 实现线程调度，再用 Condition 构建更高层的条件等待语义。

---

## 三、实践要点

- **互斥与协作分开理解**：获取失败进同步队列，条件不满足进条件队列。
- **锁范围只保护共享状态**，不要把 RPC、磁盘 IO 等慢操作无差别包进临界区。
- **ReentrantLock 必须 finally 解锁**，否则异常路径可能造成永久占用。
- **优先设置锁等待超时**，对关键资源监控持有时间、等待时间和线程堆积。
- **多条件场景使用多个 Condition**，避免 notifyAll 式的大规模无效唤醒。
- **读写锁并非读多写少就必然更快**，还要考虑写饥饿、锁开销和临界区长度。
- **简单面包仓库优先使用 BlockingQueue**，不要为练习 wait/notify 而自造生产级队列。

---

## 四、深入追问

### Q1：为什么释放锁后要唤醒，而不是直接把锁交给后继？

AQS 需要统一支持公平、非公平、共享和独占模式。释放者只负责改变状态并唤醒等待者，后继再调用对应的 `tryAcquire` 判断自己是否符合获取条件。这样同一套队列机制可服务不同同步器，也允许非公平竞争。

### Q2：从队尾寻找后继为什么安全？

入队过程中节点先接上前驱，再 CAS 成为尾节点，最后才补前驱的 next。若从头沿 next 查找，可能恰好遇到尚未补齐的链接而漏掉后继；从尾沿 prev 向前找，可以利用已经建立的前驱链定位有效节点。这是并发链表设计中“发布顺序影响遍历可靠性”的典型案例。

### Q3：Condition 如何降低 signal 丢失风险？

await 将节点放入条件队列后完整释放锁；signal 在持锁状态下把节点转移到同步队列，再通过 CAS 改变节点状态来区分取消、中断与正常通知。节点最终进入统一的锁获取路径，避免只发一个瞬时通知却无人接收的问题。

> **跨讲串联**：`LinkedBlockingQueue` 的 `notFull` / `notEmpty` 等待唤醒机制正是基于本讲的 `ReentrantLock + 双 Condition`（回看 [05 多线程](../05-multithreading-patterns/05-multithreading-patterns.md)）；AQS 同步队列则是“已持有节点引用、O(1) 调整双向链表”在并发框架中的典型落地（回看 [03 数组与链表](../03-arrays-and-linked-lists/03-arrays-and-linked-lists.md)）。

### Q4：面试中如何概括 AQS？

> AQS 是一个同步器框架，核心是 volatile state、独占持有者和同步等待队列。线程先执行子类定义的 tryAcquire，失败则封装节点入队，通过 CAS 维护队列并用 LockSupport 阻塞唤醒；释放时由子类修改状态，完全释放后唤醒后继。Condition 另用条件队列表达业务等待，await 完整释放锁，signal 把节点转回同步队列，返回前重新获锁。ReentrantLock、Semaphore、CountDownLatch 复用同一骨架，只是对 state 的获取与释放规则不同。
