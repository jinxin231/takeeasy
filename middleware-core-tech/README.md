# 中间件核心技术与实战 · 学习笔记

> 课程：极客时间《中间件核心技术与实战》丁威
> 状态：进行中（全局认知篇 01～02、基础篇 03～08、消息中间件 13～19、定时调度 20～22 已整理）

## 目录结构

| 篇章 | 讲次 | 目录 | 内容 |
|---|---|---|---|
| 开篇词 | 00 | [00-preface](00-preface/) | 中间件的学习价值与方法论 |
| 全局认知篇 | 01~02 | [01-overview](01-overview/) | 中间件生态、分类与选型 |
| 基础篇 | 03~08 | [02-fundamentals](02-fundamentals/) | 数据结构、并发编程、NIO、Netty 与通用设计理念 |
| 实战篇·Dubbo | 09~12 | [03-dubbo](03-dubbo/) | 微服务选型、Dubbo 原理、网关与蓝绿发布 |
| 实战篇·消息中间件 | 13~19 | [04-messaging](04-messaging/) | MQ 选型、性能、蓝绿、顺序消费、集群运维与故障排查 |
| 实战篇·定时调度 | 20~22 | [05-scheduling](05-scheduling/) | 调度框架选型、ZooKeeper 准实时架构与生产实践 |
| 综合案例篇 | 23 | [06-case-study](06-case-study/) | 生产环境全链路压测 |
| 补充篇 | 加餐 | [07-supplements](07-supplements/) | 期中测试、用户故事、学习方法与结束语 |

## 课程目录

### 开篇词

- [00｜为什么中间件对分布式架构体系来说这么重要？](00-preface/)

### 全局认知篇

- [01｜中间件生态（上）：有哪些类型的中间件？](01-overview/01-middleware-ecosystem-types/01-middleware-ecosystem-types.md)
- [02｜中间件生态（下）：同类型的中间件如何进行选型？](01-overview/02-middleware-selection/02-middleware-selection.md)

### 基础篇

- [03｜数组与链表：存储设计的基石有哪些？](02-fundamentals/03-arrays-and-linked-lists/)
- [04｜红黑树：图解红黑树的构造过程与应用场景](02-fundamentals/04-red-black-tree/)
- [05｜多线程：多线程编程有哪些常见的设计模式？](02-fundamentals/05-multithreading-patterns/)
- [06｜锁：如何理解锁的同步阻塞队列与条件队列？](02-fundamentals/06-lock-queues/)
- [07｜NIO：手撸一个简易的主从多 Reactor 线程模型](02-fundamentals/07-nio-reactor/)
- [08｜Netty：如何优雅地处理网络读写，制定网络通信协议？](02-fundamentals/08-netty-network-protocol/)
- [加餐｜中间件底层的通用设计理念](02-fundamentals/bonus-middleware-design-principles/)

### 实战篇·Dubbo

- [09｜技术选型：如何选择微服务框架和注册中心？](03-dubbo/09-microservice-and-registry-selection/)
- [10｜设计原理：Dubbo 核心设计原理剖析](03-dubbo/10-dubbo-design-principles/)
- [11｜案例：如何基于 Dubbo 进行网关设计？](03-dubbo/11-dubbo-gateway-design/)
- [12｜案例：如何实现蓝绿发布？](03-dubbo/12-blue-green-deployment/)

### 实战篇·消息中间件

- [13｜技术选型：如何根据应用场景选择合适的消息中间件？](04-messaging/13-message-middleware-selection/)
- [14｜性能之道：RocketMQ 与 Kafka 高性能设计对比](04-messaging/14-rocketmq-vs-kafka-performance/)
- [15｜案例：消息中间件如何实现蓝绿？](04-messaging/15-mq-blue-green-deployment/)
- [16｜案例：如何提升 RocketMQ 顺序消费性能？](04-messaging/16-rocketmq-ordered-consumption-performance/)
- [17｜运维：如何运维日均亿级的消息集群？](04-messaging/17-large-scale-mq-cluster-operations/)
- [18｜案例：如何排查 RocketMQ 消息发送超时故障？](04-messaging/18-rocketmq-send-timeout-troubleshooting/)
- [19｜案例：如何排查 RocketMQ 消息消费积压问题？](04-messaging/19-rocketmq-backlog-troubleshooting/)

### 实战篇·定时调度任务

- [20｜技术选型：分布式定时调度框架的功能和未来](05-scheduling/20-distributed-scheduling-selection/)
- [21｜设计理念：如何基于 ZooKeeper 设计准实时架构？](05-scheduling/21-zookeeper-near-realtime-architecture/)
- [22｜案例：使用分布式调度框架该考虑哪些问题？](05-scheduling/22-distributed-scheduling-practices/)

### 综合案例篇

- [23｜案例：如何在生产环境进行全链路压测？](06-case-study/23-production-full-link-stress-testing/)

### 补充篇

- [期中测试｜来检验一下你的学习成果吧！](07-supplements/midterm-test/)
- [期中测试答案｜这些问题，你都答对了吗？](07-supplements/midterm-answers/)
- [用户故事｜浪费时间也是为了珍惜时间](07-supplements/user-story-learning-time/)
- [用户故事｜学而时习之，不亦乐乎](07-supplements/user-story-review-and-practice/)
- [用户故事｜愿做技术的追梦人](07-supplements/user-story-technology-dream/)
- [大咖助阵｜高楼：我们应该如何学习中间件？](07-supplements/guest-how-to-learn-middleware/)
- [结束语｜坚持不懈，越努力越幸运](07-supplements/closing/)
- [期末测试｜来赴一场满分之约吧！](07-supplements/final-test/)

## 笔记模板

每篇按统一结构整理：**一、内容总结**（机制拆解+表格）→ **二、设计问答 Q&A** → **三、实践要点** → **四、深入追问**（跨笔记串联）。学习中的延伸讨论按需追加为“加餐讨论”。

## 学习路径建议

1. **认知线**：00→02 建立中间件全景与选型框架。
2. **基础线**：03→08 打通数据结构、并发与网络编程，重点理解设计动机而非背概念。
3. **实战线**：Dubbo、MQ、调度三条支线分别按“选型→原理→案例”推进。
4. **综合线**：23 全链路压测串联流量染色、上下文透传与数据隔离。
5. **配套**：与 `advanced-interview-prep`、`mq-deep-dive`、`redis-core-tech` 交叉阅读，互相补充原理、生产实践与面试表达。
