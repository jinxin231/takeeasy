# 04 红黑树：图解红黑树的构造过程与应用场景

> 来源：[极客时间《中间件核心技术与实战》丁威（基础篇 04）](https://time.geekbang.org/column/article/530329)
> 整理日期：2026-12-09

---

## 一、内容总结

本讲表面上同时介绍了 `TreeMap`、`LinkedHashMap` 和 `PriorityQueue`，实际是在回答三个不同问题：

- **如何维持全局有序并高效查找**：红黑树。
- **如何在哈希检索之外维护访问顺序**：`LinkedHashMap`。
- **如何始终快速取得最优先元素**：基于数组的二叉堆。

### 1. 从二叉查找树到红黑树

二叉查找树（BST）满足：

```text
左子树节点 < 当前节点 < 右子树节点
```

查找时可以根据比较结果排除一侧子树，但这并不保证每次都能排除一半数据。若按升序依次插入节点，普通 BST 会退化为链表：

```text
1
 └─ 2
     └─ 3
         └─ 4
```

此时查询和插入的最坏时间复杂度均为 O(n)。因此，**O(log n) 的前提是树高受控，而不是只要使用二叉查找树就自动成立。**

红黑树通过颜色约束和局部调整，将树高控制在 O(log n)：

1. 节点非红即黑。
2. 根节点为黑色。
3. NIL 叶子视为黑色。
4. 红色节点不能连续出现。
5. 从任一节点到其 NIL 叶子的所有路径，包含的黑色节点数相同（黑高 `bh` 相等）。

**为什么这 5 条约束能保证树高为 O(log n)？**

- **最短路径**：全由黑节点组成，长度为 `bh`。
- **最长路径**：受限于「不能连续红节点」且「黑高同为 `bh`」，最多红黑交替，长度不超过 `2 × bh`。
- 由此可得**最长路径 ≤ 2 × 最短路径**，树高 `h ≤ 2 log₂(n + 1)`，查询、插入和删除的最坏时间复杂度均控制在 O(log n)。

插入或删除后若破坏上述约束，通过**变色、左旋和右旋**恢复。新插入节点通常先标红，因为直接新增黑节点会立刻改变路径黑高；红色新节点只可能引发「连续红节点」冲突，随后按父节点、叔叔节点和节点形态分类修复：

- **叔叔为红**：父节点、叔叔节点变黑，祖父节点变红，继续向上检查祖父节点。
- **叔叔为黑（或 NIL）**：通过旋转加变色局部化解，插入最多需要 **2 次旋转**即可恢复平衡。

> 学习重点是理解「为什么需要平衡、旋转如何保持中序顺序、修复后为何还要向上检查」，不必把每种旋转图形当成孤立口诀硬背。

### 2. `TreeMap`：有序键值结构

`TreeMap` 基于红黑树，按 Key 的自然顺序或指定 `Comparator` 排序：

| 操作 | 典型复杂度 |
|---|---:|
| `get` / `put` / `remove` | O(log n) |
| `firstKey` / `lastKey` | O(log n) |
| `ceilingEntry` / `floorEntry` | O(log n) |
| `headMap` / `tailMap` / `subMap` | 提供有序范围视图 |

除精确查找外，`TreeMap` 还支持**前驱、后继和范围查询**，这是普通 `HashMap` 不具备的能力。

#### 应用一：一致性哈希环（RocketMQ `ConsistentHashRouter`）

将节点按哈希值映射到环上，查找目标 Key 时，沿顺时针找到第一个哈希值大于或等于目标值的节点：

```java
Long hash = ring.ceilingKey(keyHash);
if (hash == null) {
    hash = ring.firstKey(); // 越过环尾，回绕到第一个节点
}
Node node = ring.get(hash);
```

在 RocketMQ 的一致性哈希队列分配策略 `AllocateMessageQueueConsistentHash` 中，底层由 `org.apache.rocketmq.common.consistenthash.ConsistentHashRouter` 使用 `TreeMap` 构造哈希环，通过 `tailMap()` 完成 O(log n) 顺时针路由：

```java
public class ConsistentHashRouter<T extends Node> {
    // Key = 虚拟节点 Hash 值，Value = 虚拟节点
    private final SortedMap<Long, VirtualNode<T>> ring = new TreeMap<Long, VirtualNode<T>>();
    private final HashFunction hashFunction;

    public T routeNode(String objectKey) {
        if (ring.isEmpty()) {
            return null;
        }
        Long hashVal = hashFunction.hash(objectKey);
        // O(log n) 查找所有 key >= hashVal 的子视图（顺时针方向节点）
        SortedMap<Long, VirtualNode<T>> tailMap = ring.tailMap(hashVal);
        // 有后继则取第一个；越过环尾则回绕到 ring.firstKey()
        Long nodeHashVal = !tailMap.isEmpty() ? tailMap.firstKey() : ring.firstKey();
        return ring.get(nodeHashVal).getPhysicalNode();
    }
}
```

`TreeMap` 的有序性恰好匹配这一需求。增加虚拟节点可以让数据分布更均匀；节点变化时，理论上只需迁移相邻区间内的一部分 Key。

> RocketMQ 提供基于一致性哈希的队列分配策略，但消费队列默认常见的是平均分配策略，不能笼统表述为「RocketMQ 默认使用一致性哈希做负载均衡」。

#### 应用二：RocketMQ 消费端快照 `ProcessQueue`

在 RocketMQ Push 消费模式下，每个分配给消费者的 `MessageQueue` 在客户端内存中都对应一个 `ProcessQueue`（`org.apache.rocketmq.client.impl.consumer.ProcessQueue`），用来暂存**已拉取但尚未消费完成**的消息。这是 RocketMQ 源码中运用 `TreeMap` 最核心的场景。

**1. 核心字段设计**

```java
public class ProcessQueue {
    // TreeMap 非线程安全，使用读写锁保护并发读写
    private final ReadWriteLock treeMapLock = new ReentrantReadWriteLock();
    // 主缓存：Key = queueOffset（逻辑偏移量），Value = 消息体
    private final TreeMap<Long, MessageExt> msgTreeMap = new TreeMap<Long, MessageExt>();
    // 顺序消费专用临时容器：存放“正在被消费线程处理中”的消息
    private final TreeMap<Long, MessageExt> consumingMsgOrderlyTreeMap = new TreeMap<Long, MessageExt>();
    private volatile long queueOffsetMax = 0L;
    private final AtomicLong msgCount = new AtomicLong();
    private final AtomicLong msgSize = new AtomicLong();
}
```

选用 `TreeMap` 而非 `HashMap` 或 `ArrayList`，是因为消费端同时需要**按 `queueOffset` 去重与全局有序、任意位置 O(log n) 删除，以及 O(log n) 取最小和最大偏移量**。

**2. 四个关键源码用法**

- **写入去重与自动保序（`putMessage`）**：拉取线程批量写入 `msgTreeMap.put(msg.getQueueOffset(), msg)`，既自动按偏移量升序排列，又天然防止重复拉取同一条消息，同时更新 `queueOffsetMax`。
- **并发消费安全计算提交位点（`removeMessage`）**：并发消费时多线程乱序完成（例如拉了 `100`、`101`、`102`，`102` 先消费完但 `100` 仍在处理中），若直接把位点提交为 `103`，宕机重启就会丢失 `100` 和 `101`。源码利用 `msgTreeMap.firstKey()` 返回当前内存中**最小的未消费偏移量**：

```java
public long removeMessage(final List<MessageExt> msgs) {
    long result = -1;
    this.treeMapLock.writeLock().lockInterruptibly();
    try {
        if (!msgTreeMap.isEmpty()) {
            // 默认返回值：若移除后树变空，说明全部消费完，位点推进到 max + 1
            result = this.queueOffsetMax + 1;
            for (MessageExt msg : msgs) {
                MessageExt prev = msgTreeMap.remove(msg.getQueueOffset());
                if (prev != null) {
                    msgCount.decrementAndGet();
                    msgSize.addAndGet(0 - msg.getBody().length);
                }
            }
            // 只要树非空，就取当前最小未消费 offset，防止乱序提前提交位点导致丢消息
            if (!msgTreeMap.isEmpty()) {
                result = msgTreeMap.firstKey();
            }
        }
    } finally {
        this.treeMapLock.writeLock().unlock();
    }
    return result;
}
```

- **消费端跨度流控防 OOM（`getMaxSpan`）**：若某条小 `offset` 长期卡死，后续消息不断拉取会导致内存积压和重启后大量重复消费。拉取前通过 `lastKey() - firstKey()` 检查跨度，超过 `consumeConcurrentlyMaxSpan`（默认 `2000`）即延迟拉取：

```java
public long getMaxSpan() {
    this.treeMapLock.readLock().lockInterruptibly();
    try {
        if (!this.msgTreeMap.isEmpty()) {
            return this.msgTreeMap.lastKey() - this.msgTreeMap.firstKey();
        }
    } finally {
        this.treeMapLock.readLock().unlock();
    }
    return 0;
}
```

- **顺序消费的有序取数、失败回滚与提交（`takeMessages` / `makeMessageToConsumeAgain` / `commit`）**：配合两棵红黑树实现严格 FIFO 与原位重试：

```java
// 1. 取消息：按最小 offset 弹出，移入“消费中”临时红黑树
public List<MessageExt> takeMessages(final int batchSize) {
    List<MessageExt> result = new ArrayList<MessageExt>(batchSize);
    this.treeMapLock.writeLock().lockInterruptibly();
    try {
        for (int i = 0; i < batchSize; i++) {
            Map.Entry<Long, MessageExt> entry = this.msgTreeMap.pollFirstEntry();
            if (entry != null) {
                result.add(entry.getValue());
                consumingMsgOrderlyTreeMap.put(entry.getKey(), entry.getValue());
            } else {
                break;
            }
        }
    } finally {
        this.treeMapLock.writeLock().unlock();
    }
    return result;
}

// 2. 消费失败（SUSPEND_CURRENT_QUEUE_A_MOMENT）：放回主树，按 offset 自动归位到最前面重试
public void makeMessageToConsumeAgain(List<MessageExt> msgs) {
    this.treeMapLock.writeLock().lockInterruptibly();
    try {
        for (MessageExt msg : msgs) {
            this.consumingMsgOrderlyTreeMap.remove(msg.getQueueOffset());
            this.msgTreeMap.put(msg.getQueueOffset(), msg);
        }
    } finally {
        this.treeMapLock.writeLock().unlock();
    }
}

// 3. 消费成功：清空临时树，返回这批最大 offset + 1 作为提交位点
public long commit() {
    this.treeMapLock.writeLock().lockInterruptibly();
    try {
        Long offset = this.consumingMsgOrderlyTreeMap.lastKey();
        msgCount.addAndGet(0 - this.consumingMsgOrderlyTreeMap.size());
        for (MessageExt msg : this.consumingMsgOrderlyTreeMap.values()) {
            msgSize.addAndGet(0 - msg.getBody().length);
        }
        this.consumingMsgOrderlyTreeMap.clear();
        if (offset != null) {
            return offset + 1;
        }
    } finally {
        this.treeMapLock.writeLock().unlock();
    }
    return -1;
}
```

**3. `TreeMap` 能力与 RocketMQ 工程问题对照**

| `TreeMap`（红黑树）能力 | 对应方法 | RocketMQ 解决的工程问题 |
|---|---|---|
| 按 Key 有序 + 去重 | `put(offset, msg)` | 拉取的消息按 `queueOffset` 自动排序、幂等去重 |
| O(log n) 查最小 Key | `firstKey()` | 并发消费乱序完成时，准确计算可安全提交的最小 `offset` |
| O(log n) 查首尾差值 | `lastKey() - firstKey()` | 监控消费跨度 `getMaxSpan()`，触发本地限流防 OOM |
| 有序弹出 + 按 Key 归位 | `pollFirstEntry()` + `put()` | 顺序消费按序取数，失败回滚自动归位到队首重试 |
| O(log n) 范围查找后继 | `tailMap(hash).firstKey()` | 一致性哈希环顺时针路由到最近的虚拟节点 |

#### `TreeMap` 与红黑树的其他经典应用场景

- **JDK `HashMap` 链表树化**：JDK 8+ 在哈希冲突严重（桶内链表长度 ≥ 8 且数组容量 ≥ 64）时将链表转为红黑树，防止哈希碰撞攻击导致查询退化到 O(n)。
- **Linux 内核核心结构**：
  - **`epoll`（`eventpoll.rbr`）**：用红黑树管理所有注册的文件描述符（fd），保证增删查均为 O(log n) 并避免重复注册。
  - **CFS 完全公平调度器**：以进程虚拟运行时间 `vruntime` 为 Key 组织红黑树，同时缓存最左节点指针 `rb_leftmost`，O(1) 选出下一个最该调度的进程。
  - **虚拟内存管理（VMA）**：用红黑树维护进程的地址区间，加速缺页异常时的区间查找。
- **区间映射与范围查询**：阶梯计费、权重区间路由或 IP 段归属查询（用 `floorEntry(val)` 直接命中所属区间），以及日程和时间片冲突检测（用 `floorKey` 和 `ceilingKey` 查前后相邻时间段）。
- **并发替代方案**：高并发读写且需要全局有序时，JDK 提供基于跳表的 `ConcurrentSkipListMap` 替代 `TreeMap`，避免红黑树旋转带来的全局锁竞争。

### 3. `LinkedHashMap`：哈希表 + 双向链表

`LinkedHashMap` 在 `HashMap` 节点基础上增加 `before`、`after` 指针，额外维护一条双向链表：

```text
哈希桶：负责快速定位 Key
双向链表：负责维护节点顺序
```

`LinkedHashMap` 是「`HashMap` + 双向链表」的组合，并非内部组合了一个 `LinkedList` 对象。

支持两种顺序：

- **插入顺序**：默认，按节点加入顺序遍历。
- **访问顺序**：构造时设置 `accessOrder = true`，`get` 等访问操作会将节点移到链表尾部。

#### 用 `LinkedHashMap` 实现 LRU（源码级拆解）

```java
class LruCache<K, V> extends LinkedHashMap<K, V> {
    private final int maxCapacity;

    LruCache(int maxCapacity) {
        // accessOrder = true：按访问顺序维护双向链表
        super(16, 0.75f, true);
        this.maxCapacity = maxCapacity;
    }

    @Override
    protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
        return size() > maxCapacity;
    }
}
```

**1. 为什么几行代码就能实现 O(1) 的 LRU？—— `HashMap` 的三个回调钩子**

`LinkedHashMap` 内部定义了继承自 `HashMap.Node` 的节点类，并维护链表头尾指针：

```java
static class Entry<K, V> extends HashMap.Node<K, V> {
    Entry<K, V> before, after; // 双向链表指针
    Entry(int hash, K key, V value, Node<K, V> next) {
        super(hash, key, value, next);
    }
}

transient LinkedHashMap.Entry<K, V> head; // 最老节点（LRU 淘汰点）
transient LinkedHashMap.Entry<K, V> tail; // 最新节点（最近插入或访问）
```

`HashMap` 已在 `putVal()` 和 `removeNode()` 中预留了三个空方法钩子，`LinkedHashMap` 通过重写它们完成整个 LRU 流程：

```java
// 1. 读操作：查到节点后，若开启 accessOrder，立刻触发 afterNodeAccess 移到队尾
public V get(Object key) {
    Node<K, V> e;
    if ((e = getNode(hash(key), key)) == null)
        return null;
    if (accessOrder)
        afterNodeAccess(e);
    return e.value;
}

// 2. 钩子一：访问或更新已有节点时，O(1) 摘除并挂到双向链表尾部 tail
void afterNodeAccess(Node<K, V> e) {
    LinkedHashMap.Entry<K, V> last;
    if (accessOrder && (last = tail) != e) {
        LinkedHashMap.Entry<K, V> p = (LinkedHashMap.Entry<K, V>) e,
                b = p.before, a = p.after;
        p.after = null;
        if (b == null) head = a;
        else b.after = a;
        if (a != null) a.before = b;
        else last = b;
        if (last == null) head = p;
        else { p.before = last; last.after = p; }
        tail = p;
        ++modCount;
    }
}

// 3. 钩子二：put 新节点末尾调用，询问是否淘汰最老节点 head
void afterNodeInsertion(boolean evict) {
    LinkedHashMap.Entry<K, V> first;
    if (evict && (first = head) != null && removeEldestEntry(first)) {
        K key = first.key;
        // 同时从哈希桶删除，并触发钩子三 afterNodeRemoval(e) 从双向链表解链
        removeNode(hash(key), key, null, false, true);
    }
}
```

完整语义链条如下：

- `get(k)` 或 `put` 覆盖已有 Key → `afterNodeAccess` 把节点移到 `tail`。
- `put` 新 Key → `newNode` 通过 `linkNodeLast` 挂到 `tail`，随后 `afterNodeInsertion` 检查 `removeEldestEntry(head)`，超限时删除 `head`（最久未使用节点）。

> 注意淘汰条件应使用 `>` 而不是 `>=`：达到容量上限并不等于已经超限。

**2. 开源框架用法与高并发下的局限**

- **MyBatis 二级缓存 `LruCache`**（`org.apache.ibatis.cache.decorators.LruCache`）：内部包装一个 `accessOrder = true` 的 `LinkedHashMap`，在 `removeEldestEntry` 中记录待淘汰的 `eldestKey`，由外层缓存装饰器（如 `SynchronizedCache`）保证并发安全。
- **Dubbo `LRUCache`**：继承 `LinkedHashMap` 并在 `get`、`put`、`remove` 上加 `ReentrantLock`。
- **为什么 Caffeine、Guava Cache 等高并发本地缓存不直接用 `LinkedHashMap`？**
  在 `accessOrder = true` 模式下，**连 `get()` 读操作都会修改双向链表指针和 `modCount`**，即「读也是写」——哪怕换用 `ReadWriteLock` 也无法读写并发，高并发下锁竞争极严重。因此工业级本地缓存通常改用其他方案：
  - **Caffeine**：用环形缓冲区（RingBuffer）记录读访问，异步批量更新淘汰队列（W-TinyLFU）。
  - **Guava Cache**：用分段锁（Segment）减小锁粒度。
  - **Redis**：避免维护全局链表开销，采用**近似 LRU**（随机采样若干 Key 淘汰最久未访问者）。

#### `LinkedHashMap` 的其他经典应用场景

- **保持插入顺序的 KV 容器（默认 `accessOrder = false`）**：JSON 序列化和反序列化保序（如 Jackson `ObjectNode` 默认底层就是 `LinkedHashMap`），以及 HTTP Header、URL 参数、SQL 字段按声明顺序输出。
- **FIFO 固定容量缓存**：保持默认 `accessOrder = false` 并重写 `removeEldestEntry`，即可实现先进先出（FIFO）淘汰缓存。
- **有序去重**：`LinkedHashSet` 底层直接基于 `LinkedHashMap`，常用于在去重的同时保留元素首次出现的顺序。

### 4. `PriorityQueue`：数组实现的二叉堆

`PriorityQueue` 默认是最小堆，底层使用数组保存完全二叉树。根节点下标从 0 开始时：

```text
左孩子：2n + 1
右孩子：2n + 2
父节点：(n - 1) >>> 1
```

堆只约束父节点与子节点的优先级关系，不保证左右孩子有序，也不保证整棵树可按数组顺序遍历出排序结果。

#### 插入：上浮

新元素先放到数组尾部，再与父节点比较；若优先级更高，就向上移动，直到恢复堆性质：

```text
尾部插入 → 与父节点比较 → 必要时上浮 → 到根或父节点不再更大
```

#### 取堆顶：下沉

`poll()` 返回并删除堆顶，将末尾元素移到根，再与较小的孩子比较并下沉：

```text
移除根 → 末尾元素补根 → 选择更小孩子 → 必要时下沉
```

| 操作 | 时间复杂度 |
|---|---:|
| `peek()` | O(1) |
| `offer()` | O(log n) |
| `poll()` | O(log n) |
| `contains()` / `remove(Object)` | O(n) |
| 按优先级遍历全部元素 | 需要依次弹出，O(n log n) |

这里应称为「维护堆结构」，而不是每次插入都执行完整「堆排序」。

### 5. 应用：定时任务为什么需要最小堆（`ScheduledThreadPoolExecutor` 源码拆解）

`ScheduledThreadPoolExecutor` 使用延迟工作队列，内部以最小堆组织任务，任务触发时间（`time`）越早，越靠近堆顶：

```text
提交任务 → 计算下次触发时间 → 按触发时间入堆
调度线程查看堆顶：
  触发时间 <= 当前时间 → 取出执行
  触发时间 > 当前时间  → 等待至堆顶到期或新任务到来
```

只检查堆顶即可，因为堆顶就是最早到期的任务。新提交一个更早任务时，还需要唤醒等待线程重新计算等待时间。

> 原文在此处的时间大小关系写反了：**到期条件应为 `triggerTime <= now`，未到期条件才是 `triggerTime > now`。**

#### 源码深挖：为什么 `ScheduledThreadPoolExecutor` 自己写了 `DelayedWorkQueue`，而不直接复用 `PriorityQueue`？

很多资料会笼统地说 `ScheduledThreadPoolExecutor` 使用了 `PriorityQueue`。严格从源码看，JDK 的 `DelayQueue` 内部确实直接组合了一个 `PriorityQueue`，但 **`ScheduledThreadPoolExecutor` 并没有直接复用 `PriorityQueue` 或 `DelayQueue`**，而是参考二叉最小堆原理，定制实现了静态内部类 **`DelayedWorkQueue`**（底层也是数组 `RunnableScheduledFuture<?>[] queue`）。

核心原因是做了两项针对高并发定时调度的关键优化：

**1. 引入 `heapIndex`，把任务取消和删除从 O(n) 降到 O(log n)**

普通 `PriorityQueue.remove(Object)` 需要从下标 0 开始线性扫描数组找到目标元素，时间复杂度为 O(n)。定时任务场景经常发生 `future.cancel()`（如 RPC 请求收到响应后取消超时检测任务），如果每次取消都是 O(n)，任务多时性能会急剧恶化。

`ScheduledFutureTask` 内部增加了一个 **`int heapIndex`** 字段，每次 `siftUp` 或 `siftDown` 调整堆位置时都会同步更新它的下标：

```java
// DelayedWorkQueue 内部：移动节点时顺带记录实时数组下标
private void setIndex(RunnableScheduledFuture<?> f, int idx) {
    if (f instanceof ScheduledFutureTask)
        ((ScheduledFutureTask<?>) f).heapIndex = idx;
}

// 取消任务时 O(1) 定位下标 + O(log n) 堆调整，避免 O(n) 线性扫描
public boolean remove(Object x) {
    final ReentrantLock lock = this.lock;
    lock.lock();
    try {
        int i = indexOf(x); // 若是 ScheduledFutureTask，直接读 ((ScheduledFutureTask) x).heapIndex！
        if (i < 0)
            return false;
        setIndex(queue[i], -1);
        int s = --size;
        RunnableScheduledFuture<?> replacement = queue[s];
        queue[s] = null;
        if (s != i) {
            siftDown(i, replacement);
            if (queue[i] == replacement)
                siftUp(i, replacement);
        }
        return true;
    } finally {
        lock.unlock();
    }
}
```

**2. Leader-Follower 等待模式，避免多线程「惊群效应」**

多个工作线程同时调用 `take()` 等待堆顶到期时，如果所有线程都执行 `awaitNanos(delay)`，到期瞬间所有线程都会被同时唤醒去争抢同一个堆顶任务，造成大量无效上下文切换。

`DelayedWorkQueue` 用一个 `private Thread leader = null` 字段解决这一问题：

```java
// 入队：若新任务比原堆顶更早到期（成了新堆顶 queue[0]），清空 leader 并唤醒等待线程
public boolean offer(Runnable x) {
    RunnableScheduledFuture<?> e = (RunnableScheduledFuture<?>) x;
    final ReentrantLock lock = this.lock;
    lock.lock();
    try {
        int i = size;
        if (i >= queue.length)
            grow();
        size = i + 1;
        if (i == 0) {
            queue[0] = e;
            setIndex(e, 0);
        } else {
            siftUp(i, e);
        }
        // 新任务成为堆顶：说明有更早到期的任务到来，必须唤醒重新计算等待时间
        if (queue[0] == e) {
            leader = null;
            available.signal();
        }
    } finally {
        lock.unlock();
    }
    return true;
}

// 出队：Leader-Follower 模式等待堆顶到期
public RunnableScheduledFuture<?> take() throws InterruptedException {
    final ReentrantLock lock = this.lock;
    lock.lockInterruptibly();
    try {
        for (;;) {
            RunnableScheduledFuture<?> first = queue[0];
            if (first == null) {
                available.await(); // 队列为空，无限等待
            } else {
                long delay = first.getDelay(NANOSECONDS);
                if (delay <= 0L)
                    return finishPoll(first); // 已到期：弹出堆顶，末尾补位并 siftDown
                first = null; // 释放引用，等待期间避免阻塞 GC
                if (leader != null) {
                    available.await(); // 已有 leader 盯着堆顶，其余线程只需无限等待
                } else {
                    Thread thisThread = Thread.currentThread();
                    leader = thisThread;
                    try {
                        available.awaitNanos(delay); // 仅 leader 精确等待到堆顶到期
                    } finally {
                        if (leader == thisThread)
                            leader = null;
                    }
                }
            }
        }
    } finally {
        // 当前线程拿到任务离开前，若队列非空且无 leader，唤醒下一个线程接任 leader
        if (leader == null && queue[0] != null)
            available.signal();
        lock.unlock();
    }
}
```

#### 延伸：海量定时任务为什么会从最小堆演进到时间轮？

最小堆的插入与删除都是 O(log n)，且并发调度需要加锁保护堆结构。当定时任务达到几十万乃至百万级（如 Netty 连接心跳超时、Kafka 延迟操作或延迟消息、Dubbo 请求超时检测）时，O(log n) 的堆调整与锁竞争会成为瓶颈。

此时中间件常改用**时间轮（TimingWheel，循环数组 + 双向链表）**：

| 维度 | 最小堆（`ScheduledThreadPoolExecutor`） | 时间轮（Netty `HashedWheelTimer` / Kafka） |
|---|---|---|
| 插入与删除 | O(log n) | O(1)（散列到对应槽的链表） |
| 精确度 | 精确到纳秒或毫秒 | 受槽粒度 `tickDuration` 限制 |
| 空转成本 | 无任务时可阻塞至堆顶到期，无空转 | 指针按 tick 推进，空槽多时可结合多级时间轮 + `DelayQueue` 避免空转 |
| 适用规模 | 中小规模定时任务 | 海量连接超时、延迟消息等高频增删场景 |

延伸阅读参见 [mq-deep-dive 29 讲：延迟消息实现](../../../mq-deep-dive/04-features/29-delayed-messages-implementation/29-delayed-messages-implementation.md)。

#### `PriorityQueue` 与二叉堆的其他经典应用场景

- **延迟队列 `DelayQueue` 与 `java.util.Timer`**：JDK `DelayQueue` 底层直接组合 `PriorityQueue`、`ReentrantLock` 和 Leader-Follower 模式，常用于单机延迟消息、缓存过期清理和连接超时关闭；Kafka 多级时间轮底层也用 `DelayQueue` 驱动非空桶推进，避免空转。
- **海量数据 Top-K 与动态数据流中位数**：
  - 求 N 条数据的前 K 大元素：维护一个**大小为 K 的最小堆**，比堆顶大就替换并下沉，时间复杂度为 O(N log K)，空间仅 O(K)，远优于全量排序。
  - 动态数据流求中位数：用**大顶堆（存较小的一半）+ 小顶堆（存较大的一半）**组成对顶堆，插入为 O(log n)，取中位数为 O(1)。
- **多路归并（K-Way Merge）**：
  - **分库分表排序归并**：例如 ShardingSphere 的流式归并 `OrderByStreamMergedResult` 直接用 `PriorityQueue` 持有各分片结果集游标，每次 `poll()` 弹出当前最小记录再推入该分片下一条，避免把所有分片数据全量加载到内存。
  - **存储引擎与外部排序**：LSM-Tree（RocksDB、HBase）Compaction 合并多个有序 SSTable，以及磁盘大文件外部归并排序。
- **图算法与寻路**：Dijkstra 最短路径、Prim 最小生成树、A* 寻路算法，用最小堆每次以 O(log V) 取出当前代价最小的待扩展节点。
- **带优先级任务调度与哈夫曼编码**：`PriorityBlockingQueue` 实现高优先级告警或 VIP 订单插队消费；压缩算法（如 Gzip、DEFLATE）构造哈夫曼树时，反复从最小堆弹出频率最小的两棵子树合并。

---

## 二、设计问答 Q&A

### Q1：红黑树为什么不追求左右子树高度完全相等？（对比 AVL 树与跳表）

严格平衡（如 **AVL 树**要求任意节点左右子树高度差 ≤ 1）能带来略低的树高，查询极快，但插入和删除时可能一路回溯到根节点，触发频繁旋转。红黑树放宽为「最长路径不超过最短路径 2 倍」，**插入最多 2 次旋转、删除最多 3 次旋转**，在读写混合场景下综合成本更低——这也是 Java `TreeMap`、`HashMap`、Linux `epoll`（管理 fd）与 CFS 调度器都选用红黑树的原因。

| 结构 | 平衡策略 | 写调整成本 | 典型应用 |
|---|---|---|---|
| AVL 树 | 高度差 ≤ 1（严格平衡） | 高，可能多次旋转 | 极度读多写少场景 |
| 红黑树 | 最长路径 ≤ 2 × 最短路径（近似平衡） | 低（插入 ≤ 2 次、删除 ≤ 3 次旋转） | `TreeMap`、`HashMap` 树化、Linux `epoll` |
| 跳表（SkipList） | 概率多层索引 | 局部修改指针，无全局旋转 | Redis ZSet、`ConcurrentSkipListMap` |

> Redis ZSet 选择跳表而非红黑树，是因为跳表**范围查询自然、代码实现简单，且并发场景下局部加锁更容易**（参见 [redis-core-tech 02 讲：数据结构](../../../redis-core-tech/1.fundamentals/02-data-structures/02-data-structures.md)）。

### Q2：旋转为什么不会破坏二叉查找树的顺序？

旋转只改变局部父子关系，严格保持节点的中序遍历顺序。以左旋为例：

```text
      X                       Y
     / \       左旋(X)       / \
    α   Y     ========>     X   γ
       / \    <========    / \
      β   γ    右旋(Y)    α   β
```

旋转前后，中序遍历始终是 `α < X < β < Y < γ`，节点之间的大小关系完全不变。旋转改变的是**树高和形状**，不是排序规则。

### Q3：`HashMap`、`TreeMap` 和 `PriorityQueue` 怎么选？

| 需求 | 更合适结构 | 原因 |
|---|---|---|
| 按 Key 精确查询 | `HashMap` | 平均 O(1) |
| Key 全局有序、范围查询、找前驱后继 | `TreeMap` | 红黑树维持有序 |
| 只关心最大或最小元素 | `PriorityQueue` | 堆顶 O(1)，调整 O(log n) |
| 有序遍历 + LRU 顺序 | `LinkedHashMap` | 哈希定位 + 双向链表 |

**需要全局排序时不能用堆替代 `TreeMap`；只取最小值时也没必要让 `TreeMap` 维护完整有序性。**

### Q4：最小堆是红黑树的特殊情况吗？

不是。二者约束不同：

- 红黑树是有序二叉查找树，支持有序遍历、精确查询和范围查询。
- 最小堆只保证父节点不大于孩子，兄弟节点无顺序关系，不能高效做任意值查找或范围查询。

二者都能较快取得最小值，但设计目标不同，不能互相视为特例。

### Q5：`LinkedHashMap` 为什么能实现 O(1) 的 LRU 更新？

哈希表负责以平均 O(1) 找到节点，双向链表负责以 O(1) 摘除节点并移动到尾部。容量超限时，头节点就是待淘汰节点，也能 O(1) 定位。这种设计结合了两个结构各自的优势，但每个节点需要支付额外指针和内存成本。

### Q6：`PriorityQueue` 的迭代器能按优先级输出吗？

不能。数组只满足堆性质，不是完整排序数组。若需要按优先级依次处理，应重复调用 `poll()`；遍历迭代器不会自动排序。此外，`PriorityQueue` 不是线程安全队列，并发场景应使用 `PriorityBlockingQueue` 等实现。

---

## 三、实践要点

- **先明确「有序」的类型**：全局有序用 `TreeMap`，访问有序用 `LinkedHashMap`，只需最值用堆。
- **一致性哈希必须处理环回绕**：`ceilingKey` 查不到时取 `firstKey`；真实工程还要考虑虚拟节点和节点变更。
- **LRU 淘汰条件是 `size() > maxCapacity`**，并注意访问顺序模式下 `get` 会修改链表结构。
- **定时调度关注堆顶，不扫描全部任务**；新任务更早到期时必须能唤醒等待线程。
- **堆适合极值，不适合搜索任意元素**：`contains` 和按值删除仍是 O(n)。
- **这些集合默认都不是线程安全容器**，并发使用要重新选择同步或并发实现（例如 RocketMQ `ProcessQueue` 使用 `ReentrantReadWriteLock` 保护内部的 `TreeMap`）。

---

## 四、深入追问

### Q1：为什么 `HashMap` 树化选择红黑树，而不是普通 BST、AVL 树或堆？

- 普通 BST 在有序 Key 插入时会退化为链表，无法解决最坏路径。
- 堆只能快速取极值，不能按 Key 做有序查找。
- AVL 树虽然查询略快，但插入删除旋转更频繁，维护成本高。
- 红黑树既维持 Key 有序、把查找控制在 O(log n)，又把写调整限制在常数次旋转内。但短链表更简单、更省内存，所以只有满足「链表长度 ≥ 8 且表容量 ≥ 64」时才树化（参见 [03 数组与链表](../03-arrays-and-linked-lists/03-arrays-and-linked-lists.md)）。

### Q2：`TreeMap` 与一致性哈希的复杂度如何表述？

定位环上节点为 O(log n)，增加或删除节点也是 O(log n)。但「只迁移少量数据」是一致性哈希路由规则带来的结果，不是 `TreeMap` 自动完成的；真实系统仍需实现数据迁移、副本和虚拟节点管理。

### Q3：最小堆为什么适合用数组而不是链式树？

完全二叉树节点可以紧凑映射到数组，无需为每个节点存储父子和兄弟指针；父子下标可直接计算，连续布局也更利于缓存。堆的形状始终接近完全二叉树，因此不必支付通用链式树的额外成本。

### Q4：面试中如何概括本讲？

> `TreeMap` 用红黑树维持全局有序，支持 O(log n) 的查询、前驱后继和范围操作，适合一致性哈希环和消费快照；`LinkedHashMap` 用哈希表加双向链表同时提供快速定位和顺序维护，访问顺序模式可以实现 LRU；`PriorityQueue` 用数组维护完全二叉堆，堆顶读取 O(1)、插入删除 O(log n)，适合定时调度等只关心最值的场景。选型的关键不是记 API，而是判断业务需要精确查询、全局有序、访问顺序还是最值语义。
