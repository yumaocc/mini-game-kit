// A loader resolves an ES module with createView(options). Keep engine imports at the caller's edge.
// Each new view owns a fresh canvas. Browsers cannot change a canvas from 2D to WebGL in place.
export function createDisplay({
  host,
  loaders = {},
  onCleanupError = (error) => console.error(error),
} = {}) {
  if (!host?.ownerDocument?.createElement || !host.appendChild)
    throw new TypeError('A display needs a DOM host')
  const registry = new Map(Object.entries(loaders))
  let live = null,
    serial = 0,
    disposed = false

  function retire(record) {
    if (!record) return
    try {
      record.view?.dispose?.()
    } catch (error) {
      onCleanupError(error)
    } finally {
      record.canvas.remove()
    }
  }
  async function show(mode, options = {}) {
    if (disposed) throw new Error('Display disposed')
    const load = registry.get(mode)
    if (typeof load !== 'function') throw new RangeError('Renderer not included: ' + mode)
    const ticket = ++serial
    let module
    try {
      module = await load()
    } catch (error) {
      if (ticket !== serial) return null
      throw error
    }
    if (ticket !== serial) return null
    if (typeof module?.createView !== 'function') throw new TypeError('Invalid renderer: ' + mode)
    const canvas = host.ownerDocument.createElement('canvas')
    canvas.style.cssText = 'display:block;width:100%;height:100%;'
    const candidate = { mode, canvas, module }
    try {
      candidate.view = await module.createView({ releaseContext: true, ...options, canvas })
      if (ticket !== serial) {
        retire(candidate)
        return null
      }
      const view = candidate.view
      for (const hook of ['render', 'resize', 'dispose']) {
        if (typeof view?.[hook] !== 'function') throw new TypeError('Missing view method: ' + hook)
      }
      // Preflight while detached so failed initialization leaves the previous canvas untouched.
      if (host.clientWidth > 0 && host.clientHeight > 0) view.resize(host.clientWidth, host.clientHeight)
      if (ticket !== serial) {
        retire(candidate)
        return null
      }
      host.appendChild(canvas)
    } catch (error) {
      retire(candidate)
      if (ticket !== serial) return null
      throw error
    }
    const old = live
    live = candidate
    retire(old)
    return candidate.view
  }
  function close() {
    ++serial
    const old = live
    live = null
    retire(old)
  }
  return {
    modes: Object.freeze([...registry.keys()]),
    get mode() {
      return live?.mode ?? null
    },
    get view() {
      return live?.view ?? null
    },
    get module() {
      return live?.module ?? null
    },
    show,
    close,
    resize: (...args) => live?.view.resize(...args),
    render: () => live?.view.render(),
    dispose() {
      if (!disposed) {
        disposed = true
        close()
      }
    },
  }
}

// Registered last, the display draws after project plugins update the active view.
export function displayPlugin(options) {
  return {
    id: 'display',
    setup() {
      const display = createDisplay(options)
      return { api: display, render: display.render, dispose: display.dispose }
    },
  }
}
