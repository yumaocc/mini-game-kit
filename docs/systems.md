# 可选系统

这些是保留给旧项目的扩展，空工程不会包含它们。从本地 npm 安装包导入所需工厂，在 `createRuntime` 的 `plugins` 中注册。四个工厂都允许空配置。只有 `combat` 依赖 `actors`，注册顺序由运行时自动处理。

```js
import { createRuntime } from '@local/mini-game-kit'
import { inventory, actors, combat, interactions } from '@local/mini-game-kit/systems'

export function createSystems(options = {}) {
  return createRuntime({
    plugins: [
      inventory(options.inventory),
      actors(options.actors),
      combat(options.combat),
      interactions(options.interactions),
    ],
  })
}
```

用 `runtime.get('inventory')` 等取得对应 API。各系统只维护当前运行实例的数据，初始化和恢复存档时均不会补发业务事件。可监听 `runtime:restored` 刷新外部视图。所有 ID 都是非空、非纯空白字符串。

## 背包

`inventory({ initial: {} })` 接收以物品 ID 为键、持有量为值的对象。持有量、操作数量和增加后的总量都必须是正安全整数。数量减至零时移除该条目。

| 方法                | 行为                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------- |
| `read()`            | 返回当前持有量的独立副本                                                                     |
| `count(id)`         | 返回数量，缺失时返回 0                                                                       |
| `has(id, n = 1)`    | 判断数量是否至少为 n                                                                         |
| `add(id, n = 1)`    | 增加数量并返回新总量，触发 `item:added`                                                      |
| `remove(id, n = 1)` | 数量足够时扣减并返回 `true`，触发 `item:removed`。不足时返回 `false`，保留原数量并且不发事件 |

两种事件都携带 `{ itemId, quantity, total }`。其中 `quantity` 是本次操作数量的正值，`total` 是操作后的持有量。

## 实体与交互点

`actors({ initial: [] })` 与 `interactions({ initial: [], radius: 1 })` 各维护一张独立的记录表。初始化时传入记录数组。两张表可按需使用相同 ID，项目自行同步它们的增删。

- `add(record)` 和 `update(id, patch)` 返回更新后的只读记录。重复添加、更新不存在的记录、写入未知字段或在补丁里传入 `id` 都会抛错。
- `get(id)` 返回只读记录或 `null`。`list()` 返回按注册顺序排列的新数组，也可以用 `for...of` 直接遍历表。已取得的记录保留当时的值。
- `remove(id)` 返回本次是否移除了一条记录。

### 实体字段

| 字段    | 约定                                                                           |
| ------- | ------------------------------------------------------------------------------ |
| `id`    | 必填，表内唯一                                                                 |
| `team`  | 分组标识，默认为 `null`                                                        |
| `maxHp` | 有限正数，省略时取初始 `hp`，两者都省略时为 1                                  |
| `hp`    | 有限数，范围为 0 到 `maxHp`，默认等于 `maxHp`。初始值为 0 时需指定正的 `maxHp` |
| `stats` | 自定义数值属性对象，默认为空对象。键为非空名称，值为有限数。更新时整体替换     |

### 交互点字段和查询

每条记录必填 `id` 和有限坐标 `x`、`z`。可选字段为 `kind`（默认 `'entity'`）、`enabled`（默认 `true`）和 `radius`（默认取插件参数）。半径为非负有限数，单位与坐标一致。需要接入 Overworld 的实体分类时显式指定 `kind`，如 `'npc'` 或 `'item'`。

- `nearest({ x, z })` 在 XZ 平面按直线距离查找最近的已启用交互点。每个点都使用自己的半径，边界算命中，等距时先注册者优先。查询不会发送事件。
- `interact({ x, z })` 执行同样的查找，命中时发送 `entity:interact`，携带 `{ kind, id }`。两种调用都返回命中的只读记录，未命中时返回 `null`。

## 生命值变化与冷却

`combat({ cooldown: 0 })` 提供 `damage(targetId, amount, { sourceId } = {})` 和 `heal(targetId, amount, { sourceId } = {})`。目标必须已在 `actors` 注册，变化量须为有限正数。来源可以是任意有效 ID。项目负责计算变化量、判断阵营关系和决定哪些实体允许接受操作。

两种方法将生命值限制在 0 到 `maxHp`，返回实际变化量的绝对值。若仍在冷却或数值没有改变，返回 0，不发送事件，也不重置冷却。

冷却按动作类型和 `sourceId ?? targetId` 组合计时。同一来源对不同目标的同类操作共享冷却，伤害和治疗分别计时。`cooldown` 用秒表示，默认为 0。运行时按固定步长推进，在达到指定时长的第一帧解除冷却，暂停期间计时停止。系统 API 是同步方法，项目如需暂停输入，应在调用处检查运行状态。

生命值变化后发送 `combat:damage` 或 `combat:heal`，从正值降至 0 时再发送一次 `combat:defeated`。这些事件都携带 `{ targetId, sourceId, amount, hp }`，其中 `amount` 为实际变化量，`hp` 为变化后的值，省略来源时 `sourceId` 为 `null`。直接调用 `actors.update` 不触发战斗事件。
