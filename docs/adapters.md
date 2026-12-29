# 任务、条件事件与移动

模块独立可选。本页为旧项目兼容接口，以下示例使用本地 npm 安装包。新建空工程不会复制这些扩展。只使用事件通信时，核心自带的 `runtime.events` 已经可用。

## Overworld 任务和事件

```js
import { quests, triggers } from '@local/mini-game-kit/overworld'

export function createRules(data, conditions, effects) {
  return [
    quests({ definitions: data.quests ?? [], conditions, effects }),
    triggers({ definitions: data.rules ?? [], conditions, effects })
  ]
}
```

将上面的返回值传给 `createApp(pack, { plugins })`。空内容包的 `data` 可以为空对象。项目自己注册条件与动作函数，也可用 `requires` 声明它们需要的插件。数据里只引用注册名和 JSON 参数。来自外部的自定义字段和参数要由项目逐项校验。整包格式见[内容包规范](content.md)。

**任务**通过 `runtime.get('quests')` 访问。

| 名称 | 用法 |
| --- | --- |
| `start(id)` | 满足前置条件时开始，返回是否成功 |
| `advance(id, objectiveId, amount = 1)` | 手动推进目标，传有限数值 |
| `active(id)`、`completed(id)` | 查询状态 |
| `read()` | 取得独立的进行中与已完成数据副本 |

每项定义需有唯一的 `id` 和非空 `objectives`。目标包含 `id`、正数 `target`。可选的 `trigger` 包含 `event`，也可用 `filter` 匹配事件数据的顶层字段，用 `amountFrom` 指定从哪一字段读取增量，否则每次计 1。任务可指定 `autoStart`、`prerequisites.quests`、`prerequisites.conditions`、`rewards` 和 `chainNext`。

**条件事件**使用 `triggers`。它可以单独运行，无需任务插件。每项定义包含唯一的 `id`、事件名 `event`、可选的 `conditions` 和非空的 `effects` 数组。设定 `once: true` 后，条件首次满足时记录已触发并执行动作，`runtime.get('triggers').fired(id)` 可查询这个标记。重复型规则不记历史。同步回调期间同一规则不会递归进入。

条件和动作均采用 `{ type, params }` 数据结构。注册函数参数依次为 `params`、插件上下文 `ctx`，条件事件会额外传入事件数据。全部同步执行，条件返回布尔值。请确保动作幂等。一次性规则在首个动作前写入标记，动作异常时发布 `trigger:error` 且保留标记。任务奖励沿用 Overworld 的异常记录机制。存读档会保留任务进度、重建有效订阅并恢复一次性规则记录，不回放已执行的动作。

## Kinema 移动和反馈

```js
import { createMover, feedback } from '@local/mini-game-kit/kinema'

export function createMovement(config) {
  const mover = createMover(config)
  return {
    step(position, axes, dt) {
      return mover.step(position, { x: axes.x, z: axes.y }, dt)
    },
    reset: mover.reset
  }
}
```

- `createMover({ speed, radius, bounds, obstacles })` 在 XZ 平面移动。传入有效且不与障碍相交的起始位置 `{ x, z }`。速度单位为每秒，`step` 原地更新位置。每个独立运动体持有自己的控制器。
- `bounds` 和 `obstacles` 数组中的每一项均用 `{ minX, maxX, minZ, maxZ }` 描述。采用圆形运动体和静态轴对齐矩形、按轴移动滑动。适合平面运动，不处理动态刚体、斜坡、重力和跳跃。
- 只需速度响应时使用 `createMotor().step(dt, x, z, speed)`。返回复用的速度对象，需要长期保存时自行复制。
- 将 `feedback()` 加入插件数组后，调用 `runtime.get('feedback').hit(amount, pauseSeconds)`。每步读取 `frame.dt` 和 `frame.x`、`frame.z`。希望受顿帧影响的插件声明对 `feedback` 的依赖，在其 `tick` 中使用该 `dt`。相机偏移应相对于本帧基础位置重新应用。反馈不冻结全局时钟。需要手动驱动时使用 `createFeel()`。
