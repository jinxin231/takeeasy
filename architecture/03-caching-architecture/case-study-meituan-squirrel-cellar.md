# 案例研读：美团万亿级 KV 存储架构与实践（Squirrel & Cellar）

> 原文链接：[美团技术团队 · 美团万亿级 KV 存储架构与实践（2020-07-01）](https://tech.meituan.com/2020/07/01/KV-Squirrel-Cellar.html)  
> 定位：结合《缓存架构篇（第 68～79 讲）》的工业界顶级大厂落地印证，已使用 Mermaid 完整重绘核心架构图

---

## 一、演进全景：为什么美团要同时自研 Squirrel 和 Cellar？

支撑美团日均**数万亿次请求**、峰值**每秒亿级 QPS**、可用性 **99.995%**，单一引擎无法同时满足“极致低延迟内存缓存”与“大容量强一致持久化”。美团的 KV 演进经历了四个时代：

```mermaid
flowchart LR
    A["阶段一：Memcached<br/>一致性 Hash，无持久化<br/>节点宕机直接丢数据"] --> B["阶段二：Redis + Sentinel<br/>数据结构丰富<br/>缺乏水平自动分片"]
    B --> C["阶段三：引入阿里 Tair<br/>持久化 KV 起步<br/>开源社区停更难以演进"]
    C --> D1["阶段四 A：Squirrel（松鼠）<br/>基于 Redis Cluster 深度魔改<br/>纯内存 · 高吞吐 · 亚毫秒"]
    C --> D2["阶段四 B：Cellar<br/>完全自研持久化 KV<br/>Multi-Raft · 大容量 · 强一致"]
```

### 双引擎核心定位对比

| 对比维度 | **Squirrel（松鼠）** | **Cellar** |
|---|---|---|
| **核心定位** | **纯内存分布式缓存**（高吞吐、亚毫秒延迟） | **持久化大容量分布式 KV**（强一致、高可靠、低成本） |
| **技术渊源** | 基于 **Redis Cluster** 深度自研与魔改 | 早期引入阿里 **Tair**，后演进为完全自研 |
| **元数据架构** | 去中心化 Gossip（Merkle Tree 瘦身）+ 管控平台 | **中心化 Config Server**（早期 ZK → 后期自研 Raft 元数据组） |
| **一致性模型** | 最终一致（主从异步复制） | **Multi-Raft 强一致** + 跨机房双向同步冲突自动解决 |
| **典型场景** | 数据量适中、对读写延迟极度敏感的热点缓存 | 数据量大、需落盘持久化、支付/金融或成本敏感场景 |

---

## 二、内存 KV「Squirrel」的四大硬核架构实践

Squirrel 的每一项核心改造，都精准击中了我们在第 73～79 讲学到的超大规模 Redis Cluster 痛点。

### 1. 水平扩展：Merkle Tree 瘦身 Gossip + 心跳/工作线程解耦

- **痛点（呼应第 73 讲）**：原生 Redis Cluster 扩到数百节点时，全量 Gossip PING/PONG 交换集群拓扑与槽位映射会吃掉 10%+ 网络带宽，且在主线程中处理心跳会直接抢占业务 CPU 引发超时。
- **美团解法**：
  1. **引入 Merkle Tree（默克尔树）**：对节点元数据生成层级 Hash 摘要，心跳先比对根 Hash，一致则直接跳过，有差异才按子树增量拉取——**Gossip 通信量直降 90% 以上**。
  2. **心跳线程与工作线程隔离**：独立心跳线程负责维护与更新集群拓扑元数据，工作线程对路由元数据实现**无锁读**，彻底消除 Gossip 对在线业务请求的干扰。

```mermaid
flowchart TB
    subgraph NodeA["Squirrel 节点 A"]
        WA["业务工作线程<br/>（无锁读取本地拓扑）"]
        MA["元数据快照<br/>（Merkle Tree 摘要）"]
        HA["独立心跳线程<br/>（Gossip 同步）"]
        WA -. 无锁读 .-> MA
        HA -- 异步更新 --> MA
    end

    subgraph NodeB["Squirrel 节点 B"]
        HB["独立心跳线程"]
        MB["元数据快照<br/>（Merkle Tree 摘要）"]
        HB -- 异步更新 --> MB
    end

    HA -- "1. 仅交换 Root Hash" --> HB
    HB -- "2. 一致则跳过 / 不一致仅拉取差异子树<br/>（带宽下降 90%+）" --> HA
```

### 2. 垂直扩展：Forkless RDB（无 Fork 快照）彻底消除毛刺

- **痛点（呼应第 75/76 讲）**：原生 Redis 做 RDB 持久化或主从全量同步依赖操作系统 `fork()` 创建子进程。当单实例内存达数十 GB 时，`fork()` 拷贝页表（Page Table）会让主线程卡死**数百毫秒甚至数秒**，且写入触发 Copy-on-Write 导致内存瞬间翻倍。
- **美团解法（Forkless RDB）**：完全抛弃 `fork()`，生成快照期间短暂暂停哈希表 `rehash`，在工作线程将期间的新数据变更实时同步到持久化队列（内存/磁盘 backlog），同时安全无锁地遍历哈希表生成快照文件，彻底消除大内存下的延迟毛刺。

```mermaid
flowchart LR
    subgraph Old["原生 Redis RDB（存在严重毛刺）"]
        O1["主线程调用 fork()"] --> O2["拷贝大内存页表<br/>主线程卡顿百毫秒~秒级"] --> O3["COW 内存膨胀<br/>子进程写 RDB"]
    end

    subgraph New["Squirrel Forkless RDB（零 Fork 抖动）"]
        N1["短暂暂停 Hash 表 rehash"] --> N2["直接安全遍历主表生成 RDB"]
        N3["快照期间的在线写请求"] --> N4["实时写入异步持久化队列<br/>（Backlog 保证一致性）"]
        N2 --> N5["合并输出完整 RDB 快照"]
        N4 --> N5
    end
```

### 3. 性能与热点治理：多线程快慢隔离 + 智能热点迁移

- **多线程与快慢队列隔离（呼应第 77 讲）**：引入高性能多线程模型，并按请求耗时特征做**快慢队列与读写队列隔离**，压榨多核 CPU 吞吐的同时防止个别慢命令拉高全集群 TP999。
- **热点 Slot / Key 智能迁移隔离（呼应第 75/78 讲）**：监控服务实时采集并识别热点 Key 与热点 Slot；一旦某分片过载，**智能迁移服务**自动将该热点 Slot 或热点 Key 动态迁移/复制到独立隔离节点（热点主/热点从），把热点爆炸半径隔离出共享集群。

### 4. 高可用与容灾：两机房仲裁投票 + 跨地域双向同步

- **两机房容灾难题**：传统的过半选主（Quorum）要求至少 3 个机房，只有两个机房时一旦专线中断极易发生脑裂或无法选主。
- **美团解法**：引入**不存储实际业务数据的轻量级仲裁节点（投票节点）**部署在第三方机房/独立区，以极低硬件成本凑齐过半投票完成可靠 Failover；面向异地多活/单元化场景，自研集群间复制链路实现**跨地域双向同步与冲突自动解决**。

```mermaid
flowchart TB
    subgraph IDC1["机房 A（主数据中心）"]
        M1["Master 分片 1"]
        S2["Slave 分片 2"]
    end

    subgraph IDC2["机房 B（同城容灾机房）"]
        S1["Slave 分片 1"]
        M2["Master 分片 2"]
    end

    subgraph Arbiter["第三区域（低成本轻量级）"]
        V["仲裁投票节点<br/>（不存数据，仅参与 Failover 投票）"]
    end

    M1 -- 异步主从复制 --> S1
    M2 -- 异步主从复制 --> S2
    V -. 心跳监控与过半裁决 .- IDC1
    V -. 心跳监控与过半裁决 .- IDC2
```

---

## 三、持久化 KV「Cellar」的四大核心架构实践

### 1. 中心化控制面（Config Server）+ Multi-Raft 强一致存储

Cellar 采用经典的**控制面与数据面分离**架构：
- **Config Server（控制面）**：管理所有存储节点心跳、全局路由表（Bucket/Slot → 副本组映射）、Leader 均衡调度与热点区域管控（早期依赖 ZK，后期演进为自研 Raft 元数据组，彻底去 ZK 依赖）。
- **Multi-Raft 存储节点（数据面）**：海量数据按分片拆成众多独立 **Raft 复制组**，每组独立选举 Leader 与日志复制，在保证金融/支付级强一致的同时实现水平扩展。

```mermaid
flowchart TB
    subgraph Control["控制面：Config Server 集群（Raft 强一致）"]
        CS["元数据管理 · 全局路由表<br/>Leader 均衡调度 · 热点区域管控"]
    end

    subgraph Client["业务客户端 SDK"]
        APP["拉取并缓存路由表直连存储节点<br/>内置本地热点缓存"]
    end

    subgraph Storage["数据面：Multi-Raft 存储节点集群"]
        subgraph N1["存储节点 1"]
            R1L["Bucket 1 (Leader)"]
            R2F["Bucket 2 (Follower)"]
        end
        subgraph N2["存储节点 2"]
            R1F["Bucket 1 (Follower)"]
            R2L["Bucket 2 (Leader)"]
        end
        subgraph N3["存储节点 3"]
            R1F2["Bucket 1 (Follower)"]
            R2F2["Bucket 2 (Follower)"]
        end
    end

    CS -- 下发路由表与热点配置 --> APP
    Storage -- 上报心跳与热点统计 --> CS
    APP -- 读写直连对应 Leader --> R1L
    APP -- 读写直连对应 Leader --> R2L
    R1L <--> R1F
    R1L <--> R1F2
```

### 2. 垂直扩展极致压榨：RTC 线程模型 + 无锁内存引擎 + Bulkload

- **RTC 线程模型改造**：针对 NVMe SSD 与多核 CPU，将传统多阶段排队线程模型改造为 **RTC（Run-To-Completion）模式**，大幅减少线程间锁竞争与上下文切换开销，同时实现底层内存引擎**无锁化**。
- **Bulkload 海量离线旁路导入**：业务需要一次性灌入百亿级冷数据或全量迁移时，若走常规在线 RPC 写入会直接打爆集群；Bulkload 允许在离线侧直接生成底层存储引擎物理文件（如 SSTable），再高效低开销地直接加载挂载到目标存储节点，对在线请求零冲击。

### 3. Cellar 极具启发性的“热点区域（Hot Area）”动态治理机制

Cellar 的热点方案把“服务端发现 + 动态副本 + 客户端 L1 缓存”融合成了一套极其优雅的闭环：

```mermaid
sequenceDiagram
    participant App as 客户端 SDK
    participant Leader as 原分片 Leader
    participant Raft as 常规 Raft 副本
    participant HotArea as 热点区域节点（可扩至全集群）

    Note over Leader: 实时统计判定某 Key 晋升为热点
    App->>Leader: 写请求 SET hotKey = v2
    Leader->>Raft: 1. 常规 Multi-Raft 强一致同步
    Leader-->>HotArea: 2. 额外异步复制到热点区域节点

    App->>Leader: 读请求 GET hotKey
    Leader-->>App: 返回 v2 + 显式附带「热点标记」
    Note over App: 3. 收到热点标记，自动写入本地 L1 缓存<br/>或后续读流量切向就近热点区域节点
    App->>HotArea: 后续读请求直接就近读热点区域（全局均摊）
    HotArea-->>App: 返回 v2（原主副本零压力）
```

- **亮点 1（动态均摊）**：极端热点下，Config Server 可将热点区域扩展至集群所有节点，让全集群一起扛单个 Key 的读洪峰。
- **亮点 2（响应顺带通知）**：存储节点在正常响应里**显式告知客户端“这是热点 Key”**，零额外轮询开销即触发客户端自动切本地 L1 或就近热点节点读。
- **亮点 3（缓解一致性痛点）**：热点区域由底层写入链路实时异步复制维护，比纯业务侧手写本地缓存一致性可控得多。

---

## 四、与《缓存架构篇（第 68～79 讲）》的知识点映射 & 面试引用

这篇文章是面试字节、美团、阿里高并发岗位时的**顶级工业界佐证素材**——当你讲完通用原理后，顺手引用美团 Squirrel / Cellar 的真实落地，能瞬间证明你有极宽的一线视野：

1. **聊 Redis Cluster Gossip 带宽瓶颈（第 73 讲）时**：
   > “除了拆小集群和引入 Proxy + etcd 控制面，业界像**美团 Squirrel** 还走过源码级优化路线——在 Gossip 里引入 **Merkle Tree** 比对摘要，把节点间元数据同步带宽砍掉了 90% 以上，并拆出独立心跳线程实现工作线程无锁读拓扑。”
2. **聊 Redis 延迟毛刺与大内存 `fork()`（第 75/76 讲）时**：
   > “生产上单实例内存一般控在 8~16GB 防 `bgsave` fork 拷贝页表卡顿；而像**美团 Squirrel** 为了支撑几十 GB 大内存垂直扩展，自研了 **Forkless RDB**（暂停 rehash + 变更写入持久化队列），彻底干掉了 `fork()`。”
3. **聊客户端连接/队列隔离与慢查询（第 77 讲）时**：
   > “除了客户端拆池与 Proxy 禁高危命令，**美团 Squirrel** 在服务端也做了多线程和**快慢队列隔离**，避免慢请求拖垮正常读写的 TP999。”
4. **聊热点 Key 治理与客户端本地缓存联动（第 78/79 讲）时**：
   > “除了京东 `JD-HotKey` 这种客户端上报+Worker 聚合模式，**美团 Cellar** 的设计也很巧妙：中心化维护**热点区域节点**做动态异步复制，同时存储节点在读响应包里**直接回传热点标记**，触发客户端自动切本地 L1 或就近热点节点读。”
5. **聊持久化海量离线灌数（呼应第 70 讲预热）时**：
   > “像**美团 Cellar** 面对百亿级离线数据导入，不走在线 RPC 写路径，而是用 **Bulkload** 离线生成底层 SSTable 文件直接旁路加载，彻底避免把在线集群打挂。”
