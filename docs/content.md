# 内容包与资源生命周期

项目把内容写在 `content.json`，把加载器和场景工厂保留在项目代码里。让 AI 生成内容时，可提供 JSON Schema（构建后位于 `dist/pack.schema.json`） 和项目允许的资源类型、场景 ID、可用文件清单及 `data` 字段定义。规范源文件位于 `src/content/pack.schema.json`，新项目中位于 `kit/pack.schema.json`。

## 内容包格式

下列内容可以直接通过校验。

```json
{
  "schemaVersion": 1,
  "id": "project",
  "version": 1,
  "assets": [],
  "scenes": [],
  "data": {}
}
```

| 字段            | 约定                                                     |
| --------------- | -------------------------------------------------------- |
| `schemaVersion` | 内容包格式版本，当前固定为 1                             |
| `id`            | 项目标识，建议与运行时项目 ID 一致                       |
| `version`       | 项目版本，取 JavaScript 正安全整数，与运行时版本保持一致 |
| `assets`        | 资源声明数组，每项包含 `id`、`type` 和 `src`             |
| `scenes`        | 场景声明数组，每项包含 `id`、`assets` 和 `data`          |
| `data`          | 项目自定义 JSON 对象。场景也有独立的 `data` 对象         |

这些字段全部必填。扩展字段放在对应的 `data` 中。框架只读取数据，项目需自行校验自定义字段的业务含义。请使用 `JSON.parse` 读取内容，避免将包内字符串作为脚本或模块地址执行。

资源、场景和项目 ID 以及资源类型可使用英文字母、数字、下划线、点和短横线，首字符限字母、数字或下划线。资源 ID 和场景 ID 分别唯一。场景的 `assets` 是资源 ID 数组，同一场景内不可重复引用。多个场景可共享同一资源。

`src` 使用包目录下的相对文件路径，如 `data/strings.json`。用正斜线分隔目录，各段只允许英文字母、数字、下划线、点和短横线，不能以点开头。绝对路径、URL、反斜线、空路径段、编码转义、查询参数和片段会被拒绝。项目负责固定加载基准目录、限制可读文件范围并检查资源是否存在。校验本身不发起网络或文件请求。

## 校验与加载

`validatePack(pack)` 成功时原样返回输入，失败时抛出带字段位置的 `TypeError`。例如 `$.scenes[0].assets[1]: Unknown asset: title` 表示第一个场景引用的第二个资源未声明。JSON Schema 可用于生成和编辑，运行时校验还会检查 ID 唯一性和跨表引用。

下面的片段可放在新项目根目录的 ES 模块中。加载器由项目按类型显式注册。示例使用宿主提供的文件读取函数。

```js
import { validatePack, createAssetStore } from './kit/content.js'

export function prepareContent(jsonText, readText) {
  const pack = validatePack(JSON.parse(jsonText))
  const store = createAssetStore(pack, {
    text: { load: (asset) => readText(asset.src) },
  })
  return { pack, store }
}

export async function withAsset(store, id, consume) {
  const value = await store.acquire(id)
  try {
    return await consume(value)
  } finally {
    store.release(id)
  }
}
```

- `createAssetStore(pack, loaders)` 会校验内容包并保存资源声明的只读副本。不同仓库之间不共享缓存。
- `await store.acquire(id)` 调用对应类型的 `load(asset)`，得到资源值。同一仓库内对同一 ID 的并发请求只加载一次。每次成功获取都需要对应一次 `release(id)`。加载失败时所有等待者收到错误，失败记录自动清除，可再次调用 `acquire` 重试。
- `store.release(id)` 在最后一个使用者释放后移出缓存，并调用加载器可选的同步 `dispose(value)`。此后再次获取会重新加载。
- `store.dispose()` 用于关闭整个仓库，可重复调用。它释放现有资源，拒绝新请求。加载中的请求可能继续执行，迟到的结果会被释放，等待者收到错误。若有多个清理回调抛错，仓库仍会尝试全部清理并抛出 `AggregateError`。

使用 `scenes({ pack, loaders, factories })` 时，场景管理器负责这些配对操作。场景工厂用 `ctx.asset(id)` 读取本场景声明的资源。离开场景时由管理器释放引用，场景代码不要自行销毁共享资源。
