# 高并发架构实战课 · 学习笔记

> 李智慧 · 极客时间 · [课程开篇](https://time.geekbang.org/column/article/486682)

已整理 **13 / 26 讲**，包括开篇词和第 01～12 讲。按课程顺序，接下来是期中测试，下一篇编号正文是第 13 讲《微博系统设计》。

课程包含 17 篇设计案例和 5 篇方法与回顾，另有 4 篇非编号内容。阅读案例时，先独立估算规模，画出关键请求路径，再带着自己的方案评审作者的选择。笔记沿用「内容总结 → 设计问答 → 实践要点 → 深入追问」，区分课程假设、个人推演和实测数据。

## 课程目录

### 开篇词

- [开篇词｜“附身”大厂架构师，身临其境设计高并发系统](00-preface/00-designing-high-concurrency-systems.md)

### 前置篇

- [01｜软件建模与文档：架构师怎样绘制系统架构蓝图？](01-foundations/01-software-modeling/01-software-modeling.md)
- [02｜高并发架构设计方法：面对高并发，怎么对症下药？](01-foundations/02-scaling-and-capacity/02-scaling-and-capacity.md)

### 高并发系统的海量数据处理架构

- [03｜短 URL 生成器设计：百亿短 URL 怎样做到无冲突？](02-data-at-scale/03-short-url-generator/03-short-url-generator.md)
- [04｜网页爬虫设计：如何下载千亿级网页？](02-data-at-scale/04-web-crawler/04-web-crawler.md)
- [05｜网盘系统设计：万亿 GB 网盘如何实现秒传与限速？](02-data-at-scale/05-cloud-drive/05-cloud-drive.md)
- [06｜短视频系统设计：如何支持三千万用户同时在线看视频？](02-data-at-scale/06-short-video/06-short-video.md)
- [07｜海量数据处理技术回顾：为什么分布式会遇到 CAP 难题？](02-data-at-scale/07-distributed-storage-cap/07-distributed-storage-cap.md)

### 高并发系统的高性能架构

- [08｜秒杀系统设计：你的系统可以应对万人抢购盛况吗？](03-performance/08-flash-sale/08-flash-sale.md)
- [09｜交友系统设计：哪种地理空间邻近算法更快？](03-performance/09-geohash-nearby-users/09-geohash-nearby-users.md)
- [10｜搜索引擎设计：信息搜索怎么避免大海捞针？](03-performance/10-search-engine/10-search-engine.md)
- [11｜反应式编程框架设计：如何使方法调用无阻塞等待？](03-performance/11-reactive-programming/11-reactive-programming.md)
- [12｜高性能架构的三板斧：分析系统性能问题从哪里入手？](03-performance/12-performance-diagnosis/12-performance-diagnosis.md)

### 期中测试

- 期中测试｜动手写一篇你自己的设计文档吧！

### 高并发系统的高可用架构

- 13｜微博系统设计：怎么应对热点事件的突发访问压力？
- 14｜百科应用系统设计：机房被火烧了系统还能访问吗？
- 15｜限流器设计：如何避免超预期的高并发压力压垮系统？
- 16｜高可用架构的十种武器：怎么度量系统的可用性？

### 安全系统架构

- 17｜Web 应用防火墙：怎样拦截恶意用户的非法请求？
- 18｜加解密服务平台：如何让敏感数据存储与传输更安全？
- 19｜许可型区块链重构：无中心的区块链怎么做到可信任？

### 网约车架构

- 20｜网约车系统设计：怎样设计一个日赚 5 亿的网约车系统？
- 21｜网约车系统重构：如何用 DDD 重构网约车系统设计？
- 22｜大数据平台设计：如何用数据为用户创造价值？

### 结束语

- 期中测试获奖用户名单及参考答案：通达系统架构设计
- 结束语｜一个架构师的一天
