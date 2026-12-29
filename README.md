# Mini Game Kit

**让 AI 开发不同的小游戏时，复用同一套经过测试的基础代码，把开发时间留给每款游戏独有的玩法。**

Mini Game Kit 由两部分组成。**Codex 技能（Skill）**教 AI 怎样把一句游戏需求拆成技术选择，**H5 小游戏框架**提供可以直接运行、按需组合的代码。你描述想做的游戏，AI 负责选模块、写玩法和验证结果。开发者也可以直接用命令行创建工程。

`v0.2.0` · `Node.js 24+` · `JavaScript / ES Modules` · `Canvas / PixiJS / Three.js`

[解决什么问题](#解决什么问题) · [核心能力](#核心能力) · [让 AI 开发](#让-ai-开发) · [自己创建项目](#自己创建项目) · [第一个可见交互](#第一个可见交互) · [选择画面](#选择画面) · [能力清单](#能力清单) · [常见问题](#常见问题)

## 解决什么问题

假设你先让 AI 做一个手机拼图，后来又想做一个斜视角的种植小游戏。玩法变了，但两款游戏都要识别手指点在哪里、加载图片、适配屏幕，还要在暂停时停住计时器。

如果每次都让 AI 从头写，上一款修过的“切到后台，倒计时还在走”，下一款换了计时写法就可能再次出现。换个对话继续开发时，新的 AI 还得弄清上次选了什么技术、哪些代码可以改。

**我们把反复用到的功能写进框架，把选用和验证这些功能的方法写进 Skill，把每款游戏特有的规则和素材留在各自的工程里。** 这样，复用已有成果不需要找回上次的聊天记录，也不用把上一款游戏整个复制过来。

## 核心能力

| 开发时的难题 | Mini Game Kit 怎么解决 | 具体效果 |
| --- | --- | --- |
| 我能说清想法，但不知道该选什么技术 | [Skill](SKILL.md) 指导 AI 根据素材、视角和操作方式选择模块 | 说“用几张图片做出斜着看的花园”，AI 可以选分层 2.5D，直接使用坐标换算和遮挡排序 |
| 每个新项目都要重写并调试基础功能 | [运行时](docs/runtime.md) 统一管理开始、暂停、恢复和退出，输入、计时、存档都提供可复用接口 | 拼图限时和作物生长都能用同一套计时器，游戏暂停时一起停 |
| 只想做轻量小游戏，却要带上一整套引擎 | [生成器](tools/create.mjs) 只复制所选模块及其依赖，[显示管理器](docs/rendering.md) 在实际使用时加载对应的画面代码 | 普通 2D 和图片式 2.5D 工程都不带 Three.js 或 PixiJS |
| 换个对话，已有工程难接手 | 每个项目保留模块清单、独立入口、内容配置和自检脚本。AI 用 [inspect](scripts/kit.mjs) 检查已选能力和缺失文件 | 给已有项目加音效时，可以先查现有配置，再补音频模块，保留玩法、素材和存档标识 |

### 从手机拼图换到斜视角花园，哪些代码能复用？

> $mini-game-kit 我想做一个手机竖屏花园，只有平面图片。点空地可以种树，树苗 30 秒长大。小猫走到树后面时要被树挡住。

AI 可以沿用拼图的图片加载、触控和计时模块，把平面绘图换成图片式 2.5D。框架能把手指点的位置换算成地面坐标，再根据树和小猫的落脚位置决定谁画在前面。**哪块地允许种树、树苗长大后变成什么、小猫怎么走**，由 AI 或开发者按这款游戏的规则编写。

我们用 v0.2.0 实际创建了两个空工程。各自 `kit/` 下的 15 个 JavaScript 文件中，**14 个内容完全相同**，只有画面入口从 `canvas.js` 换成了 `iso.js`。同一个倒计时测试在两边结果一致，运行 10 秒后暂停 5 秒，30 秒倒计时仍剩 20 秒。两个工程各自持有一份代码，可以独立部署。

<details>
<summary>用三条命令复现文件对比</summary>

在克隆后的仓库根目录执行，目标目录需未创建。

```sh
node scripts/kit.mjs create ../puzzle --mode 2d --with assets,input,common --orientation portrait
node scripts/kit.mjs create ../garden --mode 2.5d --with assets,input,common --orientation portrait
git diff --no-index --name-status ../puzzle/kit ../garden/kit
```

输出中，`D` 表示拼图工程独有的 `canvas.js`，`A` 表示花园工程独有的 `iso.js`，`M` 表示两个工程的模块清单 `project.json` 不同。发现差异时 `git diff --no-index` 返回值为 1，属于预期结果。文件数只统计这两个空工程的框架 JS，不能据此推算完整游戏的代码复用率。

</details>

创建命令会生成可启动、自带检查脚本的**空工程**。要得到可玩的游戏，还需要接入模块、编写规则和界面、放入素材，并实际验证操作和结果。游戏运行时默认不依赖 AI 服务。

## 可以拿它做什么

| 你想做的东西 | 可以复用的能力 | 需要项目自己实现的内容 |
| --- | --- | --- |
| 手机竖屏的消除、拼图或合成游戏 | 图片和图集、点按与拖动、计时、移动动画、存档 | 棋盘规则、关卡、计分 |
| 用平面图片做有前后遮挡的小镇 | 等距投影、物件排序、把点击位置换算到地图坐标 | 建筑与地块数据、放置规则、经济系统 |
| 大量角色或特效同屏的 2D 游戏 | PixiJS 容器和精灵、对象复用、帧率统计 | 角色行为、特效素材、操作规则 |
| 固定视角的三维场景、模型展示 | 正交相机、模型与纹理加载、屏幕坐标转换 | 模型、布局、交互热点 |
| 可以探索的 3D 空间 | 透视相机、触屏与键鼠输入、场景切换 | 镜头跟随、角色控制、碰撞或寻路 |
| 互动故事或多场景体验 | 事件、页面与弹窗、音频、进度保存 | 文本、分支条件、演出与美术 |
| 只想测试规则、模拟时间或验证存档 | 无画布运行、手动推进时钟、插件和内存存储 | 规则代码及验证条件 |

## 让 AI 开发

仓库根目录的 [SKILL.md](SKILL.md) 是 Codex 技能入口，调用名为 **`$mini-game-kit`**。它告诉编程助手怎样选择模块、创建项目、接入代码、检查已有工程和验证结果。游戏运行时默认不调用模型，也无需配置模型密钥。

### 安装技能

准备 Git 和 Node.js 24 或更高版本。在 macOS 或 Linux 终端执行以下命令，Windows 用户可在 Git Bash 中执行。

```sh
node --version
skills_dir="${CODEX_HOME:-$HOME/.codex}/skills"
mkdir -p "$skills_dir"
git clone https://github.com/yumaocc/mini-game-kit.git "$skills_dir/mini-game-kit"
node "$skills_dir/mini-game-kit/scripts/kit.mjs" --help
```

如果已有同名技能，先确认安装来源。通过 Git 克隆且没有本地改动的版本，可以在技能目录执行 `git pull --ff-only`。通过压缩包安装的版本请先保留原目录。仅想试用时，也可以下载仓库，在编程助手中打开解压目录，明确让助手先读 `SKILL.md`。

安装后，在 Codex 中打开**存放新游戏的工作目录**，新建对话。项目写在该工作目录，技能目录保留给框架。可直接描述需求，也可在开头写 `$mini-game-kit` 明确指定技能。

### 可以直接复制的需求

**只搭一个空工程**

> $mini-game-kit 创建一个手机竖屏 H5 空项目。用平面图片表现斜视角和前后遮挡，后续会用到点击、拖动和倒计时。暂时不要添加角色、地图和玩法。创建后运行自检，告诉我选了哪些模块。

**做一个可以玩的小游戏**

> $mini-game-kit 开发一个竖屏拼图小游戏。玩家把图片碎片拖回正确位置，完成后显示用时和重玩按钮。优先用轻量 2D，在手机尺寸和电脑上分别验证拖动、完成和重新开始。

**继续修改已有工程**

> $mini-game-kit 检查 ./my-game，保留现有画面、素材和存档标识，增加静音和暂停功能。先复用项目已有模块，缺什么再补什么。完成后说明改了哪些文件、哪些操作已经测试。

生成器提供工程和模块。AI 或开发者还要在项目中实现具体交互。给 AI 提需求时，说明目标设备、玩家如何操作、完成条件、已有素材和希望保留的内容，通常比指定底层技术更有用。

## 自己创建项目

只需克隆仓库。仓库带有 `dist/` 预构建文件，首次创建和运行空工程无需执行 `npm install`。如果已安装为技能，也可以从对应的技能目录运行下面的创建命令，目标请放在技能目录之外。

```sh
git clone https://github.com/yumaocc/mini-game-kit.git
cd mini-game-kit
node scripts/kit.mjs create ../my-game my-game --mode 2d --with input,common --orientation portrait
cd ../my-game
node check.mjs
npm start
```

打开终端打印的 `http://127.0.0.1:端口/`。**第一眼看到空白画布是正常的**，模板没有添加角色、按钮或示例关卡。下面的代码可以让你马上看到并操作一个图形。按 Ctrl+C 关闭预览。

### 第一个可见交互

使用上面的 `2d`、`input` 和 `common` 组合。在新建的 `my-game/main.js` 中，把原有的 `export const app = await mount(pack, { host })` **这一行替换**为以下代码，保留其余内容。

```js
import { createInput } from './kit/input.js'
import { tweens } from './kit/common.js'

export const app = await mount(pack, { host, plugins: [tweens()] })
const view = app.display.view
const motion = app.runtime.get('tweens')

const dot = view.add({
  x: view.width / 2,
  y: view.height / 2,
  draw(ctx) {
    ctx.fillStyle = '#52dfb5'
    ctx.beginPath()
    ctx.arc(0, 0, 18, 0, Math.PI * 2)
    ctx.fill()
  },
})

const input = createInput({
  target: view.canvas,
  onGesture({ type, x, y }) {
    if (type !== 'tap') return
    const point = view.unproject(x, y)
    motion.to(dot, 'x', point.x, 0.25)
    motion.to(dot, 'y', point.y, 0.25)
  },
})
app.runtime.events.on('runtime:paused', input.suspend)
app.runtime.events.on('runtime:resumed', input.resume)
app.runtime.events.on('runtime:disposed', input.dispose)
```

保存并刷新浏览器。画布中央会出现一个绿色圆点。用手指轻点或鼠标单击其他位置，圆点会在四分之一秒内移动过去。这里同时用到了绘图、手势、坐标换算、动画和退出时的清理。框架已有帧循环，无需再写一个 `requestAnimationFrame`。

## 选择画面

| `--mode` | 实现 | 适用条件 | 最小工程中的框架 JS |
| --- | --- | --- | ---: |
| `2d` | 原生 Canvas | 普通图片、图集、文字、旋转和缩放 | 约 20 KB |
| `2.5d` | Canvas 等距投影 | 图片表现斜视角和高度，按落脚点排序 | 约 21 KB |
| `2d-pixi` | PixiJS | 希望使用 WebGL 精灵、容器和图形 | 约 510 KB |
| `2.5d-ortho` | Three.js 正交相机 | 使用真实模型，物体远近不改变显示大小 | 约 573 KB |
| `3d` | Three.js 透视相机 | 真实模型，近大远小 | 约 573 KB |
| `none` | 无画布 | 逻辑测试或自行接入显示层 | 约 15 KB |

大小为 v0.2.0 构建中单模式工程 `kit/` 下的 JS 文件合计，按 1 KB = 1,000 字节估算，未进行网络传输压缩，未计入素材和选配模块。运行 `node tests/packaging.mjs` 可在构建后复核。

**2.5D 怎么选？** 手里是图片、图集时选 `2.5d`，需要 GLB 模型、灯光或物体互相穿插时选 `2.5d-ortho`。前者按图层和位置排序，后者由三维空间处理遮挡。两种 Canvas 模式均不携带 Three.js 或 PixiJS。

### 常用创建命令

以下命令在仓库根目录执行，每行创建一个独立目录。项目 ID 可省略，默认使用目录名。用中文目录名时，另传小写英文 ID，以字母开头，允许数字和短横线，最长 48 个字符。

```sh
node scripts/kit.mjs create "../小镇" town --mode 2.5d --with assets,input,common --orientation portrait
node scripts/kit.mjs create ../showcase --mode 2.5d-ortho --with three-assets,input
node scripts/kit.mjs create ../explore --mode 3d --with three-assets,scenes,audio --orientation landscape
node scripts/kit.mjs create ../sprites --mode 2d-pixi --with input,assets
node scripts/kit.mjs create ../mixed --mode 2d,3d --with ui,common
node scripts/kit.mjs create ../logic --mode none --with common
node scripts/kit.mjs inspect ../my-game
```

| 参数 | 说明 |
| --- | --- |
| `create 目录 [项目ID]` | 用内置模板生成项目并自检，拒绝覆盖已有目录。建议每个项目使用独立 ID |
| `inspect 目录` | 读取 `kit/project.json`，报告画面、方向、已选模块和缺失文件，不改项目 |
| `--mode` | 技能脚本默认 `2d`。多个模式用逗号分隔，第一项为启动模式。`all` 包含五种画面 |
| `--with` | 用逗号列出要复制的模块。默认不选额外模块，`all` 选入当前模式兼容的全部通用模块 |
| `--orientation` | `auto` 自适应、`portrait` 竖屏、`landscape` 横屏。网页按比例适配，不强制旋转设备 |

需要让不同页面使用不同画面时，可在含 `2d,3d` 的项目中调用 `await app.display.show('3d')`。切换成功后从 `app.display.view` 重新获取画布和相机，重新绑定画布输入。初始化失败时原画面继续保留。只想给 3D 画面加网页按钮，选 `ui` 即可。

## 能力清单

### 每个项目都有

- **运行和暂停**。固定步长更新逻辑，控制每帧最多补算的步数。自动循环支持网页隐藏时暂停。纯逻辑项目可手动推进时间。
- **插件和事件**。按依赖顺序初始化，检查重复、缺失和循环依赖。不同实例使用独立事件总线，退出时清理已登记的监听和资源。
- **存读档**。按项目和槽位隔离，保存逻辑时钟、随机数状态和参与存档的插件数据。读档校验版本和插件集合，某个插件拒绝数据时尝试回滚。
- **内容和资源**。用 JSON 声明场景、资源和自定义数据。检查 ID、路径和引用关系。同一资源的并发加载共享请求，最后一次释放时回收。

### 按需选择的模块

| `--with` | 能力 | 主要入口与文档 |
| --- | --- | --- |
| `input` | 键鼠、触控、拖动方向、点按、长按、滑动、多来源输入锁 | [createInput](docs/input.md) |
| `common` | 延迟和重复执行、数值过渡动画、对象复用、帧率统计 | [timers、tweens、createPool、frameStats](docs/common.md) |
| `assets` | 图片、文本和 JSON 加载 | [createWebLoaders](docs/h5.md#通用资源) |
| `audio` | 解码、播放、循环、主音量、静音、停止和清理 | [createAudio](docs/h5.md#资源与音效) |
| `ui` | 自定义页面、弹窗层级管理、输入锁和焦点恢复 | [createLayers](docs/h5.md#界面图层) |
| `scenes` | 异步预加载、场景切换、失败回退、取消和释放 | [scenes](docs/runtime.md#场景切换) |
| `three-assets` | 首次使用时加载 GLB 解析器或纹理加载器，适用于两种模型模式 | [createThreeLoaders](docs/three.md) |

`--with` 决定哪些模块进入项目。使用时还要在代码中导入并初始化。比如计时需要 `import { timers } from './kit/common.js'`，再把 `timers()` 放进 `mount` 的 `plugins` 数组。

## 工程结构与日常修改

创建有画面的工程后，先看这几个文件。

```text
my-game/
├── index.html        网页入口、画面容器和屏幕适配
├── main.js           在此接入项目逻辑和交互
├── mount.js          连接显示层和运行时
├── app.js            创建运行时、存档和时钟
├── modes.js          可用画面及动态导入入口
├── content.json      项目标识、版本、资源和自定义数据
├── kit/              已选的框架代码、依赖和声明
│   └── project.json  实际打包的模式、方向和模块清单
├── docs/             各模块接入说明
├── check.mjs         无画布自检
└── serve.mjs         本机静态预览服务
```

把新逻辑写在项目自己的文件里，避免修改 `kit/` 的压缩文件。按需加入插件，在 `setup(ctx)` 中初始化、`tick(dt)` 中推进逻辑、`render(alpha)` 中更新显示。用 `ctx.defer` 登记退出时的释放动作。详细示例见[编写插件和保存进度](docs/runtime.md)。

`content.json` 中的 `assets` 和 `scenes` 只描述数据，场景工厂、资源加载器及用户操作由代码注册。额外字段放进 `data`。手写配置或让 AI 生成配置时都可以参考 [JSON Schema](src/content/pack.schema.json) 和[内容包规则](docs/content.md)。

### 如何让进度在刷新后保留

默认存储位于内存中。在浏览器工程的 `mount` 参数内添加 `saves: { storage: localStorage }`，然后按需调用 `app.saves.save('slot-1')` 或 `app.saves.load('slot-1')`。只有成对提供 `snapshot` 和 `restore` 的插件才会保存自己的状态。模型、音频、画布和当前场景需要按逻辑数据重新加载。切换站点或端口会影响浏览器存储范围。

## 接入已有项目

**已经用 Kit 建过工程**，先运行 `node scripts/kit.mjs inspect ../my-game`。如果缺少模块，用原有选项加上新增模块创建一个临时对照工程。比较差异后更新完整的 `kit/` 和必要的 `modes.js`，保留业务入口、素材、内容包和项目 ID。不要只复制一个入口文件，它可能依赖带哈希名的共享文件。

**已有 JavaScript 或打包工具项目**，可以使用本地 npm 包。先在仓库根目录运行 `npm ci` 和 `npm run bundle`，然后在目标项目中执行下列命令。路径按实际目录调整。

```sh
npm install ../mini-game-kit/releases/local-mini-game-kit-0.2.0.tgz
```

```js
import { createRuntime } from '@local/mini-game-kit'
import { timers } from '@local/mini-game-kit/common'

const runtime = createRuntime({ id: 'example', plugins: [timers()] })
runtime.start()
runtime.get('timers').after(1, () => console.log('一秒已到'))
for (let i = 0; i < 60; i++) runtime.advance(1 / 60)
runtime.dispose()
```

本地包名是 `@local/mini-game-kit`。使用 ESM 子路径按需导入。旧版 `/h5` 聚合入口会带入 Three.js，仅需要输入时可单独导入 `/input`。旧项目还可选用 [人物、物品、交互和战斗接口](docs/systems.md) 与 [Kinema、Overworld 适配](docs/adapters.md)，这些扩展不会自动加入新工程。

## 维护框架与验证

使用源码开发时，先在仓库根目录安装依赖。使用预构建文件创建工程无需这一步。

```sh
npm ci
npm test
npm run build
npx playwright install chromium
npm run verify
npm run bundle
```

| 命令 | 用途 |
| --- | --- |
| `npm test` | 测试运行时、模块、场景与存档等逻辑 |
| `npm run build` | 从 `src/` 构建 `dist/`，生成模块依赖图并检查引擎是否混入其他入口 |
| `npm run verify` | 逻辑测试、打包检查及 Chromium 桌面与触屏模拟，验证实际像素、网络请求、屏幕适配和销毁 |
| `npm run bundle` | 在 `releases/` 生成完整源码、五个单模式空工程、混合工程、纯逻辑工程和本地 npm 安装包 |
| `npm run new -- ../demo --mode 2d` | 重新构建后创建工程，适合维护底层时使用。底层生成器省略 `--mode` 时创建纯逻辑工程 |

仓库保留 `dist/` 便于克隆后直接离线使用。更改核心代码后重新构建，连同依赖图、对应共享文件和第三方声明一同更新。渲染接入细节见[画面切换](docs/rendering.md)、[Canvas 与等距投影](docs/canvas.md)和[透视、正交相机](docs/three.md)。

## 常见问题

**为什么页面打开后是一片空白？**

先确认使用 `npm start` 打印的 HTTP 地址，且浏览器控制台没有模块加载错误。新工程默认没有可见内容，可以先试上面的圆点示例。

**能在手机上直接打开电脑的 127.0.0.1 地址吗？**

内置预览服务仅限电脑本机。手机预览需要把生成工程放到手机可访问的 HTTP 服务，通过电脑的局域网地址或测试站点访问。不要把私有文件放到可公开访问的目录。

**支持微信和抖音小游戏吗？**

当前提供 H5 和无画布逻辑运行。微信、抖音原生小游戏的宿主、登录、广告、分享、支付及提交审核需要另行接入。浏览器触屏模拟也不能代替真机测试。

**为什么音效没有播放？**

在用户点击或触摸的事件中调用并等待 `audio.unlock()`，然后播放已解码的声音。音频文件由项目提供。

**没有 Codex 能用吗？**

可以。直接使用上面的创建命令或本地 npm 包。其他编程助手也可通过阅读 [SKILL.md](SKILL.md) 和调用 `scripts/kit.mjs` 使用框架。

## 第三方组件

[Three.js](https://github.com/mrdoob/three.js) 提供三维渲染，[PixiJS](https://github.com/pixijs/pixijs) 提供可选 2D 渲染，[Overworld](https://github.com/luzhenqian/overworld) 提供事件与旧版任务能力。旧版移动和反馈适配基于 [Kinema](https://github.com/2600th/Kinema/tree/eddcd29d7a0605803a6c26b76871b255e284f076)。第三方许可文本见 [licenses](licenses/) 与 [构建声明](dist/NOTICE.txt)。项目自行引入的素材和服务需分别确认使用授权。
