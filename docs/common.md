# 定时器、补间、对象池和性能统计

这些工具与渲染方式无关。空工程从 `./kit/common.js` 导入，npm 项目从 `@local/mini-game-kit/common` 导入。可单独启用任一插件，均不创建画布或宿主循环。

## 按逻辑时间调度

```js
import { createRuntime } from './kit/core.js'
import { timers, tweens, frameStats } from './kit/common.js'

const runtime = createRuntime({
  hz: 60,
  plugins: [timers(), tweens(), frameStats()],
})
const clock = runtime.get('timers')
const motion = runtime.get('tweens')
const point = { x: 0 }

clock.after(0.5, () => console.log('已过半秒'))
clock.every(0.25, n => console.log('第', n, '次'), 4)
motion.to(point, 'x', 100, 1, {
  ease: t => t * t,
  onComplete: () => console.log(point.x),
})

runtime.start()
for (let i = 0; i < 60; i++) runtime.advance(1 / 60)
console.log(runtime.get('frameStats').read())
runtime.dispose()
```

- `after(秒数, 回调)` 执行一次。`every(间隔秒数, 回调, 次数)` 要求间隔大于零，省略次数就持续重复。回调收到从 1 开始的执行序号。
- `to(对象, 字段名, 终值, 秒数, 选项)` 读取字段当前数值作为起点，逐步写入该字段。默认线性，`ease(t)` 接收进度并返回有限数值。相同对象的同一字段只保留最新补间，正常到达终值时调用一次 `onComplete`。取消和覆盖均保留当前值，跳过完成回调。
- 三种调用均返回取消函数。第一次成功取消返回 `true`，已结束后再调用返回 `false`。在场景工厂中可用 `ctx.defer(ctx.get('timers').after(1, fn))` 随场景取消。两个插件分别提供 `size` 和 `clear()`，清空操作会影响同一运行时内该插件的所有任务。
- 秒数最小为零。新任务最早在下一逻辑步执行，重复任务每步最多执行一次。暂停期间时间冻结，长帧遵循运行时的补步上限。回调抛错会移除该任务，由运行时暂停并向宿主抛错。
- 插件只保留临时状态。成功读档和销毁时清空任务与统计。需要跨读档延续的工作，可在业务插件中保存剩余时间，声明对相应插件的依赖，在 `runtime:restored` 事件里重新安排任务。

## 复用对象

```js
import { createPool } from './kit/common.js'

export function setup(ctx) {
  const pool = createPool({
    create: () => ({ x: 0, y: 0 }),
    reset(item) { item.x = item.y = 0 },
    maxIdle: 16,
  })
  ctx.defer(pool.dispose)
  const item = pool.acquire()
  item.x = 42
  pool.release(item)
  return { api: pool }
}
```

在插件的 `setup` 或场景工厂内创建池，用 `ctx.defer(pool.dispose)` 注册清理。独立使用时自行调用 `dispose()`。

- `create` 每次同步返回新对象。`acquire()` 优先取回空闲对象。`release(item)` 成功返回 `true`，重复归还或归还外部对象返回 `false`。归还后停止使用旧引用。
- `active` 和 `idle` 分别是借出数和空闲数。`maxIdle` 仅限制空闲数，默认为 32，设为 0 可关闭缓存。可选的 `reset(item)` 在进入缓存前执行。
- 可选的 `destroy(item)` 负责释放对象持有的外部资源。超出上限或重置失败时会销毁该对象。`dispose()` 会处理所有空闲和借出对象，汇总销毁错误，允许重复调用。销毁后不可再借出。

## 读取性能数据

`frameStats()` 默认只统计逻辑步数 `steps` 和渲染调用次数 `frames`。传入单调递增的毫秒时钟，例如浏览器中的 `frameStats({ now: () => performance.now() })`，即可获取最近一次和最大渲染间隔 `frameMs`、`maxFrameMs`，以及自上次重置以来的平均 `fps`。尚无有效数据的字段为 `null`，暂停的时间不计入平均值。

用 `runtime.get('frameStats').read()` 读取数据，用 `reset()` 重新统计。帧率反映宿主驱动渲染回调的频率，无法测量 GPU 实际呈现的帧数。
