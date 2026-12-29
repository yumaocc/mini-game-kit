// Host supplies the actual elements and styling. A modal makes older layers inert.
// Pass input.lock to suspend game controls for as long as any modal is open.
export function createLayers({ host, lockInput } = {}) {
  if (!host?.ownerDocument?.createElement) throw new TypeError('Expected a UI container')
  const doc = host.ownerDocument
  const layers = []
  let disposed = false,
    unlock
  function update() {
    let blocked = false
    for (let i = layers.length - 1; i >= 0; i--) {
      const { wrapper, modal } = layers[i]
      wrapper.inert = blocked
      blocked ||= modal
    }
    if (blocked && !unlock && lockInput) unlock = lockInput()
    if (!blocked && unlock) {
      const fn = unlock
      unlock = null
      fn()
    }
  }
  function push(element, { modal = false } = {}) {
    if (disposed) throw new Error('Layers disposed')
    if (!element || element.parentNode) throw new Error('Expected a detached element')
    const wrapper = doc.createElement('div')
    wrapper.style.cssText =
      'position:absolute;inset:0;isolation:isolate;pointer-events:' + (modal ? 'auto' : 'none')
    if (modal) {
      wrapper.setAttribute('role', 'dialog')
      wrapper.setAttribute('aria-modal', 'true')
      wrapper.tabIndex = -1
    }
    const pointer = element.style.pointerEvents
    if (!pointer) element.style.pointerEvents = 'auto'
    const entry = { modal, wrapper, element, focus: doc.activeElement, close }
    function close() {
      const i = layers.indexOf(entry)
      if (i < 0) return false
      const top = i === layers.length - 1
      layers.splice(i, 1)
      for (const later of layers) if (wrapper.contains(later.focus)) later.focus = entry.focus
      wrapper.remove()
      if (element.parentNode === wrapper) element.remove()
      element.style.pointerEvents = pointer
      update()
      if (top && modal && entry.focus?.isConnected) entry.focus.focus?.({ preventScroll: true })
      return true
    }
    wrapper.appendChild(element)
    host.appendChild(wrapper)
    layers.push(entry)
    try {
      update()
      if (modal) wrapper.focus({ preventScroll: true })
    } catch (error) {
      close()
      throw error
    }
    return close
  }
  function pop() {
    return layers.at(-1)?.close() ?? false
  }
  function clear() {
    while (layers.length) pop()
  }
  return {
    push,
    pop,
    clear,
    get size() {
      return layers.length
    },
    dispose() {
      disposed = true
      clear()
    },
  }
}
