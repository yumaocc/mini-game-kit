import { createDrawingView } from './canvas-base.js'

function planar(x, y, z, out) {
  out.x = x
  out.y = y
}

export function createCanvasView(options = {}) {
  return createDrawingView(options, planar, planar)
}

export { createCanvasView as createView }
