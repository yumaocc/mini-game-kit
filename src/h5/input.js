const arrows = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
}

// Only one pointer drives the drag axis. Gesture tracking is independent per pointer.
// Track physical sources separately so one release cannot cancel another held source.
export function createInput({
  target,
  keyboard,
  bindings = { accept: ['Space', 'Enter'] },
  actionAt = () => undefined,
  radius = 64,
  preventDefault = true,
  onGesture,
  tapSlop = 10,
  swipeDistance = 32,
  longPressMs = 500,
} = {}) {
  if (!target?.addEventListener) throw new TypeError('Expected an input target')
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('Invalid pointer radius')
  if (onGesture !== undefined) {
    if (typeof onGesture !== 'function') throw new TypeError('Expected gesture callback')
    if (
      ![tapSlop, swipeDistance, longPressMs].every(Number.isFinite) ||
      tapSlop < 0 ||
      swipeDistance <= tapSlop ||
      longPressMs <= 0 ||
      longPressMs > 2147483647
    )
      throw new RangeError('Invalid gesture thresholds')
  }
  const doc = target.ownerDocument ?? globalThis.document
  const host = doc?.defaultView ?? globalThis.window ?? target
  if (keyboard === undefined) keyboard = host
  const actions = new Map()
  for (const [name, codes] of Object.entries({ ...arrows, ...bindings })) {
    if (!name || !Array.isArray(codes))
      throw new TypeError('Expected an array of key codes per action')
    for (const code of codes) {
      if (!code || typeof code !== 'string' || actions.has(code))
        throw new TypeError('Invalid or duplicate key code: ' + code)
      actions.set(code, name)
    }
  }
  const keys = new Map(),
    pointers = new Map(),
    edges = new Set(),
    locks = new Set(),
    remove = []
  let drag,
    suspended = false,
    disposed = false
  const blocked = () => disposed || suspended || locks.size > 0 || doc?.hidden
  function down(name) {
    for (const action of keys.values()) if (action === name) return true
    for (const pointer of pointers.values())
      if (pointer.action && pointer.action === name) return true
    return false
  }
  function consume(name) {
    return edges.delete(name)
  }
  function axes() {
    const x = Number(down('right')) - Number(down('left')) + (drag?.dx ?? 0)
    const y = Number(down('down')) - Number(down('up')) + (drag?.dy ?? 0)
    const magnitude = Math.max(1, Math.hypot(x, y))
    return { x: x / magnitude, y: y / magnitude }
  }
  function keyDown(event) {
    if (
      blocked() ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.target?.isContentEditable ||
      /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(event.target?.tagName)
    )
      return
    const name = actions.get(event.code)
    if (!name) return
    if (preventDefault) event.preventDefault()
    if (!event.repeat && !keys.has(event.code)) {
      if (!down(name)) edges.add(name)
      keys.set(event.code, name)
    }
  }
  function pointerDown(event) {
    const id = event.pointerId
    if (blocked() || pointers.has(id) || event.button > 0) return
    const rect = target.getBoundingClientRect()
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top
    const action = actionAt(x, y, event)
    if (blocked() || action === false || (!action && drag && !onGesture)) return
    const pointer = { action, x: event.clientX, y: event.clientY, dx: 0, dy: 0 }
    if (!action && !drag) drag = pointer
    else if (action && !down(action)) edges.add(action)
    pointers.set(id, pointer)
    if (onGesture) {
      pointer.gesture = { pointerId: id, action, x, y, dx: 0, dy: 0 }
      pointer.timer = setTimeout(() => {
        if (pointers.get(id) !== pointer || blocked() || pointer.moved) return
        const data = pointer.gesture
        pointer.gesture = null
        onGesture({ type: 'longpress', ...data })
      }, longPressMs)
    }
    if (preventDefault) event.preventDefault()
    // Synthetic events and some embedded browsers do not support pointer capture.
    try {
      target.setPointerCapture?.(id)
    } catch {
      /* host pointerup also releases */
    }
  }
  function updateGesture(pointer, event) {
    const g = pointer.gesture
    if (!g || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return
    g.dx = event.clientX - pointer.x
    g.dy = event.clientY - pointer.y
    if (!pointer.moved && Math.hypot(g.dx, g.dy) > tapSlop) {
      pointer.moved = true
      clearTimeout(pointer.timer)
    }
  }
  function pointerMove(event) {
    const pointer = pointers.get(event.pointerId)
    if (!pointer) return
    if (onGesture) updateGesture(pointer, event)
    if (pointer !== drag) return
    const x = event.clientX - drag.x,
      y = event.clientY - drag.y
    const length = Math.max(radius, Math.hypot(x, y))
    drag.dx = x / length
    drag.dy = y / length
  }
  function forget(id) {
    const pointer = pointers.get(id)
    if (!pointer) return
    if (pointer === drag) drag = undefined
    pointers.delete(id)
    if (onGesture) clearTimeout(pointer.timer)
    if (target.hasPointerCapture?.(id)) target.releasePointerCapture(id)
    return pointer
  }
  function finish(event) {
    const pointer = forget(event.pointerId)
    if (!pointer?.gesture) return
    const g = pointer.gesture
    if (event.type === 'pointerup' && !blocked()) {
      updateGesture(pointer, event)
      if (!pointer.moved) return onGesture({ type: 'tap', ...g })
      if (Math.hypot(g.dx, g.dy) >= swipeDistance) {
        const direction =
          Math.abs(g.dx) >= Math.abs(g.dy)
            ? g.dx > 0
              ? 'right'
              : 'left'
            : g.dy > 0
              ? 'down'
              : 'up'
        return onGesture({ type: 'swipe', ...g, direction })
      }
    }
    onGesture({ type: 'cancel', ...g })
  }
  function release() {
    keys.clear()
    edges.clear()
    // Drop all captures and timers before a cancellation callback can open another UI layer.
    const cancelled = []
    for (const id of pointers.keys()) {
      const gesture = forget(id).gesture
      if (gesture) cancelled.push(gesture)
    }
    for (const data of cancelled) onGesture({ type: 'cancel', ...data })
  }
  function lock() {
    if (disposed) return () => false
    const token = Symbol()
    locks.add(token)
    try {
      release()
    } catch (error) {
      locks.delete(token)
      throw error
    }
    return () => locks.delete(token)
  }
  function suspend() {
    suspended = true
    release()
  }
  function resume() {
    if (!disposed) suspended = false
  }
  function dispose() {
    if (disposed) return
    disposed = true
    locks.clear()
    for (const off of remove) off()
    if (preventDefault && target.style?.touchAction === 'none')
      target.style.touchAction = previousTouch
    release()
  }
  function on(node, type, listener) {
    if (!node) return
    node.addEventListener(type, listener)
    remove.push(() => node.removeEventListener(type, listener))
  }
  const previousTouch = target.style?.touchAction
  if (preventDefault && target.style) target.style.touchAction = 'none'
  on(keyboard, 'keydown', keyDown)
  on(keyboard, 'keyup', (event) => keys.delete(event.code))
  on(target, 'pointerdown', pointerDown)
  on(target, 'pointermove', pointerMove)
  on(target, 'lostpointercapture', finish)
  for (const node of new Set([host, target])) {
    on(node, 'pointerup', finish)
    on(node, 'pointercancel', finish)
    on(node, 'blur', release)
  }
  on(host, 'pagehide', release)
  on(doc, 'visibilitychange', () => {
    if (doc.hidden) release()
  })
  return { axes, down, consume, release, suspend, resume, lock, dispose }
}
