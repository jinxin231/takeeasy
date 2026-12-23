# 186 接口设计：从通用到专用

> 章节：六、服务架构篇 > 6.1 微服务设计

## 一、核心总结

这篇文章的核心论点是：**从通用接口到专用接口，本质上是接口设计的视角从“我能提供什么（以服务为中心）”转向“你真正需要什么（以调用为中心）”；百万 QPS 下主要矛盾是开发效率（复用优先），千万 QPS 下彻底转向资源效率（精准优先）。**

### 1. 通用接口的四笔高并发账

早期团队小、流量低，一个“什么都返回”的 `getItemDetail`（30+ 字段、调 8~9 个下游）能把重复开发成本压到最低；但流量跨入千万 QPS 后，会立刻连算四笔账：
1. **过度获取（Over-fetching）**：App 首屏只要价格库存，却被迫传输与解析评价、问答、推荐全量字段，乘以千万 QPS 成为带宽与算力黑洞。
2. **无谓的下游放大**：调用方只要价格，接口却无差别并发问完评价、推荐等 8~9 个下游，把本可错峰的边缘服务强行绑上大促主流量曲线。
3. **缓存效率崩塌**：各端参数组合五花八门，全量缓存太大且易失效、按字段缓存组合爆炸，最终缓存形同虚设。
4. **耦合与变更僵化**：所有端绑在同一个接口上，改一处提心吊胆，最后变成谁也不敢碰的化石。

### 2. 专用接口的三层含义

1. **按端裁剪**：App 首屏、PC 详情、商家后台各用定制接口，不多给也不少给一个字段。
2. **按场景聚合**：把首屏高频固定字段（价格、库存、主图）聚合成单接口做激进强缓存；把评价、推荐等低频个性化数据拆成独立接口按需异步加载。
3. **按读写分离**：读追低延迟高缓存，写追强一致高可靠，彻底拆开各自优化。

### 3. 工程落地：BFF vs GraphQL

- **BFF（Backend For Frontend，核心高并发首选）**：在前端与领域业务服务之间加一层薄适配层（App BFF / PC BFF / 小程序 BFF）。**精髓是让后端业务服务保持通用、稳定、纯粹，把易变和专用的裁剪/聚合/缓存关进贴近前端的薄层笼子里**（单端简单系统别硬套，防过度设计）。
- **GraphQL**：将“要哪些字段”的决定权交给调用方，适合多端碎片化边缘或开放 API 平台；但在千万 QPS 核心链路下有两大硬伤——① 破坏基于 URL 的 HTTP/CDN 缓存；② 调用方自由组合深层嵌套查询会导致后端负载不可控（把复杂度从“接口定义”转移到了“查询治理”）。

### 4. 存量通用接口平滑演进三步法

```text
1. 看清现状（靠真实调用数据摸排调用方与字段使用率，不拍脑袋）
   ↓
2. 最痛处切入（挑流量最大、最核心的首屏场景先建专用接口 / BFF）
   ↓
3. 新老并存、逐步迁移（调用方逐个切换验证，老接口流量自然归零后再下线）
```

---

## 二、资深 Java 架构师视角拓展

### 1. 内部 Dubbo 领域服务的“半专用折中术”：`QueryOption` / `FieldMask` 按需加载

对于后端领域服务（如 `ItemDomainService`），如果每个上游微服务来要不同字段组合都新写一个方法，会导致接口爆炸。Java / Dubbo / gRPC 生产中非常优雅的折中做法是 **按需开关（`Set<ItemFieldOption>` 或 Protobuf `FieldMask`）**：
```java
// 1. 契约入参：上游显式勾选需要的维度（gRPC/Protobuf 中对应标准组件 google.protobuf.FieldMask）
ItemDTO appItem = itemDomainService.queryItem(
        ItemQueryReq.of(10086L, ItemQueryOption.BASE, ItemQueryOption.PRICE, ItemQueryOption.STOCK));
```

```java
// 2. Dubbo 领域服务端实现：仅对勾选维度并行查询，未勾选的下游零调用
@DubboService(version = "1.0.0")
public class ItemDomainServiceImpl implements ItemDomainService {

    @Resource(name = "itemQueryExecutor")
    private ExecutorService queryExecutor;

    @Override
    public ItemDTO queryItem(ItemQueryReq req) {
        Set<ItemQueryOption> options = validateAndResolveOptions(req);
        Long skuId = req.getSkuId();

        CompletableFuture<ItemBase> baseF = queryIfSelected(options, BASE, () -> itemBaseRepo.get(skuId));
        CompletableFuture<PriceInfo> priceF = queryIfSelected(options, PRICE, () -> priceClient.getPrice(skuId));
        CompletableFuture<Integer> stockF = queryIfSelected(options, STOCK, () -> stockClient.getStock(skuId));
        CompletableFuture<RatingInfo> ratingF = queryIfSelected(options, RATING, () -> ratingClient.getRating(skuId));

        return assembleItemDto(skuId, baseF, priceF, stockF, ratingF);
    }

    private Set<ItemQueryOption> validateAndResolveOptions(ItemQueryReq req) {
        if (req == null || req.getSkuId() == null) {
            throw new IllegalArgumentException("skuId must not be null");
        }
        // 白名单兜底：空 options 仅返回最轻量的 BASE，严禁默认查全量
        return (req.getOptions() == null || req.getOptions().isEmpty())
                ? EnumSet.of(ItemQueryOption.BASE) : req.getOptions();
    }

    private <T> CompletableFuture<T> queryIfSelected(
            Set<ItemQueryOption> options, ItemQueryOption target, Supplier<T> loader) {
        if (!options.contains(target)) {
            return CompletableFuture.completedFuture(null);
        }
        return CompletableFuture.supplyAsync(loader, queryExecutor)
                .completeOnTimeout(null, 80, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> null);
    }
}
```
- **3 个生产落地避坑细节**：
  1. **空 `options` 严禁默认查全量**：防调用方偷懒不传导致接口退回全量通用大接口；
  2. **绝不把 `options` 组合拼进缓存 Key**：防组合爆炸（5 维度即 32 种组合），缓存必须**按单一维度独立存储**（`item:base:10086`、`item:price:10086`），服务端按勾选维度分别取值（同节点可合并 `MGET`/`HMGET`）再拼装；
  3. **跨服务兼容性**：为防日后新增枚举值导致老消费端反序列化报错，高并发核心接口可用 **`Set<String>`** 或位图 **`int optionMask`** 替代裸 `Enum`。

### 2. BFF（Backend For Frontend）的设计目的、解决的问题与防“变胖”红线

- **核心设计目的**：将**“稳定、纯粹的核心领域能力”**与**“易变、碎片化的多端展示需求”**彻底解耦——让后端领域服务保持通用和稳定，把面向特定端/场景的裁剪、聚合与频繁变动隔离在贴近前端的薄层里。
- **解决的 5 大核心问题**：
  1. **解决多端差异与过度获取（按端裁剪）**：App、小程序、PC、商家后台各建专属 BFF，只返回本端真正需要的字段，彻底消灭通用大接口的带宽、反序列化与 GC 浪费；
  2. **解决移动端弱网多跳延迟（公网收敛 → 内网并行）**：移动端原本要串行/并发发 5~8 次昂贵的公网 HTTP（每次 50~200ms），经 BFF 收敛为 **1 次公网请求**，由 BFF 在高速内网（0.5ms）用 `CompletableFuture` 并行编排下游后一次吐出；
  3. **解决后端领域服务被 UI 需求反复折腾（隔离易变性）**：前端改字段名、调排序、拼文案等高频 UI 改动全部在 BFF 消化，底层商品/订单/库存领域接口得以长期稳定；
  4. **解决多端故障牵连与缓存失效率（端级隔离 + 场景缓存）**：按端独立部署（App BFF 异常不波及 PC/商家后台），并能针对固定首屏做激进场景缓存及弱依赖超时降级；
  5. **解决多端团队协作排队（组织自治）**：各端独立掌控 BFF 迭代节奏，减少跨团队改接口排期沟通成本。
- **警惕 BFF“变胖反模式”的三条红线**（防 BFF 半年后演变成新巨石）：
  1. **严禁 BFF 直连业务数据库**：BFF 只能调下游领域服务或读场景级聚合缓存，绝不自己写 SQL；
  2. **严禁在 BFF 写核心领域规则**（如算价公式、库存扣减校验）：领域规则必须沉在业务层，BFF 只负责**协议转换、并行编排、字段裁剪、弱依赖降级与场景缓存**；
  3. **单端简单系统别硬套 BFF**：只有一个端且聚合简单时强上 BFF 属于过度设计。

### 3. 通用大 JSON 接口的隐形杀手：JVM Young GC 风暴

除了文章提到的带宽和下游放大，在 Java 应用里过度获取还有一笔极易被忽视的账：**序列化临时对象分配与 GC 抖动**。
- 一个返回 **30 KB** 大 JSON 的通用接口，在单机 **3,000 QPS** 下，仅响应 JSON 字符串 + 中间对象每秒就制造 **90 MB/s ~ 200 MB/s 的垃圾对象**，引发频繁 Young GC 甚至对象过早晋升老年代；
- 按端裁剪成 **2 KB** 专用响应后，对象分配率直接下降 **90%+**，单机可承载 QPS 往往能直接翻倍。

### 4. 代码层防线：严格隔离 `DO` / `DTO` / `VO`

严禁在 Controller 或 Dubbo 接口里直接把数据库表实体 `DO` 当返回值吐出去——不仅会导致所有字段默认过度获取，还极易把密码哈希、成本价、内部备注等敏感字段意外泄露给前端。规范上必须分层转换：`DO`（库表）→ `DTO`（领域契约）→ `VO`（BFF 端专属裁剪视图）。

---

## 三、深度提问与自检清单

1. **引入 BFF 层之后，调用链不是平白多了一跳吗？这和第 184 讲“缩短调用链、消灭纯转发薄层”是不是矛盾了？**
   - *破题思路*：**不矛盾！** 第 184 讲要消灭的是“不做聚合、不做裁剪、不做缓存的**纯转发层**”；而 BFF 承担了**并行编排多个下游（把移动端 5 次串行公网 RTT 收敛成 1 次公网 RTT）、字段裁剪省公网流量、首屏强缓存和弱依赖降级**，收益远大于内网 0.5ms 的一跳开销。但如果一个 BFF 接口只是原样透传 1 个下游，那就退化成了纯转发层，应该直接由网关直连。
2. **第一步“摸排通用接口中 30 个字段到底哪些在被用”，在生产环境里怎么拿到真实数据，而不是挨个群里问前端？**
   - *破题思路*：光问前端一定问不全（老版本 App 还在用）。实操做法：① 对内部微服务调用方，借助静态代码搜索 + Dubbo 契约/消费端调用方标识（`application`）逐个审计；② 对前端/外部端，在网关或服务端按 `AppVersion + 端标识` 做流量采样比对，或在新版专用接口上线后监控老接口按调用方维度的 QPS 衰减直至归零。
3. **既然 GraphQL 在千万 QPS 核心链路有缓存和深查询风险，业界有没有办法在核心场景安全用 GraphQL？**
   - *破题思路*：有，核心就是**“把动态变静态”——持久化查询（Persisted Queries）**：上线前把前端所有合法 GraphQL 查询语句提前注册并映射成一个固定的 Hash ID，线上请求改走 `GET /graphql?queryId=abc123&skuId=10086`（恢复了 URL 级 CDN/HTTP 缓存，且彻底杜绝任意深层恶意查询），同时配查询复杂度打分器（Query Complexity Limit）兜底。
4. **如何避免专用接口拆得过细，导致项目里出现几百个长得差不多、难以维护的“接口爆炸”？**
   - *破题思路*：**核心高频链路走专用（如占 80% 流量的首页、商详、搜索、下单），中低频长尾及内部管理后台继续保留通用接口**——正如文末所说，成熟系统永远是“核心专用 + 边缘通用”的混搭动态平衡。

---

## 四、面试中如何高分呈现（通用大厂 / 字节跳动高并发视角）

面试官问“怎么优化大接口/通用接口性能？”或“怎么理解 BFF 和 GraphQL 的取舍？”，按以下 **3 步立体作答**：

### 1. 先点破本质：百万到千万 QPS 是“开发效率”向“资源效率”的转身
> **话术示范**：  
> “通用接口早期很香，一份代码省研发成本。但到高并发量级会暴露四笔账：**过度获取吃带宽且引发 Java 序列化 Young GC 风暴、无谓惊动 8~9 个下游放大扇出、请求不同质导致缓存形同虚设、多端耦合不敢改**。本质上接口设计视角必须从‘我能提供什么’转向‘你真正需要什么’。”

### 2. 讲清“核心专用 + 领域按需 + BFF 隔离易变性”的工程组合
> **话术示范**：  
> “落地时我们不会把所有接口一刀切拆碎，而是**核心高频链路走专用、边缘后台保通用**：  
> - **前端差异大、聚合重的高频页（如商详首屏）**上 **BFF 层**，把按端裁剪、并行编排、首屏强缓存和弱依赖降级收口在 BFF 薄层（严守 BFF 不直连 DB、不写领域规则），让后端领域服务保持稳定；  
> - **内部 Dubbo 领域服务**通过 `QueryOption` / `FieldMask` 按需加载，只查勾选的下游与字段，避免接口爆炸；  
> - **GraphQL** 则只用于低并发多变开放平台，核心高并发链路因为破坏 HTTP URL 缓存且深查询难控（除非上 Persisted Queries）一般慎用。”

### 3. 用“数据摸排 → 最痛点切入 → 新老并存归零下线”收尾（体现老兵稳健感）
> **话术示范**：  
> “存量通用接口改造最忌一刀切。我们先按调用方摸清真实流量与字段占用，挑 QPS 最高的首屏切出第一个专用接口拿收益，然后**新老接口并存、逐端灰度迁移**，等监控确认老接口对应调用方流量彻底归零后再从容下线。”
