# 输入锁和手势

`createInput` 沿用[键盘、动作映射与拖动接口](h5.md#输入)。在空工程中导入 `./kit/input.js`，npm 项目使用 `@local/mini-game-kit/input`。

## 独立锁定输入

```js
import { createInput } from './kit/input.js'

const input = createInput({ target: canvas })
const unlockA = input.lock()
const unlockB = input.lock()
unlockA() // B 仍持有锁
unlockB() // 手动暂停也已解除时，恢复接收新输入
```

每次 `lock()` 清空按键、按下标记、拖动和待识别手势，返回独立的解锁函数。首次解锁返回 `true`，重复调用返回 `false`。解锁顺序任意，已按住的键或手指需要重新按下。

`suspend()` 和 `resume()` 只控制手动暂停。锁定期间调用 `resume()` 仍会阻止输入，手动暂停期间解除最后一个锁也不会恢复输入。输入锁不会暂停运行时。使用界面图层时，将 `lockInput: input.lock` 传给 `createLayers`，即可在有模态层时自动锁定。退出时调用 `input.dispose()` 注销监听、释放捕获并使旧解锁函数失效。

## 按需开启手势

```js
const input = createInput({
  target: canvas,
  tapSlop: 10,
  swipeDistance: 32,
  longPressMs: 500,
  onGesture(event) {
    if (event.type === 'swipe') console.log(event.direction)
    else console.log(event.type, event.pointerId, event.x, event.y)
  },
})
```

省略 `onGesture` 时不开启识别，也不创建长按计时器。示例使用默认阈值。距离按 CSS 像素计算，`tapSlop` 至少为零，`swipeDistance` 必须大于它。正数 `longPressMs` 使用宿主毫秒时间。要随着运行时暂停手势，可将 `input.suspend` 和 `input.resume` 分别绑定到 `runtime:paused` 和 `runtime:resumed`。

| `event.type` | 触发条件 |
| --- | --- |
| `tap` | 在长按触发前松开，期间未离开起点容差范围 |
| `longpress` | 在容差内按住至计时器触发，立即通知，松开时不再通知 |
| `swipe` | 松开时距起点至少 `swipeDistance`，按位移较大的轴给出 `direction`，取值为 `left`、`right`、`up` 或 `down` |
| `cancel` | 离开容差但松开距离不足，或待识别的指针被取消、失去捕获、失焦、页面隐藏、输入清空、暂停、锁定或销毁 |

每根指针独立识别，每次按下最多报告一次结果。`pointerId` 标识指针，`x/y` 为按下时相对目标左上角的坐标，`dx/dy` 为相对起点的位移，向右、向下为正。`action` 保留按下时 `actionAt` 返回的动作名。返回 `false` 的位置会被忽略。启用手势后，只有首根进入拖动的指针控制方向轴，其他指针照常识别手势。若项目已经用 `consume` 处理动作，可在手势回调里跳过带 `action` 的事件，避免重复响应。
