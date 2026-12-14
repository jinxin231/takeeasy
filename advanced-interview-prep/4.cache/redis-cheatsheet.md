# Redis 命令速查 · 基于 atlas-search 实战

## 0. 骨架（一切的地基）

> **每条命令 = 动词 + key名 + 参数。** 动词是 Redis 规定的固定词；key 名、成员、值全是你起的数据。key 就是容器名（= Java 变量名），名字不同就是不同容器。

**返回值只有几种形态，认形态就知道发生了什么：**

| 显示          | 含义                              |
| ------------- | --------------------------------- |
| `OK`          | 写成功，无附加信息                |
| `(integer) N` | 数字：个数 / 数值结果 / 布尔(1/0) |
| `"xxx"`       | 取出的字符串值                    |
| `(nil)`       | 不存在 / 被拒绝                   |
| 列表          | 多个元素                          |

**五种结构 = 五种容器：** String(一个值) · Hash(字段表) · List(有序双端队列) · Set(无序去重集) · ZSet(带分数有序集)

---

## 1. 五种结构 · 核心命令

### String（= 一个变量）
```
SET name alice        → OK
GET name              → "alice"
DEL name              → (integer) 删了几个
EXISTS name           → (integer) 1/0
TYPE name             → string
```

### Hash（= HashMap，两层名字：容器名 + 字段名）
```
HSET user:1 name alice   → (integer) 新增字段数（覆盖已存在字段返回0）
HGET user:1 name         → "alice"
HGETALL user:1           → 字段、值交替列表
HDEL user:1 age          → (integer) 删了几个字段
HLEN user:1              → (integer) 字段数
```

### List（= Deque，L=左头 R=右尾）
```
RPUSH q a b c      → (integer) 加完的总长度
LPUSH q head       → (integer) 新长度
LRANGE q 0 -1      → 全部元素（-1=最后一个）
LPOP q / RPOP q    → 弹出左头 / 右尾
LLEN q             → (integer) 长度
```
`LPUSH+RPOP`=FIFO 队列；`LPUSH+LPOP`=栈。

### Set（= HashSet，无序去重）
```
SADD tags redis java   → (integer) 真正新增个数（重复加返回0）
SISMEMBER tags redis   → (integer) 1/0
SMEMBERS tags          → 成员列表（顺序不保证）
SREM tags java         → (integer) 删了几个
SCARD tags             → (integer) 成员数
```

### ZSet（= 带分数有序集，先分数后成员）
```
ZADD fares 456.97 rt:A        → (integer) 新增个数
ZRANGE fares 0 -1 WITHSCORES  → 按分数升序，成员/分数交替
ZSCORE fares rt:A             → "456.97"
ZRANK fares rt:A              → (integer) 名次（0起，升序）
ZREM fares rt:A               → (integer) 删了几个
ZCARD fares                   → (integer) 成员数
```
同分按 member 字典序；score 是 double（整数精度仅 53 位）。

---

## 2. 过期家族

```
SET k v EX 60          写入+60秒过期（原子，一步）
SET k v PX 60000       毫秒级
SET k v EX 60 NX       不存在才写 + 过期（抢锁/防击穿）
SET k v EX 60 XX       存在才写
EXPIRE k 60            给已存在的key补设过期 → 1成功/0key不存在
TTL k                  读剩余秒数
PERSIST k              摘掉过期，变永久
```

**TTL 三态：** `>0` 有剩余 · `-1` 存在但无过期 · `-2` 不存在

> **两步中间态风险：** `SADD`/`HSET`/`ZADD` 不能内联过期，只能先写再 `EXPIRE`。若进程在两步之间崩溃，key **存在但无 TTL（-1）→ 永久占内存**。能内联就内联（`SET EX`）。

---

## 3. 原子计数（无需 CAS）

```
INCR counter           → (integer) 递增后的值
INCRBY counter 50      → (integer)
HINCRBY fx_access USD-EUR 1   → (integer) Hash字段原子加
```
读-改-写在**一条命令内**、主线程串行 → 无窗口、无竞态。一万线程各 +1 = 恰好一万，不丢。**返回 integer**（`ZINCRBY` 例外，score 是 double 返回字符串）。

---

## 4. CAS 与并发写（整 blob 改价）

```
WATCH key              登记监视（不是锁，别人仍可改）
GET key                读
MULTI                  开始排队命令
SET key newval         排队（未执行）
EXEC                   一条命令原子完成"检查+写入"；key变过→返回nil作废
```

**三种写法对比（CasLab 实测，16线程×200次，2ms窗口）：**

| 写法                    | 丢失更新    | 重试 | 放弃 | 耗时      |
| ----------------------- | ----------- | ---- | ---- | --------- |
| naive（GET→改→SET）     | **600/800** | 0    | 0    | 1.0s      |
| cas（WATCH/MULTI/EXEC） | **0**       | 8990 | 1815 | 7.5s      |
| hash（HINCRBY 单字段）  | **0**       | 0    | 0    | **0.46s** |

> **naive 把竞争变静默损坏；cas 把竞争变显式有界失败；hash 把竞争变不存在。** 缩写入单位（整blob→单字段）比换锁机制重要一个数量级。悲观锁只是把重试换排队，吞吐下限仍是「次数×单次读改写耗时」。

---

## 5. atlas-search · 代码 → 命令对照

| 代码调用                         | 命令                    | 关键点           |
| -------------------------------- | ----------------------- | ---------------- |
| `getString(key)`                 | `GET`                   | 空则 nil         |
| `setString(k,v,expire,unit)`     | `SET k v EX n`          | 写入+过期原子    |
| `setIfAbsent(k,v,expire,unit)`   | `SET k v NX EX n`       | 防击穿/抢锁      |
| `deleteString(key)`              | `DEL`                   | 返回个数         |
| `exists(key)`                    | `EXISTS`                | 1/0              |
| `opsForSet().add`+`expire`       | `SADD`+`EXPIRE`         | 两步非原子       |
| `getExpire(key,unit)`            | `TTL`                   | 三态             |
| `opsForHash().increment`         | `HINCRBY`               | 原子计数         |
| `opsForHash().get/put/entries`   | `HGET`/`HSET`/`HGETALL` | 两层名字         |
| `CasRepository` WATCH/MULTI/EXEC | CAS                     | 整blob改价乐观锁 |

**存储设计：** key=搜索维度(vendor×航线×日期×人数)，value=整 blob 一个 String（整存整取）；改价用 CAS；紧凑 JSON(`TicketPriceJsonUtil.simple`)；按用途分 4 个 Redis 实例。

---

## 6. 易错点清单

- `SET k v` **默认清掉原有 TTL**，保留要 `KEEPTTL`
- `ZRANK` 是 **0 起**，不是 1 起
- `ZADD` 参数**先分数后成员**
- `LTRIM` 按位置**保留**区间；`LREM` 按值**删除**
- `HSET` 覆盖已存在字段返回 **0**（不算新增）
- `SADD`/`ZADD` 返回**新增**个数，重复成员返回 0
- `TTL=-1` 是「存在但无过期」，**不是**不存在（-2 才是）
- score 用雪花 ID（>2^53）会**丢精度**
- `KEYS *` / 大 key `DEL` / 大集合 `HGETALL`/`SINTER` 会**阻塞单线程**（用 SCAN/UNLINK/从节点）

---

## 7. 你机器上测出的锚点

- 一个小 String key（`u:1`→`"short"`）= **64B**：dictEntry 24 + key SDS 8 + embstr 32
- 100 万小 key ≈ **77.6MB**（数据本体才 5MB，其余是门票+桶数组+分配器取整）
- `MEMORY USAGE` 报计费项，`INFO memory` 报含分配器/表级的真实总量
- CasLab：naive 丢 75%，cas 零丢失但 57% 放弃，hash 零冲突快 16 倍

---

*未覆盖（后续入口）：ZSet 区间筛选+分页（`ZRANGEBYSCORE`/`LIMIT`，搜索页原语）、String 计数家族（`INCRBYFLOAT`/`RedisAtomicLong`）、Stream、SCAN 游标遍历、主从/哨兵/集群命令。*