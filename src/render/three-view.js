import { Plane, Raycaster, Scene, Vector3, WebGLRenderer } from 'three'

function finitePoint(point) {
  return Number.isFinite(point?.x) && Number.isFinite(point.y) && Number.isFinite(point.z)
}

// The caller owns the canvas, injected objects and scene contents. Never start a second RAF loop.
export function createWebGLView(
  {
    canvas,
    scene = new Scene(),
    camera,
    renderer: supplied,
    maxPixelRatio = 2,
    autoResize = true,
    rendererOptions = {},
    releaseContext = false,
  },
  viewHeight,
) {
  if (!canvas) throw new TypeError('Expected a canvas')
  if (!Number.isFinite(maxPixelRatio) || maxPixelRatio <= 0)
    throw new RangeError('Invalid maxPixelRatio')
  const host = canvas.ownerDocument?.defaultView ?? globalThis
  const renderer = supplied ?? new WebGLRenderer({ antialias: true, ...rendererOptions, canvas })
  const caster = new Raycaster()
  const point = new Vector3()
  const ground = new Plane(new Vector3(0, 1, 0), 0)
  let observer,
    disposed = false
  let width = 0,
    height = 0,
    ratio
  function resize(w = canvas.clientWidth, h = canvas.clientHeight) {
    if (disposed || !Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return false
    const dpr = host.devicePixelRatio
    const next = Math.min(maxPixelRatio, Number.isFinite(dpr) && dpr > 0 ? dpr : 1)
    if (w === width && h === height && ratio === next) return false
    // Use logical dimensions so that the canvas CSS layout remains under host control.
    renderer.setDrawingBufferSize(w, h, next)
    if (camera.isPerspectiveCamera) {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    } else if (viewHeight !== undefined) {
      camera.top = viewHeight / 2
      camera.bottom = -camera.top
      camera.right = camera.top * (w / h)
      camera.left = -camera.right
      camera.updateProjectionMatrix()
    }
    width = w
    height = h
    ratio = next
    return true
  }
  function measure() {
    resize()
  }
  function render() {
    if (!disposed) renderer.render(scene, camera)
  }
  // Input and overlays use CSS pixels, independently of the drawing buffer's DPR.
  function worldToScreen(world) {
    if (disposed || !width || !finitePoint(world)) return null
    camera.updateWorldMatrix(true, false)
    point.copy(world).applyMatrix4(camera.matrixWorldInverse)
    if (camera.isPerspectiveCamera && point.z >= 0) return null
    point.applyMatrix4(camera.projectionMatrix)
    if (!finitePoint(point)) return null
    const { x, y, z } = point
    return {
      x: ((1 + x) * width) / 2,
      y: ((1 - y) * height) / 2,
      z,
      visible: Math.abs(x) <= 1 && Math.abs(y) <= 1 && z >= (camera.reversedDepth ? 0 : -1) && z <= 1,
    }
  }
  function screenToPlane(x, y, plane = ground) {
    if (disposed || !width || !Number.isFinite(x) || !Number.isFinite(y)) return null
    if (!plane?.isPlane || !finitePoint(plane.normal) || !Number.isFinite(plane.constant))
      throw new TypeError('Expected a Three.js plane')
    camera.updateWorldMatrix(true, false)
    caster.setFromCamera({ x: (2 * x) / width - 1, y: 1 - (2 * y) / height }, camera)
    // A parallel or coplanar ray does not identify a unique point.
    if (Math.abs(caster.ray.direction.dot(plane.normal)) < 1e-10) return null
    if (!caster.ray.intersectPlane(plane, point) || !finitePoint(point)) return null
    return { x: point.x, y: point.y, z: point.z }
  }
  function dispose() {
    if (disposed) return
    disposed = true
    observer?.disconnect()
    if (autoResize) host.removeEventListener?.('resize', measure)
    if (!supplied) {
      renderer.dispose()
      if (releaseContext && !rendererOptions.context) renderer.forceContextLoss()
    }
  }
  try {
    measure()
    if (autoResize) {
      host.addEventListener?.('resize', measure)
      if (host.ResizeObserver) {
        observer = new host.ResizeObserver(measure)
        observer.observe(canvas)
      }
    }
  } catch (error) {
    dispose()
    throw error
  }
  return {
    canvas,
    scene,
    camera,
    renderer,
    get width() {
      return width
    },
    get height() {
      return height
    },
    resize,
    render,
    worldToScreen,
    screenToPlane,
    dispose,
  }
}
