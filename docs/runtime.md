# 插件、时钟、存档和场景

以下相对路径以生成的空工程根目录为准。使用 npm 时，核心入口是 `@local/mini-game-kit`，如需场景模块再导入 `@local/mini-game-kit/scenes`。

## 最小插件

```js
import { createApp } from './app.js'

function counter() {
  return {
    id: 'counter',
    setup(ctx) {
      let total = 0
      ctx.on('sample:increment', () => { total += 1 })
      return {
        api: { read: () => total },
        snapshot: () => total,
        restore(value) {
          if (!Number.isSafeInteger(value) || value < 0) throw new Error('计数无效')
          total = value
        }
      }
    }
  }
}

export function mount(pack) {
  const app = createApp(pack, { plugins: [counter()] })
  app.runtime.start()
  app.runtime.events.emit('sample:increment', {})
  console.log(app.runtime.get('counter').read())
  return app
}
```

- 每个插件都要有唯一的 `id` 和同步的 `setup(ctx)`。如依赖别的插件，声明 `requires: ['counter']` 后用 `ctx.get('counter')` 取得它的 `api`。同一接口可用另一份实现替换。注册前检查缺失、重复和循环依赖。
- 在 `setup` 内创建可变数据。同一份插件配置可给多个实例复用。上下文提供 `id`、`version`、`hz`、`frame`、`time`、`status` 和可随存档恢复的 `random()`。时间单位为秒。
- `ctx.on(name, handler)` 订阅本实例事件，随作用域注销。返回值也可提前退订。用 `ctx.events.emit(name, payload)` 同步发布。总线会记录监听器异常并继续分发。对失败需要调用方立即感知的操作，直接调用插件 API。
- `setup` 返回对象，可包含 `api`、`tick(dt)`、`render(alpha)`、`snapshot()`、`restore(value)`、`dispose()`。这些钩子均应同步执行。每取得一项外部资源即可用 `ctx.defer(fn)` 登记释放动作。销毁时按登记逆序执行，初始化失败也会清理已登记的项。
- 插件选择、渲染和宿主由项目决定。关掉现有实例用 `app.dispose()` 或 `runtime.dispose()`，均可以重复调用。需要重开时重新创建实例，不沿用旧 API 引用。

## 时钟与状态

`createRuntime({ id, version: 1, plugins: [], hz: 60, maxSteps: 6, seed: 1 })` 创建 `ready` 实例。`start()` 进入 `running`，`pause()` 暂停，`resume()` 继续，`dispose()` 最终销毁。暂停只冻结时钟，直接调用 API 或发布事件仍然生效。宿主可监听 `runtime:started`、`runtime:paused`、`runtime:resumed`、`runtime:restored`、`runtime:disposed`。

每个宿主帧调用 `runtime.advance(seconds)`。逻辑按固定步长推进，单次最多补 `maxSteps` 步，多出的时长舍弃。各插件按依赖顺序执行 `tick`，最后渲染一次，`alpha` 为剩余时间占一个逻辑步长的比例。钩子抛错会暂停并将错误传回宿主。该帧已发生的数据变更由项目处理。

浏览器可以通过 `createApp(pack, { loop: true })` 或 `createLoop(runtime)` 挂载一次自动循环。页面恢复可见时，仅恢复先前因隐藏而暂停的实例。也可注入 `{ request, cancel, visibility }`，其中帧回调接收毫秒时间戳。手动驱动时不要叠加自动循环。

## 存档

`app.saves.save('slot-1')`、`load('slot-1')`、`remove('slot-1')` 操作指定槽位。空槽读取返回 `false`。默认内存存储仅在该存储实例内有效，持久化可用 `createApp(pack, { saves: { storage: localStorage } })`。直接调用 `createSaves(runtime, { storage, namespace })` 也可，存储需同步提供 `getItem`、`setItem`、`removeItem`。

只在帧之间执行存读档。快照包含项目 ID、版本、频率、帧号、时钟余量、伪随机数状态和参与存档的插件数据。插件必须成对实现 `snapshot` 与 `restore` 并提供纯 JSON。恢复前会检查兼容性，某个插件拒绝数据时回滚整组参与者，回滚失败则销毁实例。读档不切换运行状态。

插件恢复时只更新内部状态。外部服务调用、已发放的奖励等副作用无法随存档撤销。输入、视图、当前场景和 GPU 资源不会自动序列化。需要续接场景时，项目插件保存所需场景 ID 和逻辑数据，读档后由宿主重新执行 `open`。项目改变存档结构时递增版本，自行提供迁移逻辑。

## 场景切换

```js
import { createApp } from './app.js'
import { scenes } from './kit/scenes.js'

export function mountScenes(pack, loaders, factories) {
  const manager = scenes({ pack, loaders, factories })
  const app = createApp(pack, { plugins: [manager] })
  return { app, router: app.runtime.get('scenes') }
}
```

`factories` 以场景 ID 为键，值为同步工厂函数。场景上下文继承插件上下文，另有 `sceneId`、本场景的 `data`、`asset(id)` 和独立的 `on`、`defer`。工厂返回对象，可带 `tick`、`render`、`dispose`。如需依赖其他系统，在 `scenes` 额外传入 `requires`。

- `await router.open(id)` 先加载声明资源，再创建场景，成功返回 `true`。新场景就绪后才释放旧场景，加载或初始化失败则保留旧场景并抛错。工厂创建过程中请及时登记清理函数。
- 并发切换采用最新有效请求。被替代的请求返回 `false`。已取得的资源立即归还，未结束的请求完成后释放。若底层加载永远不返回，宿主需另外提供超时或取消机制。
- `router.current` 读取当前 ID，`router.close()` 取消切换并关闭当前场景。通过 `scene:changed`、`scene:error`、`scene:cleanup-error` 监听切换结果。全局插件不随场景切换重建。
- [内容包与资源规范](content.md)说明资源引用、路径和加载器约定。[H5 接入](h5.md)说明画布、音效、触控和 Three.js 资源的管理方式。
