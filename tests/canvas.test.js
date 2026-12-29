import test from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { createView as planar, createCanvasView } from '../src/render/canvas.js'
import { createView as iso, createIsoView } from '../src/render/iso.js'

function fixture() {
  const calls = [],
    stack = []
  const ctx = {
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    save() {
      stack.push([this.globalAlpha, this.imageSmoothingEnabled])
    },
    restore() {
      const [alpha, smoothing] = stack.pop()
      this.globalAlpha = alpha
      this.imageSmoothingEnabled = smoothing
    },
  }
  for (const name of [
    'beginPath',
    'setTransform',
    'clearRect',
    'translate',
    'scale',
    'rotate',
    'drawImage',
  ])
    ctx[name] = (...args) => calls.push([name, ...args])
  const host = Object.assign(new EventTarget(), {
    devicePixelRatio: 3,
    ResizeObserver: class {
      constructor(measure) {
        host.measure = measure
      }
      observe(target) {
        host.target = target
      }
      disconnect() {
        host.disconnects++
      }
    },
    disconnects: 0,
  })
  const canvas = {
    getContext: (type) => (type === '2d' ? ctx : null),
    clientWidth: 101,
    clientHeight: 45,
    ownerDocument: { defaultView: host },
    style: Object.freeze({ width: '100%', height: '100%' }),
  }
  return { host, canvas, calls, stack, ctx }
}

test('canvas entries are synchronous, use CSS dimensions and detach both observers', () => {
  assert.equal(planar, createCanvasView)
  assert.equal(iso, createIsoView)
  for (const create of [planar, iso]) {
    const { host, canvas, calls } = fixture()
    const view = create({ canvas })
    assert.equal(view.canvas, canvas)
    assert.equal(host.target, canvas)
    assert.equal(getEventListeners(host, 'resize').length, 1)
    assert.deepEqual([view.width, view.height, canvas.width, canvas.height], [101, 45, 202, 90])
    assert.equal(view.resize(), false)
    assert.equal(view.resize(0, 45), false)
    host.devicePixelRatio = 1.5
    host.dispatchEvent(new Event('resize'))
    assert.deepEqual([canvas.width, canvas.height], [152, 68])
    view.render()
    assert.deepEqual(calls[1], ['clearRect', 0, 0, 152, 68])
    assert.deepEqual(calls[2], ['setTransform', 152 / 101, 0, 0, 68 / 45, 0, 0])
    canvas.clientWidth = 256
    host.measure()
    assert.equal(canvas.width, 384)
    const count = calls.length
    view.dispose()
    view.dispose()
    canvas.clientWidth = 360
    host.measure()
    assert.equal(canvas.width, 384)
    assert.equal(getEventListeners(host, 'resize').length, 0)
    assert.equal(host.disconnects, 1)
    assert.equal(view.resize(4, 4), false)
    view.render()
    assert.equal(calls.length, count)
    assert.throws(() => view.add({ draw() {} }), /disposed/)
  }
})

test('manual sizing handles an initially hidden canvas and setup failure releases listeners', () => {
  const { canvas, host, calls } = fixture()
  canvas.clientWidth = 0
  const view = planar({ canvas, autoResize: false, maxPixelRatio: 1 })
  assert.equal(getEventListeners(host, 'resize').length, 0)
  assert.equal(host.target, undefined)
  view.render()
  assert.equal(calls.length, 0)
  assert.equal(view.resize(240, 160), true)
  assert.deepEqual([canvas.width, canvas.height], [240, 160])
  view.dispose()
  host.ResizeObserver.prototype.observe = () => {
    throw new Error('failed to observe')
  }
  assert.throws(() => planar({ canvas }), /failed to observe/)
  assert.equal(getEventListeners(host, 'resize').length, 0)
  assert.equal(host.disconnects, 1)
})

test('2D maps to logical pixels, draws an atlas frame then a local callback, and borrows images', () => {
  const { canvas, calls, stack, ctx } = fixture()
  const view = planar({ canvas, zoom: 2, offsetX: 10, offsetY: -8, smoothing: false })
  const image = { width: 256, height: 128, close: () => assert.fail('image ownership') }
  const node = view.add({
    image,
    x: 2,
    y: 5,
    frame: { x: 16, y: 24, width: 32, height: 16 },
    width: 64,
    height: 32,
    anchorX: 0.5,
    anchorY: 1,
    scaleX: -1,
    scaleY: 3,
    rotation: 0.5,
    alpha: 0.4,
    draw(context, entry) {
      assert.equal(context, ctx)
      assert.equal(entry, node)
      assert.equal(context.globalAlpha, 0.4)
      assert.equal(context.imageSmoothingEnabled, false)
      assert.deepEqual(calls.at(-1), ['beginPath'])
    },
  })
  assert.equal(view.add(node), node)
  view.add({ image, anchorX: 1, anchorY: 1 })
  assert.deepEqual(view.project(2, 5), { x: 14, y: 2 })
  assert.deepEqual(view.unproject(14, 2), { x: 2, y: 5 })
  view.render()
  assert.deepEqual(calls.slice(2, 7), [
    ['setTransform', 4, 0, 0, 4, 20, -16],
    ['translate', 2, 5],
    ['rotate', 0.5],
    ['scale', -1, 3],
    ['drawImage', image, 16, 24, 32, 16, -32, -32, 64, 32],
  ])
  assert.equal(calls.filter(([name]) => name === 'drawImage').length, 2)
  assert.deepEqual(calls.at(-2), ['drawImage', image, -256, -128, 256, 128])
  assert.equal(stack.length, 0)
  assert.equal(ctx.globalAlpha, 1)
  assert.equal(ctx.imageSmoothingEnabled, true)
  view.setViewport({ zoom: 0.5 })
  assert.deepEqual(view.project(2, 5), { x: 11, y: -5.5 })
  view.dispose()
})

test('isometric inverse picks a known height and reuses output across zoom and offsets', () => {
  const { canvas, calls } = fixture()
  const view = iso({
    canvas,
    tileWidth: 80,
    tileHeight: 40,
    elevation: 12,
    offsetX: 140,
    offsetY: -4,
    zoom: 0.5,
  })
  const out = {}
  assert.equal(view.project(3, 1, 2, out), out)
  assert.deepEqual(out, { x: 180, y: 24 })
  assert.equal(view.unproject(out.x, out.y, 2, out), out)
  assert.deepEqual(out, { x: 3, y: 1 })
  const ground = view.unproject(180, 24)
  assert.ok(Math.abs(ground.x - 2.4) < 1e-10 && Math.abs(ground.y - 0.4) < 1e-10)
  view.add({ x: 3, y: 1, z: 2, draw() {} })
  view.render()
  assert.deepEqual(calls[3], ['translate', 80, 56])
  for (const zoom of [0.1, 1, 2.8]) {
    view.setViewport({ zoom, offsetY: 17 })
    for (const z of [-1, 0, 4.5]) {
      view.project(-5.75, 7, z, out)
      view.unproject(out.x, out.y, z, out)
      assert.ok(Math.abs(out.x + 5.75) < 1e-10 && Math.abs(out.y - 7) < 1e-10)
    }
  }
  view.dispose()
})

test('isometric ordering uses layer, ground depth, elevation, then original insertion order', () => {
  const view = iso(fixture())
  const seen = []
  function check(...expected) {
    seen.length = 0
    view.render()
    assert.deepEqual(seen, expected)
  }
  const front = view.add({ x: 3, y: 1, z: 2, draw: () => seen.push('a') })
  const back = view.add({ x: 1, y: 1, z: 0, draw: () => seen.push('b') })
  const top = view.add({ layer: 1, x: -1, draw: () => seen.push('c') })
  const same = view.add({ x: 2, y: 2, z: 1, draw: () => seen.push('d') })
  check('b', 'd', 'a', 'c')
  front.z = 1
  check('b', 'a', 'd', 'c')
  back.y = 9
  top.visible = false
  check('a', 'd', 'b')
  top.visible = true
  top.layer = -1
  same.alpha = 0
  check('c', 'a', 'b')
  assert.equal(view.remove(front), true)
  assert.equal(view.remove(front), false)
  check('c', 'b')
  view.clear()
  check()
  view.dispose()
})

test('2D uses layer alone, recovers after a throwing callback, and tolerates removal while drawing', () => {
  const { canvas, stack } = fixture()
  const view = planar({ canvas })
  const seen = []
  const first = view.add({
    y: 55,
    z: 30,
    draw() {
      throw new Error('draw failure')
    },
  })
  const second = view.add({ y: -50, z: -30, draw: () => seen.push(2) })
  const third = view.add({ layer: -1, draw: () => seen.push(3) })
  assert.throws(view.render, /draw failure/)
  assert.equal(stack.length, 0)
  first.draw = () => seen.push(1)
  view.render()
  assert.deepEqual(seen, [3, 3, 1, 2])
  third.draw = () => view.remove(second)
  view.render()
  assert.deepEqual(seen, [3, 3, 1, 2, 1])
  view.dispose()
})

test('invalid projections, viewports and image dimensions are rejected without changing prior state', () => {
  const { canvas, host, stack } = fixture()
  assert.throws(() => planar(), /canvas/)
  for (const key of ['tileWidth', 'tileHeight', 'elevation', 'zoom', 'maxPixelRatio']) {
    assert.throws(() => iso({ canvas, [key]: 0 }), new RegExp(key))
  }
  assert.equal(getEventListeners(host, 'resize').length, 0)
  const view = iso({ canvas })
  assert.throws(() => view.add({}), /draw/)
  assert.throws(() => view.setViewport({ offsetX: 12, zoom: Infinity }), /zoom/)
  assert.deepEqual(view.project(1, 1), { x: 0, y: 32 })
  assert.throws(() => view.unproject(NaN, 0), /Invalid x/)
  view.add({ image: { width: 1, height: 1 }, width: -1 })
  assert.throws(view.render, /width/)
  assert.equal(stack.length, 0)
  view.dispose()
})
