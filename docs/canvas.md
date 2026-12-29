# Canvas 2D 与等距 2.5D

按项目的坐标系选一个入口。两个入口都用浏览器的 Canvas 2D 上下文，均不引入 Three.js。视图自行管理绘制顺序，宿主提供画布、图片与更新时机。

| 空工程参数 | npm 子路径 | 工厂别名 | 坐标与排序 |
| --- | --- | --- | --- |
| `--mode 2d` | `@local/mini-game-kit/canvas` | `createCanvasView` | 平面坐标，按图层绘制 |
| `--mode 2.5d` | `@local/mini-game-kit/iso` | `createIsoView` | 等距投影，图层内按地面位置和高度绘制 |

两个模块都导出 `createView`。在生成的工程中，将 npm 包路径换成对应的 `./kit/canvas.js` 或 `./kit/iso.js`。

## 接入宿主

画布宽高由 CSS 控制。父容器尺寸确定时可以用 `canvas { display: block; width: 100%; height: 100%; }`。视图只设置绘图缓冲区大小。用一张独立画布创建一个视图，切换到 WebGL 时换用新画布。

```js
import { createView } from '@local/mini-game-kit/canvas'

const view = createView({ canvas, maxPixelRatio: 2 })
const node = view.add({
  x: 40,
  y: 24,
  layer: 1,
  draw(ctx) {
    ctx.fillStyle = '#4672a6'
    ctx.fillRect(-8, -8, 16, 16)
  }
})
view.render()
```

- `view.add(node)` 保留并返回原对象。同一个对象重复加入只绘制一次。修改 `node.x` 等属性，下一次 `render()` 就能看到变化。用 `view.remove(node)` 移除单个对象，用 `view.clear()` 移除所有对象。下次绘制时清屏。
- `view.render()` 清空画布，绘制当前可见节点。可直接作为运行时插件的 `render` 传入，视图不会另起循环。静态内容在尺寸变化后也要重新绘制。
- `view.width`、`view.height` 和坐标换算使用 CSS 像素。默认跟随窗口和元素尺寸变化，设备像素比上限为 2。`autoResize: false` 关闭监听，仍会在创建时测量一次。用 `view.resize()` 重测，或用 `view.resize(w, h)` 直接指定逻辑尺寸。有变化时返回 `true`。初次测量无有效尺寸时，跳过绘制直到取得尺寸。
- `view.dispose()` 可重复调用，解除监听并清空节点引用。使用运行时插件时可在 `setup(ctx)` 注册 `ctx.defer(view.dispose)`。宿主管理画布和图片资源的释放。

## 绘图、图集与缩放

```js
// image 是宿主已加载的图片或位图。省略 frame 就会使用整张图。
const item = view.add({
  image,
  frame: { x: 0, y: 0, width: 32, height: 32 },
  anchorX: 0.5,
  anchorY: 1,
  x: 36,
  y: 48
})
item.frame.x += 32
view.setViewport({ zoom: 1.5, offsetX: 12, offsetY: 8 })
view.render()
```

| 节点属性 | 含义 |
| --- | --- |
| `x, y, z, layer` | 默认为 0。平面视图忽略 `z`。图层数值越大，绘制越晚。 |
| `image, frame` | 接收可用于 `drawImage` 的图像源。`frame` 的原点和尺寸使用原图像素。 |
| `width, height` | 图片绘制宽高，默认为帧尺寸或原图尺寸。缩放之前的逻辑像素，须为正数。 |
| `anchorX, anchorY` | 图片对齐节点原点的比例。默认 `(0, 0)` 对齐左上角，`(0.5, 1)` 对齐底边中点。 |
| `scaleX, scaleY, rotation` | 默认比例 1，负值可翻转。绕节点原点旋转，单位为弧度，顺时针为正。 |
| `visible, alpha` | 默认可见，透明度默认为 1，范围为 0 到 1。不可见、完全透明、任一轴缩放为零时跳过绘制。 |
| `draw(ctx, node)` | 同步回调，局部原点已定位到节点。与 `image` 同时提供时先画图片。每个节点单独保存和恢复绘图状态，回调内的 `save()` 与 `restore()` 需配对。 |

节点至少提供 `image`、`draw` 之一。绘制前更新节点数据。视图会复用排序记录，只有节点顺序发生变化时才重新排序。创建视图时传 `smoothing: false` 可关闭图片缩放插值。

## 等距投影和拾取

```js
import { createIsoView } from '@local/mini-game-kit/iso'

const iso = createIsoView({
  canvas,
  tileWidth: 64,
  tileHeight: 32,
  elevation: 32,
  offsetX: 100,
  offsetY: 20
})
const screen = iso.project(3, 1, 1)                    // { x: 164, y: 52 }
const point = iso.unproject(screen.x, screen.y, 1)     // { x: 3, y: 1 }
const ground = iso.unproject(screen.x, screen.y)       // { x: 2, y: 0 }
```

默认菱形宽高为 64 和 32，每增加一个单位的 `z`，节点上移 32 个逻辑像素。可分别传入正数 `tileWidth`、`tileHeight`、`elevation` 调整。等距投影只移动节点原点，图片和回调仍在屏幕平面上绘制。

```text
u = (x - y) × tileWidth / 2
v = (x + y) × tileHeight / 2 - z × elevation
screenX = offsetX + zoom × u
screenY = offsetY + zoom × v
```

两种视图都支持初始参数和 `setViewport({ offsetX, offsetY, zoom })` 局部更新。偏移默认 0，原点在画布左上角，向右和向下为正。`zoom` 默认为 1，须为正数。平面视图直接以 `x, y` 作为 `u, v`。

- 调用 `project(x, y, z = 0, out)` 获取画布上的 CSS 像素坐标。传入可写的第四个参数可复用结果对象。
- 将输入模块 `actionAt` 收到的相对坐标传给 `unproject(screenX, screenY, z = 0, out)`，可取得指定高度平面的连续坐标。同一屏幕点可能对应多个高度，宿主选择目标高度并判断命中范围。
- 等距视图先按 `layer`，再按地面深度 `x + y`，最后按高度 `z` 从小到大绘制。相同键按加入顺序绘制。抬高节点不会改变它的地面深度。大型物体相互穿插时，应拆成多个节点或指定图层。需要逐像素深度测试时可选择正交 3D 视图。
