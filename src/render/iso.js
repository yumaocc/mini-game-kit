import { createDrawingView, positive } from './canvas-base.js'

export function createIsoView(options = {}) {
  const { tileWidth = 64, tileHeight = 32, elevation = 32 } = options
  const halfWidth = positive(tileWidth, 'tileWidth') / 2
  const halfHeight = positive(tileHeight, 'tileHeight') / 2
  positive(elevation, 'elevation')

  function project(x, y, z, out) {
    out.x = (x - y) * halfWidth
    out.y = (x + y) * halfHeight - z * elevation
  }
  // A screen point identifies a line in space. Pick the intersection with the requested z plane.
  function unproject(x, y, z, out) {
    const difference = x / halfWidth
    const sum = (y + z * elevation) / halfHeight
    out.x = (sum + difference) / 2
    out.y = (sum - difference) / 2
  }
  // Sort by ground contact, independent of the sprite's elevation or image dimensions.
  return createDrawingView(options, project, unproject, (x, y) => x + y)
}

export { createIsoView as createView }
