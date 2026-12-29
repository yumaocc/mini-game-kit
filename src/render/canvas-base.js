function finite(value, name) {
  if (!Number.isFinite(value)) throw new RangeError('Invalid ' + name)
  return value
}

export function positive(value, name) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Invalid ' + name)
  return value
}

function compare(a, b) {
  return a.layer - b.layer || a.depth - b.depth || a.z - b.z || a.order - b.order
}

function sprite(ctx, node) {
  const { image, frame, anchorX = 0, anchorY = 0 } = node
  const sw = frame ? frame.width : image.naturalWidth || image.videoWidth || image.width
  const sh = frame ? frame.height : image.naturalHeight || image.videoHeight || image.height
  const w = positive(node.width ?? sw, 'width')
  const h = positive(node.height ?? sh, 'height')
  const x = -w * finite(anchorX, 'anchorX')
  const y = -h * finite(anchorY, 'anchorY')
  if (frame) {
    ctx.drawImage(
      image,
      finite(frame.x, 'frame.x'),
      finite(frame.y, 'frame.y'),
      positive(sw, 'frame.width'),
      positive(sh, 'frame.height'),
      x,
      y,
      w,
      h,
    )
  } else ctx.drawImage(image, x, y, w, h)
}

function draw(ctx, entry) {
  const node = entry.node
  if (!node || node.visible === false) return
  const { alpha = 1, rotation = 0, scaleX = 1, scaleY = 1 } = node
  if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) throw new RangeError('Invalid alpha')
  finite(scaleX, 'scaleX')
  finite(scaleY, 'scaleY')
  finite(rotation, 'rotation')
  if (!alpha || !scaleX || !scaleY) return
  ctx.save()
  try {
    ctx.translate(entry.x, entry.y)
    if (rotation) ctx.rotate(rotation)
    if (scaleX !== 1 || scaleY !== 1) ctx.scale(scaleX, scaleY)
    ctx.globalAlpha = alpha
    if (node.image) sprite(ctx, node)
    if (node.draw) {
      // The current path is not part of the canvas save/restore stack.
      ctx.beginPath()
      node.draw(ctx, node)
    }
  } finally {
    ctx.restore()
  }
}

export function createDrawingView(options, toPlane, fromPlane, depth) {
  const { canvas, maxPixelRatio = 2, autoResize = true, smoothing = true } = options
  positive(maxPixelRatio, 'maxPixelRatio')
  const nodes = new Map()
  const entries = []
  let width = 0,
    height = 0,
    order = 0,
    dirty = false
  let offsetX = 0,
    offsetY = 0,
    zoom = 1
  let observer,
    disposed = false,
    rendering = false

  function setViewport({ offsetX: x = offsetX, offsetY: y = offsetY, zoom: scale = zoom }) {
    finite(x, 'offsetX')
    finite(y, 'offsetY')
    positive(scale, 'zoom')
    offsetX = x
    offsetY = y
    zoom = scale
  }
  setViewport(options)
  const ctx = canvas?.getContext?.('2d')
  if (!ctx) throw new TypeError('Expected a canvas with a 2D context')
  const host = canvas.ownerDocument?.defaultView ?? globalThis

  function project(x, y, z = 0, out = {}) {
    toPlane(finite(x, 'x'), finite(y, 'y'), finite(z, 'z'), out)
    out.x = offsetX + zoom * out.x
    out.y = offsetY + zoom * out.y
    return out
  }
  function unproject(x, y, z = 0, out = {}) {
    const px = (finite(x, 'x') - offsetX) / zoom
    const py = (finite(y, 'y') - offsetY) / zoom
    fromPlane(px, py, finite(z, 'z'), out)
    return out
  }

  function add(node) {
    if (disposed) throw new Error('View disposed')
    if (!node || typeof node !== 'object' || (!node.image && !node.draw))
      throw new TypeError('Expected an image or draw function')
    if (node.draw != null && typeof node.draw !== 'function')
      throw new TypeError('Expected a draw function')
    if (!nodes.has(node)) {
      nodes.set(node, { node, order: order++ })
      dirty = true
    }
    return node
  }
  function remove(node) {
    const entry = nodes.get(node)
    if (!entry) return false
    entry.node = null
    dirty = true
    return nodes.delete(node)
  }
  function clear() {
    nodes.clear()
    entries.length = 0
    order = 0
    dirty = false
  }

  function prepare() {
    // Retain the sorted records. A moving node only needs a re-sort if it crosses a neighbour.
    if (dirty) {
      entries.length = 0
      for (const entry of nodes.values()) entries.push(entry)
      dirty = false
    }
    let previous,
      unsorted = false
    for (const entry of entries) {
      const { x = 0, y = 0, z = 0, layer = 0 } = entry.node
      entry.layer = finite(layer, 'layer')
      entry.z = depth ? finite(z, 'z') : 0
      toPlane(finite(x, 'x'), finite(y, 'y'), entry.z, entry)
      entry.depth = depth ? depth(x, y) : 0
      if (previous && compare(previous, entry) > 0) unsorted = true
      previous = entry
    }
    if (unsorted) entries.sort(compare)
  }

  function resize(w = canvas.clientWidth, h = canvas.clientHeight) {
    if (disposed || !Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return false
    const dpr = host.devicePixelRatio
    const ratio = Math.min(maxPixelRatio, Number.isFinite(dpr) && dpr > 0 ? dpr : 1)
    const pw = Math.max(1, Math.round(w * ratio))
    const ph = Math.max(1, Math.round(h * ratio))
    if (width === w && height === h && canvas.width === pw && canvas.height === ph) return false
    if (canvas.width !== pw) canvas.width = pw
    if (canvas.height !== ph) canvas.height = ph
    width = w
    height = h
    return true
  }
  function measure() {
    resize()
  }
  function render() {
    if (disposed || !width || !height) return
    if (rendering) throw new Error('Cannot nest render calls')
    rendering = true
    ctx.save()
    try {
      prepare()
      const sx = canvas.width / width,
        sy = canvas.height / height
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(sx * zoom, 0, 0, sy * zoom, sx * offsetX, sy * offsetY)
      ctx.imageSmoothingEnabled = smoothing
      for (const entry of entries) draw(ctx, entry)
    } finally {
      rendering = false
      ctx.beginPath()
      ctx.restore()
    }
  }
  function dispose() {
    if (disposed) return
    disposed = true
    clear()
    observer?.disconnect()
    if (autoResize) host.removeEventListener?.('resize', measure)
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
    get width() {
      return width
    },
    get height() {
      return height
    },
    add,
    remove,
    clear,
    setViewport,
    project,
    unproject,
    resize,
    render,
    dispose,
  }
}
