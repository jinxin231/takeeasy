# 76 Pipeline 批量：从单条到批量

> 章节：三、缓存架构篇 > 3.2 分布式缓存

## 一、核心总结

这篇文章的核心论点是：**当 Redis CPU 才 30% 但客户端 QPS 死活上不去时，瓶颈往往不是 Redis 慢，而是每条命令独占 1 个 RTT 的网络硬天花板；Pipeline 通过把“一问一答”变成“一次问完、一次答完”，同时砍掉 RTT 次数和网卡 PPS 压力。**

### 1. 算一笔账：为什么 0.2ms RTT 是吞吐天花板？

假设同机房单次 RTT = **0.2ms**（Redis 自身执行仅微秒级）：
- 单条命令模式下，**单连接理论 QPS 上限 = $1000\text{ms} \div 0.2\text{ms} = 5,000$ QPS**。
- 10 万 QPS 需 20 连接（尚可）；100 万 QPS 需 200 连接（吃力）；**1000 万 QPS 需 2,000 连接（连接资源告急）**。
- 更致命的是千万 QPS 下的 **网卡 PPS（每秒数据包数）瓶颈**——每条独立命令都产生独立系统调用与 TCP 包，逼近网卡 PPS 上限时丢包与延迟会急剧飙升。

### 2. Pipeline 的本质与三大特征

Pipeline **不是 Redis 服务端的特殊功能**，而是**客户端利用 TCP 全双工特性**的通信优化：客户端连续发出 N 条命令不等响应，最后一次性读取所有响应；Redis 服务端照旧逐条执行、零改造。
1. **不具备原子性**（与 `MULTI/EXEC` 事务是两回事，执行期间会穿插其他客户端命令）。
2. **收益来自减少 RTT 和 PPS**：100 条命令总网络耗时从 `20ms` 降至 `0.2ms`，1000 条从 `200ms` 降至 `0.2ms`。
3. **批量大小不是越大越好**（过大撑爆 Redis 输出缓冲区、拉长单请求等待延迟、加剧 Cluster 路由复杂度）：
   - **10 ~ 50**：在线延迟敏感业务（交易链路）；
   - **50 ~ 200**：常规业务（用户信息批量加载、Feed 流渲染）；
   - **200 ~ 1000**：离线/准实时（数据预热、批量写入）。

### 3. Redis Cluster 下的分片感知 Pipeline

Cluster 模式下不同 Key 落在不同节点，不能塞进同一条 Pipeline。标准解法：**按 Key 算 Slot → 按 Slot 归属节点分组聚合 → 并行发往各节点 → 按原始顺序拼装响应**。  
千万 QPS 下需额外关注：① Slot 迁移期间部分命令收到 `MOVED`/`ASK` 要**局部拆分重试**而非整批失败；② 节点故障快速感知与防重试风暴；③ 热 Key 导致单个节点分组倾斜。

### 4. 四种批量手段对比与“业务层批量化思维”

| 方案 | 原理 | 原子性 | 适用场景 |
|---|---|---|---|
| **Pipeline** | 客户端攒批，减 RTT 与 PPS | 无 | 批量读写独立 Key |
| **MGET / MSET** | Redis 原生批量命令 | 单命令原子 | 批量读写 String 类型 |
| **Lua 脚本** | 服务端执行，一次 RTT | 有 | 需要原子性的复合操作 |
| **Pipeline + Lua** | 批量提交多个 Lua 脚本 | 单脚本内原子 | **千万 QPS 常用：高吞吐 + 部分原子性** |

> **更上一层的架构思维**：真正的批量化应从**业务层建模**开始（例如商品详情的 5 个维度 Key，不要写成 5 个串行独立方法，而应在业务层收口为一次批量拉取）。

---

## 二、资深 Java 架构师视角拓展

### 1. Java 客户端（Lettuce / Redisson）写 Pipeline 的 3 个真实生产坑

1. **Spring `RedisTemplate.executePipelined()` 在 Cluster 模式下可能直接报错**：
   - Spring Data Redis 早期/部分配置下的 `LettuceConnection.openPipeline()` 在 Cluster 模式下不支持跨 Slot 管道，会直接抛 `UnsupportedOperationException`。
   - **生产正确姿势**：Cluster 下跨节点批量，直接用 **Redisson `RBatch`**（内置自动按 Slot 分组并行发 Pipeline）或 **Lettuce 原生 `RedisAdvancedClusterAsyncCommands`**（手动控制 flush）。
2. **Lettuce 手动关闭 `autoFlush` 绝不能用在“全局共享单连接”上！**
   - Lettuce 默认每发一条命令就 `flush`（`autoFlushCommands = true`）；若要真正攒批，必须借用**独立连接**（不可与普通请求共享），再执行：
     ```java
     conn.setAutoFlushCommands(false); // 关闭自动刷盘，开始攒批
     try {
         List<RedisFuture<String>> futures = keys.stream()
             .map(async::get)
             .toList();
         conn.flushCommands(); // 一次性打包发出
         LettuceFutures.awaitAll(2, TimeUnit.SECONDS, futures.toArray(new RedisFuture[0]));
     } finally {
         conn.setAutoFlushCommands(true); // 必须恢复，否则归还连接池后坑死下一个线程！
     }
     ```
3. **批量控制必须“条数 + 字节数”双上限**：
   - 100 条 × 50KB 大对象 = 5MB 单次响应，100 并发就是 500MB，瞬间触发 Redis `client-output-buffer-limit` 强制踢断连接，并导致 Java 端分配大对象引发 Full GC。生产建议：**单批条数 ≤ 200 且预估总字节 ≤ 1MB**。

### 2. 单请求只查 1 个 Key 怎么用 Pipeline？—— 跨请求微批聚合（Auto-Pipelining）

千万 QPS 架构中，即使每个在线 HTTP 请求只查 1 个 Key，也可以在 **SDK / Proxy 层**做**跨请求自动攒批**（类似 Kafka Producer 的 `batch.size + linger.ms`）：
- 将同一时间窗内来自不同业务线程的独立命令放进无锁队列；
- 只要满足 **“攒够 50 条 OR 超过 0.5ms（取先到）”**，立刻打包成一个 Pipeline 发给 Redis，响应回来再精准路由唤醒各自线程；
- 用 **0.5ms 的微小延迟** 换取 **5~10 倍吞吐提升与 90% 网卡 PPS 下降**。

### 3. 业务层建模的终极优化：Hash Tag + `HMGET`

针对文章提到的“商品详情 5 个维度（基础信息、价格、库存、评价、收藏）串行 5 次 `GET`”：
- **进阶写法 1**：用 **Hash Tag** 命名（`{item:10086}:base`、`{item:10086}:price`...），强迫 5 个 Key 落在同一个 Slot，直接用 **1 次 `MGET`** 拉完（1 节点、1 次 RTT、无跨分片聚合开销）。
- **进阶写法 2**：若 5 个维度生命周期一致，直接合并成 **1 个 Redis Hash**，用 **1 次 `HMGET item:10086 base price stock rating fav`** 拉回，连 Key 元数据内存都省了 80%。

---

## 三、深度提问与自检清单

1. **既然 Pipeline 不具备原子性，如果我用 Pipeline 一次发送 100 条写命令，执行到第 50 条时网络断了，怎么处理？**
   - *破题思路*：客户端无法知道这 100 条里究竟成功了多少条（可能是 0 条、50 条或 100 条）。因此 Pipeline 里的写命令**必须设计成幂等的**（如 `SET`、`HSET`、`SADD`），网络异常时可直接安全重试；严禁把非幂等的 `INCRBY` 裸放进无幂等保护的 Pipeline 重试（否则会重复累加）。
2. **Pipeline 和 `MGET` 都能一次查 100 个 String Key，它们在 Redis 服务端的执行有什么本质区别？**
   - *破题思路*：**`MGET` 是一条命令**，Redis 单线程一次原子执行完（期间不会插入其他客户端命令），且只解析一次命令协议、只产生 1 个数组响应；**Pipeline 100 条 `GET` 是 100 条独立命令**，期间可能穿插其他客户端请求，且协议解析开销略高于 `MGET`。因此在单节点/同 Slot 纯 String 读写时，**优先 `MGET`/`MSET`**；需要混合多种数据结构命令（如 `GET` + `HGET` + `ZRANGE`）时才用 Pipeline。
3. **如果一个 Pipeline 里塞了 5 万条命令，除了占内存，还会对 Redis 集群造成什么灾难性后果？**
   - *破题思路*：**阻塞 Redis 主线程引发全集群雪崩！** 虽然网络只走 1 次 RTT，但 Redis 单线程连续解析、执行 5 万条命令并序列化超大响应包可能需要几十到上百毫秒——这期间**所有其他在线业务的请求全部卡死超时**。
4. **Redis Cluster 下，如果 100 个 Key 经过 Slot 分组后刚好落在了 20 个不同节点上，并行发 20 个 Pipeline 的整体耗时由谁决定？**
   - *破题思路*：**长尾效应（木桶效应）**——总耗时由最慢的那个节点决定（$T_{\text{total}} = \max(T_1, T_2, \dots, T_{20})$）。只要 20 个节点里任意 1 台出现 GC/fork/热 Key 抖动，整批请求的 P99 就会被拖慢；因此并行分片数越多，越要配好单节点健康摘除与超时隔离。
5. **什么时候应该用「Pipeline + Lua」组合？举一个具体业务场景。**
   - *破题思路*：比如**批量扣减购物车中 10 个商品的库存**或**批量带版本号更新 50 个商品缓存**——每个商品的“查版本+比对+写入”必须原子（用 Lua 保证），但 50 个商品之间相互独立（用 Pipeline 合并成 1 次 RTT 发完），既保证了每个 Key 的因果一致性，又把网络耗时压低了 50 倍。

---

## 四、面试中如何高分呈现（通用大厂 / 字节跳动高并发视角）

面试官问“Redis Pipeline 原理和注意事项”，初级候选人只答“减少 RTT、非原子性”。想展现资深 Java 架构师水准，按以下 **3 步立体作答**：

### 1. 用“量化算账 + 网卡 PPS”讲透为什么必用 Pipeline
> **话术示范**：  
> “同机房 RTT 0.2ms 下，单条命令模式的单连接上限只有 5,000 QPS，想靠堆连接数硬扛千万 QPS 会把连接数和**网卡 PPS**全部打满。Pipeline 利用 TCP 全双工把多条命令合并进少数 TCP 包，同时把 RTT 和 PPS 压低一到两个数量级，而 Redis 服务端零改造。”

### 2. 讲清工程边界（批量控制 + Cluster 分片 + 幂等）
> **话术示范**：  
> “但 Pipeline 用不好就是定时炸弹：  
> 第一，批量必须按**条数（在线 10~50，常规 50~200）和总字节数（≤ 1MB）双重控容**，防止撑爆 Redis `client-output-buffer` 或长时间独占单线程拖垮其他业务；  
> 第二，在 Redis Cluster 下要走**分片感知并行 Pipeline**（如 Redisson `RBatch` 或 Lettuce 独立连接手动关 `autoFlush`，绝不能在全局共享连接上关 `autoFlush`），且处理好 Slot 迁移 `MOVED/ASK` 的局部重试；  
> 第三，因为无原子性，Pipeline 里的写命令必须保证**幂等**，需要单 Key 复合原子又高吞吐时用 **Pipeline + Lua** 组合。”

### 3. 拔高到“业务层批量化建模”与“跨请求自动攒批”
> **话术示范**：  
> “更进一步，优化不能只停留在 Redis 客户端：在业务层我们优先通过 **Hash Tag + `MGET` 或合并成 Redis Hash 用 `HMGET`** 从源头消灭串行多 Key 查询；在千万 QPS 网关/SDK 层，甚至可以做类似 Kafka `linger.ms` 的**跨请求微批聚合（Auto-Pipelining）**，用 0.5ms 延迟换数倍吞吐。”

---

## 五、实战细节与延伸 FAQ

### 1. RTT 是什么？怎么判断“Redis CPU 才 30% 但 QPS 上不去”是网络 RTT 瓶颈？
- **RTT（Round-Trip Time）**：数据包从应用出发到 Redis 再返回结果“一来一回在路上的时间”。同机房内网约 `0.2ms`，而 Redis 内存执行仅约 `0.01ms`——95% 的时间耗在路上。
- **三步排查 + 公式验证**：① 看 Redis 监控（CPU 低、无卡顿）；② 看 Java 监控（CPU 不高、`jstack` 线程大量阻塞在 `socketRead`）；③ 套公式 $\text{最大 QPS} = \text{并发连接数} \div \text{单次 RTT}$ 验证是否撞上天花板。
- **警惕 `SLOWLOG` 盲区**：`SLOWLOG` **只记单线程纯命令执行耗时**，不包含① 高并发排队等待、② `bgsave`/`AOF` `fork()` 停顿（需看 `latest_fork_usec` 与 `latency doctor`）、③ BigKey 网络回传耗时、④ 宿主机 THP/Swap 卡顿。只有同时满足 **CPU 低 + `SLOWLOG` 与 `latency` 无毛刺 + `INFO commandstats` 单命令仅几微秒 + 客户端实测耗时 ≈ `ping` RTT**，才能 100% 锁定为 RTT 瓶颈。

### 2. Java 连接 Redis 的常见类与黄金选型组合

```text
Spring 封装层：StringRedisTemplate / RedisTemplate
                    ↓
底层驱动层：  Lettuce（Boot 默认，Netty 异步） | Jedis（同步连接池） | Redisson（分布式工具箱）
```

- **`StringRedisTemplate`**（推荐日常主力）：名字里的 `String` 指的是 **UTF-8 字符串序列化方式**而非仅限 Redis String 类型——它原生支持全部 Redis 结构（`opsForValue` / `opsForHash` / `opsForList` / `opsForSet` / `opsForZSet` / `opsForGeo` / `opsForStream`），存对象时用 Jackson/Fastjson2 手动转 JSON，跨语言可读且最可控。
- **`RedisTemplate<K, V>`（慎用默认配置！）**：默认用 `JdkSerializationRedisSerializer`，会在 Key/Value 前写入 Java 原生序列化魔数头 `\xac\xed\x00\x05...`（`redis-cli` 查不到原 Key、无法跨语言、改包名/字段或 `serialVersionUID` 变更直接反序列化报错、体积膨胀 2~5 倍且存在安全隐患）；若使用必须显式配置 Key 为 `StringRedisSerializer`、Value 为 Jackson JSON 序列化器。
- **`Lettuce` 原生 API**：追求极致异步性能、WebFlux 或精细控制 Pipeline 时直接用。
- **`Jedis` / `JedisCluster`**：老牌同步阻塞 BIO，集群下每节点独立连接池易连接爆炸，新项目优先 Lettuce。
- **`RedissonClient`**：分布式锁（`RLock` 自动续期）、布隆过滤器（`RBloomFilter`）、限流器、以及 **Cluster 跨分片批量（`RBatch`）**。
- **生产黄金组合**：日常普通缓存用 **`StringRedisTemplate`（底层 Lettuce）** + 分布式锁/布隆/Cluster 批量用 **`RedissonClient`**。

### 3. Java Pipeline 实战代码示例

```java
// 方式 A：StringRedisTemplate（单机 / Proxy 模式，按 200 条/批分片）
public List<Object> batchQueryWithPipeline(List<String> keys) {
    List<Object> allResults = new ArrayList<>(keys.size());
    for (List<String> batch : Lists.partition(keys, 200)) {
        List<Object> batchRes = stringRedisTemplate.executePipelined((RedisCallback<Object>) conn -> {
            for (String key : batch) {
                conn.stringCommands().get(key.getBytes(StandardCharsets.UTF_8));
            }
            return null;
        });
        allResults.addAll(batchRes);
    }
    return allResults;
}

// 方式 B：Redisson RBatch（Redis Cluster 跨分片，自动按 Slot 分组并行）
public List<?> batchQueryInCluster(List<String> keys) {
    RBatch batch = redissonClient.createBatch();
    for (String key : keys) {
        batch.getBucket(key, StringCodec.INSTANCE).getAsync();
    }
    return batch.execute().getResponses();
}
```

### 4. 生产中不是 `for` 循环的场景，还能用 Pipeline 吗？（3 大高频场景）
1. **单请求内“多维数据拼装”**：如商品详情页一次需查 String（基础信息）+ Hash（价格）+ String（库存）+ Set（是否收藏），无先后依赖但类型不同（用不了 `MGET`），打包 1 个 Pipeline 把 4 次 RTT 压成 1 次。
2. **单请求内“多动作组合写”**：如发帖同时 `SET` 内容 + `ZADD` 时间线 + `INCR` 计数，1 个 Pipeline 一次发出。
3. **跨请求自动攒批（Auto-Pipelining）**：即使每个 HTTP 请求只查 1 个 Key，SDK/Proxy 层可把 0.5ms 内来自不同并发线程的 50 条独立 `GET` 自动打包成 1 个 Pipeline 发出并回传分发，业务代码无感。
- *不能用的场景*：命令间存在**先后数据依赖**（第 2 条的 Key 依赖第 1 条的返回值）。
