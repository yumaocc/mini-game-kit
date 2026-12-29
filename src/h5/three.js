import { PerspectiveCamera } from 'three'
import { createWebGLView } from '../render/three-view.js'

export { createThreeLoaders } from '../render/three-assets.js'

// Keep the original origin-facing -Z camera and host-managed orthographic bounds.
export function createThreeView({
  camera = new PerspectiveCamera(50, 1, 0.1, 1000),
  ...options
} = {}) {
  return createWebGLView({ ...options, camera })
}
