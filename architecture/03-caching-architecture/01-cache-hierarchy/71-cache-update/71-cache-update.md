# 71 缓存更新：从删除到更新

> 章节：三、缓存架构篇 > 3.1 缓存层级

## 一、核心总结

这篇文章的核心论点是：**在高 QPS 场景下，“删除缓存”本身就是在亲手制造确定性的风险空窗；千万 QPS 下需要从根本上重新审视“缓存是否可以为空”这个假设。**

### 1. 缓存更新的两种哲学

- **删除派（Cache-Aside）**：更新 DB → 删除缓存 → 下次读 Miss 时回源 DB 并回填。简单可靠、一致性易理解，但**删除到回填之间存在空窗期**。
- **推送派（Active Update）**：更新 DB → 产生变更事件 → 异步消费直接用新值覆盖写入缓存。读路径上**缓存永远有值、永不为空**，用系统复杂度换读路径的极致稳定性。

### 2. 算一笔账：热 Key 删除后的 5ms 空窗期

假设一个热 Key 被删后，查 DB 并回填需要 **5ms**：

| QPS 量级 | 5ms 窗口内请求数 | 穿透影响与本质 |
|---|---|---|
| **10 万 QPS** | 500 | 可控，DB 有余量能扛住 |
| **100 万 QPS** | 5,000 | 有压力，必须上防击穿保护（SingleFlight / 分布式锁） |
| **1000 万 QPS** | **50,000** | 即使有 SingleFlight，**等待队列本身就是瓶颈**（占满线程/连接 → RT 飙升 → 上游超时重试 → 级联雪崩） |

### 3. 三阶段演进路线

> **核心理念**：每一次演进都不是否定前一阶段，而是在新量级下重新定义风险容忍度。

| 阶段 | 适用规模 | 核心策略 | 关键手段 |
|---|---|---|---|
| **阶段一** | 十万 QPS | 经典 Cache-Aside | 先更新 DB 再删缓存，读 Miss 回填 |
| **阶段二** | 百万 QPS | 删除 + 防击穿（减少 Miss 冲击） | `SingleFlight` 请求合并 + 短 TTL 过渡（不立即 `DEL`）+ 空值填充 |
| **阶段三** | 千万 QPS | 主动推送更新（彻底消除 Miss） | `MySQL Binlog → Canal/Debezium → MQ → 异步覆写 Redis` |

**为什么千万级选 Binlog CDC 而不是业务代码双写？**
1. **写入原子性**：Binlog 仅在 DB 确认提交后才产生事件，避免“DB 成功、缓存失败”。
2. **集中治理**：变更逻辑统一在 CDC 消费端收口，不散落在业务代码各处。
3. **捕获绕过业务的变更**：DBA 手动订正、数据迁移脚本改库也能自动同步缓存。
4. **天然有序**：Binlog 按提交顺序记录。

### 4. 主动推送的三大设计决策 + 一个容易被忽视的亮点

1. **防乱序写脏（版本号因果一致性）**：写入缓存时携带单调递增版本号（Binlog 位点或更新时间戳），只接受更高版本的值，旧消息晚到直接拒绝。
2. **推送延迟期间的写后读一致（Read-Your-Writes）**：对强要求“刚写完立刻看到”的场景，可在写端设极短标记（如 200ms TTL）引导该请求直查 DB。
3. **消费端故障兜底**：**主动推送不是取代 Cache-Aside，而是在其上增加一条“快速通道”**——缓存仍保留 TTL（如 30 分钟），CDC 故障时缓存不会被清空，到期后自动回退到 Cache-Aside，并配消费延迟告警。
4. **缓存值的构建成本（实战高价值点）**：像商品详情页往往需要聚合 5~6 个数据源（耗时 50ms+），用删除派会让一次 Miss 变成昂贵的聚合风暴；用主动推送可在消费端**从容异步聚合后一次性覆写**，完全不影响在线读请求 RT。

---

## 二、资深 Java 架构师视角拓展

### 1. Java 中如何原子落地“带版本号防乱序写入”？（Redis Lua）

如果 Java 消费端先 `GET` 版本号、在内存里比较后再 `SET`，多线程并发消费时依然是非原子的（可能被插队覆盖）。生产必须用 **Redis Hash + Lua 脚本**保证原子 CAS 更新：

```lua
-- KEYS[1]: cacheKey
-- ARGV[1]: newValue, ARGV[2]: newVersion, ARGV[3]: ttlSeconds
local curVer = redis.call('HGET', KEYS[1], 'ver')
if (not curVer) or (tonumber(ARGV[2]) > tonumber(curVer)) then
    redis.call('HSET', KEYS[1], 'val', ARGV[1], 'ver', ARGV[2])
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
    return 1 -- 更新成功
end
return 0 -- 拒绝旧版本
```

### 2. Java 侧 `SingleFlight` 怎么实现？以及它的“线程池拖垮”陷阱

- **进程内 SingleFlight**：直接使用 **Caffeine `LoadingCache.get(key, k -> loadFromDb(k))`**，底层基于 `ConcurrentHashMap.compute()` 按 Key 分段加锁，天然保证单机内同一 Key 并发 Miss 只放行 1 个线程回源。
- **反噬陷阱（文章提到的“等待队列瓶颈”）**：假设某爆款 Key 触发回源，但下游 DB/聚合 RPC 突然抖动耗时 3 秒，此时这台机器上 500 个 Tomcat 工作线程会全部阻塞在同一个 Key 的 `compute()` 锁上——**导致整台机器线程池打满，连带拖垮其他完全不相关的接口！**
- **进阶解法——逻辑过期（Logical Expiration）**：缓存 Key 不设物理删除（或物理 TTL 设很长），而是在 Value 里存一个 `expireAt` 时间戳。读请求发现逻辑过期时，**立即把旧值返回给用户（0 等待、不占线程）**，同时只放行 1 个异步线程去后台刷新，彻底消灭等待队列。

### 3. 辩证看待“写后读一致（200ms 标记直查 DB）”的防误伤红线

文章提到“写完 DB 在缓存设一个 200ms 标记，读到标记直接回源 DB”。在生产落地时**必须严格区分数据归属，严防误伤**：
- **个人私有数据（如用户修改自己的昵称、收货地址）**：✅ 适用！标记绑定在**该用户维度**（Cookie / Session / `userId`），只让修改者本人 200ms 内直查主库，对 DB 零压力。
- **全网公共热点数据（如运营修改爆款商品价格）**：❌ **严禁设全局标记！** 如果给爆款商品设全局 200ms 标记，接下来 200ms 内全网几万个并发读请求会全部穿透打垮 DB。公共热点宁可接受几百毫秒的 CDC 推送延迟，运营预览则通过专属参数（如 `?preview=true`）单独直查主库。

### 4. Binlog CDC 消费端的“写放大与微批去重”

真实电商场景中，运营批量改价（`UPDATE item SET tag='618' WHERE ...`）或秒杀扣库存，1 秒钟可能产生几十万条 Binlog 行事件；如果每条 Binlog 都立刻去调 5~6 个下游 RPC 做聚合再写 Redis，**CDC 消费端会瞬间把下游服务打爆**。
- **生产解法**：在 CDC 消费端按业务主键做 **短时间窗微批去重合并**（例如每 100ms 攒一批消息，按 `itemId` 去重，同一商品 100ms 内变更 50 次只触发 **1 次** 聚合查询与 **1 次** Redis 写入）。

### 5. 为什么大厂核心链路越来越少用“延迟双删”？

经典八股常讲“延迟双删（先删缓存 → 更 DB → `sleep(500ms)` 再删缓存）”，但它本质上只是**删除派的补丁**：
- 完全没有解决高 QPS 下的**缓存空窗与击穿风暴**；
- `sleep(500ms)` 要么阻塞业务线程、要么引入额外的延迟队列复杂度，且 500ms 根本覆盖不了主从延迟抖动；
- 因此现代高并发架构的演进共识是：**中小流量用标准 Cache-Aside（先更 DB 再删缓存）+ 重试兜底，大流量核心读链路直接上逻辑过期或 Binlog CDC 主动推送 + 版本号**。

---

## 三、深度提问与自检清单

1. **在 Binlog CDC 主动推送模式下，如果某个商品详情缓存由 5 张表（商品表、价格表、促销表、店铺表、评价表）聚合而成，任何一张表变更都要重算整个缓存吗？**
   - *破题思路*：按变更频率做**大对象拆分**——静态基础信息（商品+店铺）走一个 Cache Key，高频变动字段（价格/促销/评价数）拆成独立的轻量 Key 或用 Redis Hash 分字段 `HSET` 局部更新，避免改一个评价数把整页大 JSON 重算一遍。
2. **如果 CDC 消费端挂了 10 分钟，期间数据库发生大量更新，消费者重启后瞬间涌入海量积压 Binlog，怎么避免把下游聚合服务和 Redis 打垮？**
   - *破题思路*：消费端必须具备**限速消费 + 窗口去重合并**能力；如果积压时间过长且业务允许，可触发按最新状态全量/增量扫描重建，而不是老老实实逐条重放 10 分钟前的过时历史版本。
3. **Kafka/RocketMQ 多分区消费时，怎么保证同一条商品记录的两次变更尽量有序？既然有了版本号 Lua 校验，还需要顺序消息吗？**
   - *破题思路*：投递 MQ 时按 `itemId` 做 Hash 路由到同一个 Partition/Queue，正常情况下就能保证单 Key 顺序；而**版本号 Lua 校验是终极安全兜底**（即使发生 Rebalance、重试或并发多线程消费导致乱序，也能保证最终收敛到最新版本，绝不被旧值覆盖）。
4. **文章第二阶段提到“短暂过期而非立即删除（把 TTL 改成几百毫秒）”，这招的真实适用场景和局限是什么？**
   - *破题思路*：适合高并发热点变更时作为**缓冲过渡**（避免 `DEL` 瞬间引发的硬空窗，同时配合异步刷新）；但局限是如果不配合异步主动刷新，几百毫秒后 Key 依然会过期并触发一次集中 Miss，因此它更常与“异步刷新 + SingleFlight”组合使用。
5. **在 CDC 主动推送模式下，为什么数据库删除了一条记录（`DELETE`），缓存不能直接忽略，而必须处理？**
   - *破题思路*：DB 删除（或商品下架）后，CDC 必须把缓存里的旧值**更新为“已下架/空值占位标记（短 TTL）”或直接删除**，否则用户会一直看到已下架商品，且直接删除还要防穿透。

---

## 四、面试中如何高分呈现（通用大厂 / 字节跳动高并发视角）

面试官问“缓存更新策略怎么选？为什么先更新 DB 再删缓存？”，90% 的候选人只会背“先更 DB 再删缓存 + 延迟双删”。如果你想瞬间展现出**资深 Java 架构师 / 字节高并发水准**，按下面 3 步回答：

### 1. 先破题：打破“删除缓存永远是最优解”的思维定式
> **话术示范**：  
> “在十万 QPS 以内，经典 Cache-Aside（先更新 DB 再删缓存）确实是最优解，简单、一致性好。但当单 Key 流量跨入百万/千万 QPS 时，**‘删除缓存’本身就是在亲手制造风险空窗**——哪怕回源 DB 只要 5ms，千万 QPS 下这 5ms 就会积压几万个并发请求。如果是商品详情这种跨多数据源聚合的缓存（构建耗时 50ms+），一次删除直接就能把线程池和下游打穿。”

### 2. 讲清三阶段演进与落地工具链（展现量级敏感度）
> **话术示范**：  
> “所以我们在架构上按量级分三档演进：  
> - **日常中小流量**：标准 Cache-Aside（先更 DB 再删缓存 + MQ 异步重试防删失败）。  
> - **百万级热点**：加防击穿保护——进程内用 Caffeine `LoadingCache` 做 SingleFlight，更核心的爆款用**逻辑过期 + 异步单线程刷新**，避免几百个线程卡在内存锁上把 Tomcat 线程池拖垮。  
> - **千万级核心读链路**：从‘删除派’彻底转向 **Binlog CDC 主动推送（Canal → MQ → 消费端异步聚合覆写 Redis）**，让读路径上缓存永远有热数据，同时把多表聚合成本从在线读路径完全剥离到异步消费端。”

### 3. 主动亮出 3 个 CDC 生产级兜底细节（直接终结追问）
> **话术示范**：  
> “上 CDC 主动推送有三个必做的工程兜底：  
> 1. **防乱序写脏**：写入 Redis 必带单调递增版本号（Binlog 位点/时间戳），用 **Redis Hash + Lua 脚本**做原子 CAS 比对，只接受更高版本。  
> 2. **防写放大**：CDC 消费端按业务主键做 100ms 微批去重合并，防大促批量改价或高频扣库存把下游聚合接口打爆。  
> 3. **故障自动回退**：主动推送只是加在 Cache-Aside 之上的‘快速通道’，缓存依然保留 TTL 兜底，万一 CDC 链路挂了，缓存不会被清空，到期自动无缝回退到 Cache-Aside，配合消费延迟告警即可快速恢复。”

---

## 五、实战细节与延伸 FAQ

### 1. Java 实现 `SingleFlight`（并发回源合并）

利用 `ConcurrentHashMap<K, CompletableFuture<V>>` + `putIfAbsent`，只放行首个到达的线程查 DB，其余并发线程带超时复用同一个 `CompletableFuture`：

```java
public class SingleFlight<K, V> {

    private final ConcurrentHashMap<K, CompletableFuture<V>> inFlight = new ConcurrentHashMap<>();

    public V execute(K key, Supplier<V> loader, long timeoutMs) throws Exception {
        Objects.requireNonNull(key, "key must not be null");
        Objects.requireNonNull(loader, "loader must not be null");

        CompletableFuture<V> newFuture = new CompletableFuture<>();
        CompletableFuture<V> existing = inFlight.putIfAbsent(key, newFuture);
        if (existing != null) {
            return awaitResult(existing, timeoutMs);
        }
        return loadAndComplete(key, loader, newFuture);
    }

    private V loadAndComplete(K key, Supplier<V> loader, CompletableFuture<V> future) {
        try {
            V value = loader.get();
            future.complete(value);
            return value;
        } catch (Throwable ex) {
            future.completeExceptionally(ex);
            throw ex;
        } finally {
            // 按 (key, future) 精确移除，防并发边界下误删新一轮 future
            inFlight.remove(key, future);
        }
    }

    private V awaitResult(CompletableFuture<V> future, long timeoutMs) throws Exception {
        long safeTimeoutMs = timeoutMs > 0 ? timeoutMs : 1000L;
        try {
            return future.get(safeTimeoutMs, TimeUnit.MILLISECONDS);
        } catch (ExecutionException ex) {
            Throwable cause = ex.getCause();
            if (cause instanceof RuntimeException runtimeEx) {
                throw runtimeEx;
            }
            throw new RuntimeException("SingleFlight loader execution failed", cause);
        }
    }
}
```

### 2. Cache-Aside 写操作为什么只删不写？以及“读写并发回填乱序”怎么看？

- **为什么只删不写**：
  1. **防并发写乱序**：写 A（100）与写 B（200）并发，若 B 先更缓存、A 后更缓存，会留下永久脏值 100；而删除是幂等的。
  2. **懒加载省算力**：高频写、低频读的复杂聚合对象，删缓存只需轻量 `DEL`，不白算。
  3. **读写模型解耦**：写单表字段时手头没有完整聚合对象，删除最简单。
- **追问：先更 DB 再删缓存，会不会出现“读线程 A 读到 100 卡顿 → 写 B 更 200 删缓存 → 读 C 填 200 → 读 A 醒来把 100 覆盖回去”？**
  - **理论上完全存在**，但发生概率比“写后直接更新缓存”低几个数量级——因为必须同时满足：① 缓存刚好失效；② 读写同毫秒撞车；③ **一次读 DB 耗时竟比一次完整写 DB（加锁+写日志）+ 删缓存还慢**。
  - **工程解法**：常规业务靠 **TTL 兜底**即可接受；极致场景下，读回填用 **`SET key val NX EX ttl`**（已有新值直接跳过），或全链路走 **版本号 Lua CAS / Facebook Memcache Lease（租约）** 彻底根治。

### 3.「短暂过期而非立即删除」具体怎么操作？
- 不是执行 `DEL item:10086`，而是执行 **`PEXPIRE item:10086 200`**（将剩余 TTL 缩为 200ms）。
- **两大用途**：① 配合后台异步刷新，200ms 内老请求继续命中旧值，若异步刷新在 50ms 内完成并覆写续期，则全程零 Miss；② 运营批量改数时，对数百个热 Key 设置 `100ms ~ 3000ms` 随机短过期，把回源峰值错峰摊平。

### 4. MQ 已经能保证顺序，为什么还要用版本号 Lua 兜底？
MQ（同 Key 路由到同一 Partition/Queue）只能保证**正常态局部有序**，但以下 5 种生产异常会打破顺序：
1. 消费端开启多线程并发消费；
2. 单条旧消息失败进重试队列，晚于新消息消费成功；
3. Kafka Partition 扩容 / Rebalance 导致同 Key 落到新旧两个分区并发消费；
4. 多链路并发写同一缓存（CDC + 预热补偿 + 业务回填）；
5. 严格单线程顺序消费在异常消息阻塞时会拖死整条分区吞吐。
> **结论**：MQ 分区保“99% 正常有序”，Redis Lua 版本号校验保“100% 终极兜底”。

### 5.「200ms 短暂标记」是修改原 Key 的 TTL 吗？
- **技术上** Redis 支持对已存在的 Key 用 `EXPIRE` / `PEXPIRE` 修改 TTL；
- **但文中的“短暂标记”是单独写一个极小的辅助 Key**（如 `SET updating:user:999:item:10086 1 PX 200`），不动原缓存 `item:10086`。读路径先检查该辅助标记（可与原 Key 合并 `MGET`），存在则绕过缓存直查 DB，200ms 后自动过期恢复走正常缓存。
