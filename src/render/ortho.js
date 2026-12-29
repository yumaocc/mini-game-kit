import { OrthographicCamera } from 'three'
import { createWebGLView } from './three-view.js'

export * from './three-objects.js'

export function createView({
  camera,
  viewHeight = camera === undefined ? 10 : undefined,
  ...options
} = {}) {
  if (viewHeight !== undefined && (!Number.isFinite(viewHeight) || viewHeight <= 0))
    throw new RangeError('Invalid viewHeight')
  if (camera === undefined) {
    const half = viewHeight / 2
    camera = new OrthographicCamera(-half, half, half, -half, 0.1, 1000)
    camera.position.set(10, 10, 10)
    camera.lookAt(0, 0, 0)
  }
  if (!camera?.isOrthographicCamera) throw new TypeError('Expected an orthographic camera')
  // Omit viewHeight to leave the frustum of a borrowed camera under host control.
  return createWebGLView({ ...options, camera }, viewHeight)
}
