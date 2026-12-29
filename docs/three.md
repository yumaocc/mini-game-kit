# Three.js 正交与透视视图

两种视图都使用 WebGL 2、Y 轴朝上，默认看向原点。它们共用 Three.js 和渲染器代码，初始场景为空。

| 新项目模式 | 项目内入口 | SDK 入口 | 默认相机 |
| --- | --- | --- | --- |
| `2.5d-ortho` | `./kit/ortho.js` | `@local/mini-game-kit/ortho` | 正交，从 (10, 10, 10) 看原点，三轴等比例缩短，远近不改变物体大小 |
| `3d` | `./kit/three.js` | `@local/mini-game-kit/three` | 透视，从 (0, 5, 10) 看原点，垂直视场角 50° |

只需平面素材的菱形投影时，另有 [Canvas 等距视图](canvas.md)，对应模式 `2.5d`。Canvas 等距视图使用 Z 表示高度。

## 按需接入

在框架目录运行以下命令可分别创建空项目。只选一种模式时，另一个入口不会被复制。需要动态切换时可以用 `--mode 2.5d-ortho,3d`。

```sh
npm run new -- ./orthographic --mode 2.5d-ortho
npm run new -- ./perspective --mode 3d --with three-assets
```

项目使用 [显示管理器](rendering.md) 时，通过 `await display.show('2.5d-ortho', { viewHeight: 12 })` 得到当前视图，构造器从 `display.module` 取得。切换模式由显示管理器替换画布、释放旧视图。宿主应更新指向旧画布的输入绑定。

自行管理画布时，使用对应入口直接创建视图。下面的片段放在空项目根目录下的模块内，`canvas` 由宿主传入。画布应有确定的 CSS 宽高，避免绘图缓冲区改变布局。

```js
import { createView, Plane, Vector3 } from './kit/ortho.js'

export function attach(canvas) {
  const view = createView({ canvas, viewHeight: 12 })
  const plane = new Plane(new Vector3(0, 1, 0), -2) // y = 2
  return {
    render: view.render,
    project: view.worldToScreen,
    pick: (x, y) => view.screenToPlane(x, y, plane),
    dispose: view.dispose,
  }
}
```

透视视图可从 `./kit/three.js` 导入相同接口，创建时省去 `viewHeight`。这两个入口均导出 `Scene`、`Group`、`Mesh`、`BoxGeometry`、`PlaneGeometry`、`MeshBasicMaterial`、`MeshStandardMaterial`、`AmbientLight`、`DirectionalLight`、`Sprite`、`SpriteMaterial`、`TextureLoader`、`Color`、`Vector2`、`Vector3`、`Plane`、`Raycaster`、`PerspectiveCamera`、`OrthographicCamera` 和 `WebGLRenderer`，可在空项目中直接使用。

## 相机和尺寸

`createView(options)` 同步返回视图。公开属性有 `canvas`、`scene`、`camera`、`renderer`，以及最近一次有效尺寸 `width` 和 `height`，单位为 CSS 像素，尚未测量时为 0。

- `canvas` 必填。可以传入已有的 `scene`、对应类型的 `camera` 和绑定此画布的 `renderer`。自行创建渲染器时默认开启抗锯齿，`rendererOptions` 可覆盖渲染选项。
- `resize()` 测量画布，`resize(width, height)` 手动指定逻辑尺寸。初始化时测量一次，默认还会监听窗口和画布尺寸变化。传 `autoResize: false` 可关闭监听。`maxPixelRatio` 默认 2，只影响绘图缓冲区。尺寸或有效像素比发生变化时返回 `true`，重复、无效或已销毁时返回 `false`。
- 透视相机会按画布比例更新 `aspect`。正交相机的 `viewHeight` 为缩放前的纵向世界单位数，默认 10，横向范围按宽高比计算。设置 `camera.zoom = 2` 后实际可见高度减半。直接修改缩放、视场角或裁剪面后，请调用 `camera.updateProjectionMatrix()`。
- 注入相机时保留原有位置和朝向。注入正交相机且省略 `viewHeight` 时，四条投影边界由宿主管理。显式传入正数 `viewHeight` 可让视图在调整尺寸时重新设置以 0 为中心的边界。
- 旧版 SDK 的 `@local/mini-game-kit/h5` 仍导出 `createThreeView` 与 `createThreeLoaders`。旧入口的默认相机在原点朝向 −Z，注入正交相机时保留原投影范围。

## 坐标转换

屏幕坐标相对画布左上角，向右、向下为正。传入 [输入模块](h5.md) 的 `actionAt(x, y)` 提供的坐标即可，无需乘像素比。画布套用 CSS 变换时，由宿主先还原为布局坐标。

- `worldToScreen({ x, y, z })` 接收世界坐标或 `Vector3`，返回 `{ x, y, z, visible }`。输出的 `z` 为标准化设备深度。`visible` 表示是否在相机视锥内，未判断遮挡。透视镜头后方的点返回 `null`。带父级的对象可先用 `object.getWorldPosition(new Vector3())` 获取世界坐标。
- `screenToPlane(x, y, plane)` 返回射线与指定 `Plane` 的世界坐标交点 `{ x, y, z }`。省略平面时使用 `y = 0`。射线与平面平行、共面或交点在射线起点后方时返回 `null`。此计算使用无限平面，不检测模型遮挡、画布边界或远近裁剪面。
- 未取得有效尺寸、坐标不是有限数或视图已销毁时，两个方法都返回 `null`。改变相机位置后即可计算坐标，无需先绘制一帧。

## 渲染和释放

`view.render()` 只绘制一帧。将它接入宿主已有的帧循环即可。直接创建的视图用 `view.dispose()` 注销监听并释放内部创建的渲染器，重复调用安全。外部渲染器、画布、场景节点、几何体、材质和纹理由各自的创建者管理。

需要 GLB 或纹理时，在创建项目时加入 `--with three-assets`，从 `./kit/three-assets.js` 或 SDK 的 `@local/mini-game-kit/three-assets` 导入 `createThreeLoaders`。只选渲染模式不会打包 GLTFLoader。可以在 2D 界面启动时先导入 `three-assets` 创建资源仓库，默认加载器在首次读取对应资源时才引入 Three.js。第一次读取 GLB 时才会请求解析模块，单独读取纹理或注入自定义 `glbLoader` 时不会请求它。

```js
import { createAssetStore } from './kit/content.js'
import { createThreeLoaders } from './kit/three-assets.js'

export function openAssets(pack, manifestURL) {
  return createAssetStore(pack, createThreeLoaders({ baseURL: manifestURL }))
}
```

每次成功的 `store.acquire(id)` 都需要一次 `store.release(id)`。释放前先从场景移除相关节点。纹理与 GLB 内部对象的共享和释放规则见 [H5 接入](h5.md) 和 [内容包](content.md)。

由显示管理器分配的一次性画布默认传入 `releaseContext: true`，切换时会尝试释放由视图自行创建的 WebGL 上下文。单独创建视图时默认关闭此选项。注入的渲染器和外部上下文由调用方管理。
