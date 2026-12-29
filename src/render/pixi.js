import { WebGLRenderer, Container } from 'pixi.js'
export { Sprite, Graphics, Container, Texture, Text, AnimatedSprite } from 'pixi.js'

// Renderer only. No Application, shared ticker or extra requestAnimationFrame loop.
export async function createView({
  canvas,
  autoResize = true,
  maxPixelRatio = 2,
  rendererOptions = {},
} = {}) {
  if (!canvas) throw new TypeError('Expected a canvas')
  if (!Number.isFinite(maxPixelRatio) || maxPixelRatio <= 0)
    throw new RangeError('Invalid maxPixelRatio')
  const host = canvas.ownerDocument?.defaultView ?? globalThis
  const stage = new Container()
  const renderer = new WebGLRenderer()
  let disposed = false,
    observer,
    width = 0,
    height = 0,
    dpr = 0
  function resize(w = canvas.clientWidth, h = canvas.clientHeight) {
    if (disposed || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false
    const ratio = Math.min(maxPixelRatio, host.devicePixelRatio || 1)
    if (w === width && h === height && ratio === dpr) return false
    renderer.resize(w, h, ratio)
    width = w
    height = h
    dpr = ratio
    return true
  }
  const measure = () => resize()
  function dispose() {
    if (disposed) return
    disposed = true
    observer?.disconnect()
    if (autoResize) host.removeEventListener?.('resize', measure)
    stage.removeChildren()
    stage.destroy()
    renderer.destroy(false)
  }
  try {
    await renderer.init({
      ...rendererOptions,
      canvas,
      width: 1,
      height: 1,
      resolution: 1,
      autoDensity: false,
    })
    measure()
    if (autoResize) {
      host.addEventListener?.('resize', measure)
      if (host.ResizeObserver) {
        observer = new host.ResizeObserver(measure)
        observer.observe(canvas)
      }
    }
  } catch (error) {
    try {
      dispose()
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], 'Pixi initialization failed')
    }
    throw error
  }
  return {
    canvas,
    stage,
    renderer,
    get width() {
      return width
    },
    get height() {
      return height
    },
    resize,
    dispose,
    render() {
      if (!disposed) renderer.render({ container: stage })
    },
  }
}
