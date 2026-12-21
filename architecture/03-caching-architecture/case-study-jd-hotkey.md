# 案例研读：京东开源实时热点探测框架 JD-HotKey 深度解析

> 开源仓库：[Gitee · jd-platform-opensource/hotkey](https://gitee.com/jd-platform-opensource/hotkey)  
> 延伸阅读：[京东零售技术公众号 · JD-HotKey 架构设计与实战](https://mp.weixin.qq.com/s/xOzEj5HtCeh_ezHDPHw6Jw)  
> 定位：结合《缓存架构篇（第 78～80 讲）》的 Java 生态最经典开源热点探测落地参考

---

## 一、核心定位：为什么 JD-HotKey 在 Java 生态独树一帜？

传统热 Key 方案（事前人工预估、改 Redis 源码、`redis-cli --hotkeys` 全库扫描、单机本地统计）要么**防不住突发热点**，要么**侵入性强**，要么**看不到集群全局流量**。

**JD-HotKey** 走出了一条极其轻巧优雅的路线：**完全不依赖、不侵入 Redis**，通过“**客户端本地预聚合上报 + Worker 集群一致性 Hash 滑动窗口计算 + Netty 长连接毫秒级推送 + Caffeine 本地接管**”，以纯 Java 实现了毫秒级分布式全局热点探测与推送。

- **实测性能参考**：单台 16 核 Worker 每秒可平稳处理 **30 万~37 万** 个 Key 探测任务，支持毫秒级向数千台业务应用实例广播推送。
- **不仅限于缓存**：除热点商品本地缓存外，还能直接用于**恶意刷子/爬虫用户 Pin 或 IP 拦截**、**突发热点接口本地熔断**。

---

## 二、整体架构与全链路时序（Mermaid 架构图）

### 1. 四大核心组件协作架构

```mermaid
flowchart TB
    subgraph Control["控制面与配置中心"]
        DB["Dashboard 控制台<br/>（规则配置 · 实时监控 · 人工干预热 Key）"]
        ETCD["etcd 集群<br/>（Worker 服务注册 · 探测规则下发 · 热点同步）"]
        DB <--> ETCD
    end

    subgraph Workers["计算核心：Worker 集群（Java + Netty）"]
        W1["Worker 1<br/>（滑动窗口计算）"]
        W2["Worker 2<br/>（滑动窗口计算）"]
        WN["Worker N<br/>（滑动窗口计算）"]
    end

    subgraph Clients["业务微服务集群（嵌入 Client SDK）"]
        C1["应用实例 1<br/>（本地聚合 + Caffeine）"]
        C2["应用实例 2<br/>（本地聚合 + Caffeine）"]
        CN["应用实例 N<br/>（本地聚合 + Caffeine）"]
    end

    Workers -- 启动注册 IP / 心跳 --> ETCD
    ETCD -- Watch 发现 Worker 列表与探测规则 --> Clients
    ETCD -- 下发规则变更 --> Workers

    Clients -- "1. 按 Key 一致性 Hash<br/>每 500ms 批量异步上报（Netty）" --> Workers
    Workers -- "2. 达阈值判定为热 Key<br/>毫秒级广播推送全集群（Netty）" --> Clients
```

### 2. 毫秒级探测与本地接管时序图

```mermaid
sequenceDiagram
    participant Biz as 业务代码
    participant SDK as Client SDK (JdHotKeyStore)
    participant Local as 本地 Caffeine
    participant Worker as 目标 Worker (一致性 Hash)
    participant Redis as 远端 Redis / DB

    Biz->>SDK: 1. JdHotKeyStore.isHotKey("sku_1001")
    SDK->>Local: 检查本地是否存在热点标记
    Local-->>SDK: 不存在（返回 false）
    Note over SDK: 2. 异步累加本地计数器（主路径零阻塞）
    Biz->>Redis: 走正常流程查询 Redis / DB
    Redis-->>Biz: 返回商品数据

    Note over SDK,Worker: 3. 每隔 500ms，SDK 将本地聚合的 {key, count} 批量异步发往固定 Worker
    SDK->>Worker: Netty 批量上报 {"sku_1001": 35}
    Note over Worker: 4. 环形数组滑动窗口累加全集群所有 Client 的上报计数<br/>（如 2 秒内累计超过阈值 1000 次 → 触发 toHot!）

    Worker->>SDK: 5. Netty 长连接毫秒级广播推送：sku_1001 晋升为热 Key！
    SDK->>Local: 写入热点标记（带规则定义的 TTL）

    Biz->>SDK: 6. 后续请求调用 JdHotKeyStore.getValue("sku_1001")
    SDK->>Local: 命中本地 Caffeine 缓存直接返回
    Local-->>Biz: 纳秒级返回（彻底绕过远端 Redis）
```

---

## 三、四大底层核心技术深度拆解

### 1. Client 端：本地预聚合 + 500ms 批量异步上报（极低主路径开销）
- **痛点**：如果每秒 10 万次请求每来 1 次就给 Worker 发 1 条网络包，Worker 和应用网卡瞬间就被打爆。
- **做法**：业务线程调用 `isHotKey(key)` 时，只在本地内存 `ConcurrentHashMap`（搭配 `LongAdder`）做极轻量计数，**主路径零网络 IO**；后台定时线程每 **500ms** 把所有 Key 的累计次数打包成一条批量消息（如 `{"sku_1001": 10000}`），通过 Netty 异步发给 Worker。网络包量直接压缩 **上万倍**！

### 2. 路由层：一致性 Hash 解决“分布式全局汇总”难题
- **痛点**：1,000 台应用实例都在访问 `sku_1001`，每台只有 100 QPS，合起来是 10 万 QPS。如果 Client 随机上报给任意 Worker，Worker 之间还得做复杂的跨节点状态同步。
- **做法**：Client 上报前对 `key` 做**一致性 Hash**，保证**全集群所有实例上报的同一个 `sku_1001` 必然落到同一台 Worker 上**！这样单台 Worker 就能在纯本地内存中算出该 Key 的全集群真实 QPS，无需任何分布式锁或 Worker 间通信；同时增减 Worker 节点时只影响 $1/N$ 的统计迁移。

### 3. Worker 端：环形数组滑动窗口（Sliding Window）
- Worker 为每个上报上来的 Key 维护一个基于环形数组的滑动窗口（按规则拆分成多个时间桶 Bucket，如 2 秒拆成多个子槽位）。
- 随着时间推移自动淘汰过期桶、累加有效桶内的全集群上报计数；相比固定窗口，消除了跨秒边界的漏判盲区。

### 4. 通信与载体：Netty 双向长连接 + Caffeine 本地缓存
- **Netty 长连接**：既承载 Client → Worker 的高吞吐异步批量上报，又承载 Worker → 全集群 Client 的**毫秒级主动推送**（以及 Dashboard 人工添加/删除热 Key 时的即时下发与 `invalidate` 清除）。
- **Caffeine 接管**：Client 收到热 Key 推送后写入本地 Caffeine（按规则自动配置 TTL 和容量上限防 OOM）；`smartSet(key, val)` 会**先校验该 Key 是否已是热 Key，只有真正的热 Key 才写入本地 Caffeine**，绝不让冷门长尾数据污染 JVM 堆内存！

---

## 四、Java 业务标准接入范式与 3 大生产避坑

### 1. 业务侧标准代码写法（`JdHotKeyStore`）

```java
public ItemDTO getItemDetail(Long skuId) {
    String key = "sku_" + skuId;

    // 1. 一行代码完成：若是热 Key 则直接从本地 Caffeine 取值；若非热 Key 则后台异步上报频次
    Object cached = JdHotKeyStore.getValue(key);
    if (cached != null) {
        return (ItemDTO) cached;
    }

    // 2. 非热 Key 或刚晋升热 Key 尚未填充值：走正常远端缓存 / DB 查询
    ItemDTO item = loadFromRedisOrDb(skuId);

    // 3. 只有当 key 已被判定为热 Key 时，smartSet 才会真正写入本地 Caffeine（防冷数据污染堆内存）
    if (item != null) {
        JdHotKeyStore.smartSet(key, item);
    }
    return item;
}
```

### 2. 生产落地必须注意的 3 个工程细节
1. **只上报 Key，绝不上报 Value**：上报给 Worker 的只有极短的 Key 字符串和计数值，商品大 JSON 永远由业务自己在本地查一次 Redis 后通过 `smartSet` 填入 Caffeine，极大节省 Worker 带宽与内存。
2. **故障完全无损降级**：万一 Worker 集群或 etcd 全部宕机，`JdHotKeyStore.getValue(key)` 只是返回 `null`，业务代码自动无缝退化回正常查 Redis/DB，**绝不会因为热 Key 框架故障导致业务不可用**。
3. **严守一致性边界**：`JdHotKeyStore` 依然属于 JVM 本地缓存，**只适用于读多写少、容忍秒级不一致的场景**（商品详情、配置、黑名单拦截）；秒杀扣库存、余额等强一致写热点严禁直接本地缓存取值（但可以用 `isHotKey` 识别热 Key 后触发精准限流或降级！）。

---

## 五、三大典型业务场景 & 与美团 Cellar 方案对比

### 1. 三大实战落地场景
- **热点商品/配置本地缓存**：自动扛住大促 50%~90% 突发读流量，彻底保护 Redis 单分片。
- **防刷子/爬虫精准拦截**：把用户 `userId` 或 `IP` 作为 Key 上报（规则：如 5 秒超 50 次即热 Key），一旦 `JdHotKeyStore.isHotKey("ip_" + ip)` 为 `true`，直接在应用层拒绝或弹出验证码。
- **热点接口/大促降级开关**：通过 Dashboard 手动把某个接口标识推成热 Key，秒级通知全集群 1,000 台实例开启本地降级逻辑。

### 2. 与美团 Cellar 热点方案的架构对比（面试高分视角）

| 维度 | 京东 `JD-HotKey`（旁路计算模式） | 美团 `Cellar`（存储内核联动模式） |
|---|---|---|
| **与存储耦合度** | **零耦合**（不改 Redis、MySQL，独立旁路部署） | 深度集成在自研 KV 存储内核与 Config Server 中 |
| **发现链路** | Client 本地预聚合 → 一致性 Hash 到 Worker 滑动窗口 → Netty 广播 | 存储节点实时统计 → 响应包顺带回传「热点标记」 |
| **治理能力** | 主打 **客户端本地 Caffeine 缓存 / 业务自定义拦截** | **服务端热点区域动态复制 + 客户端本地缓存** 双联动 |
| **适用团队** | **绝大多数中大厂 Java 团队（开源开箱即用、落地成本极低）** | 具备自研分布式 KV 内核能力的超一线大厂 |
