# 按需选择画面

| 创建参数 | 模块 | 适用场景 |
| --- | --- | --- |
| `2d` | `canvas.js` | 平面绘图、图片和图集，浏览器原生 Canvas |
| `2.5d` | `iso.js` | 让平面图片表现远近和高度，按落脚点排序 |
| `3d` | `three.js` | 用透视相机展示三维模型 |
| `2d-pixi` | `pixi.js` | 使用 PixiJS 的 WebGL 渲染、容器和精灵 |
| `2.5d-ortho` | `ortho.js` | 固定斜视角看三维模型，使用正交相机 |
| `none` | 无 | 只做逻辑，或由项目接管画面 |

## 生成工程

安装开发依赖后，在框架源码目录执行以下命令。解压源码包离线使用时，可给每条命令追加 `--prebuilt`。每行独立创建一个新目录，已有目录不会被覆盖。

```sh
npm run new -- ../flat flat --mode 2d
npm run new -- ../depth depth --mode 2.5d --with input,audio
npm run new -- ../space space --mode 3d --with three-assets --orientation landscape
npm run new -- ../multi multi --mode 2d,2.5d,3d --with ui,common,scenes,input
```

- `--mode` 省略时生成无画面的核心。传多个模式时第一个为默认模式，`all` 包含五种。只选择自己需要的模式。
- `--with` 可选 `assets,input,audio,ui,common,scenes`。选用任一 Three.js 模式还可加入 `three-assets`。传 `all` 选择当前模式支持的全部通用模块。默认不带额外模块。
- `--orientation` 可选 `auto`、`portrait`、`landscape`。默认自适应。网页模板预留安全区，固定方向时按 9∶16 或 16∶9 居中完整显示，不强制旋转设备。浏览器不支持容器尺寸单位时回到自适应。
- `kit/project.json` 记录已打包的模式、模块和文件。生成器按照构建依赖逐个复制，含运行中会动态请求的文件。新增渲染器应生成新的临时目录，再更新原工程的 `kit/` 和 `modes.js`。不要单独复制某个 JS 入口或只改清单。

## 多模式切换

下列代码适用于同时选择了这些模式的工程，写在 `main.js` 中的 `mount` 之后。

```js
const view = await app.display.show('2.5d', { tileWidth: 64, tileHeight: 32 })
if (view) console.log(view.project(2, 1))
await app.display.show('3d')
```

`mount(pack, { host, mode, view, plugins, loop, saves })` 建立运行时、画布和帧循环。传 `mode: null` 可延迟到首次调用 `app.display.show` 才加载引擎，传 `loop: false` 可以手动推进。逻辑插件用 `app.runtime` 访问，视图不会额外启动动画帧。销毁宿主前调用 `app.dispose()`。

`display.modes` 列出可用项，`mode`、`view` 和 `module` 分别是当前模式、视图与引擎导出。每次调用 `show` 会创建新的视图和画布。新视图初始化并完成初次尺寸设置后，旧视图释放。模块加载或初始化失败时保留原画面。连续调用时以最后一次有效请求为准，过期结果会释放并返回 `null`。关闭画面用 `display.close()`。切换只保留同一运行时和插件，重新建立场景内容及模型引用由项目负责。输入可绑定到固定宿主或在换画布时重建。

多个画面同时显示时，可在两个不同容器上分别创建 `createDisplay`，共享一个运行时的渲染回调。例如把透明的 Canvas 层放在三维画布上。若只希望叠加按钮等网页元素，直接使用 `ui`。

## 现有项目或 npm

```js
import { createDisplay } from '@local/mini-game-kit/render'

export function createSurface(host) {
  return createDisplay({
    host,
    loaders: {
      '2d': () => import('@local/mini-game-kit/canvas'),
      '3d': () => import('@local/mini-game-kit/three')
    }
  })
}
```

只注册用到的入口。使用多入口构建工具时启用分包。调用 `await display.show('2d')` 初始化，随后由宿主帧调用 `display.render()`，卸载时调用 `display.dispose()`。也可直接使用每个渲染器的 `createView({canvas})`，创建者负责释放。宿主明确设置画布 CSS 宽高，各适配器默认限制像素比不超过 2。

## 具体模式

- [Canvas 与等距投影](canvas.md)包含坐标转换、深度排序与图集使用方式。
- [透视与正交相机](three.md)包含相机、坐标拾取、模型加载与资源归属。
- `2d-pixi` 通过 `await createView({canvas})` 创建，使用 `view.stage` 挂载节点，`view.renderer` 访问 PixiJS 渲染器。同一模块导出 `Container`、`Graphics`、`Sprite`、`Texture`、`AnimatedSprite` 和 `Text`。宿主自行回收加入的子节点和纹理。适配器不启动 PixiJS Application，不依赖额外的主循环。动画精灵若需统一暂停，请关闭自动更新并由宿主驱动。
