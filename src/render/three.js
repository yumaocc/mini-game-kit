import { PerspectiveCamera } from 'three'
import { createWebGLView } from './three-view.js'

export * from './three-objects.js'

export function createView({ camera, ...options } = {}) {
  if (camera === undefined) {
    camera = new PerspectiveCamera(50, 1, 0.1, 1000)
    camera.position.set(0, 5, 10)
    camera.lookAt(0, 0, 0)
  }
  if (!camera?.isPerspectiveCamera) throw new TypeError('Expected a perspective camera')
  return createWebGLView({ ...options, camera })
}
