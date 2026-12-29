import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import * as ortho from '../src/render/ortho.js'
import * as three from '../src/render/three.js'

function surface(clientWidth = 320, clientHeight = 160) {
  const host = Object.assign(new EventTarget(), {
    devicePixelRatio: 3,
    requestAnimationFrame: () => assert.fail('Unexpected frame loop'),
  })
  const canvas = { ownerDocument: { defaultView: host }, clientWidth, clientHeight }
  const sizes = []
  const draws = []
  const renderer = {
    setDrawingBufferSize: (...args) => sizes.push(args),
    render: (...args) => draws.push(args),
    dispose: () => assert.fail('Borrowed renderer disposed'),
  }
  return { canvas, renderer, host, sizes, draws }
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' should be near ' + expected)
}

function roundTrip(view, point, plane) {
  const screen = view.worldToScreen(point)
  assert.ok(screen.visible)
  const hit = view.screenToPlane(screen.x, screen.y, plane)
  for (const key of ['x', 'y', 'z']) near(hit[key], point[key])
}

test('both views share constructors, project in CSS pixels, and leave the scene with its owner', () => {
  assert.equal(ortho.Mesh, three.Mesh)
  assert.equal(ortho.Vector3, three.Vector3)
  for (const mode of [three, ortho]) {
    const { canvas, renderer, sizes, draws, host } = surface()
    const scene = new three.Scene()
    const mesh = new mode.Mesh(new mode.BoxGeometry(), new mode.MeshBasicMaterial())
    mesh.geometry.addEventListener('dispose', () => assert.fail('Borrowed geometry disposed'))
    scene.add(mesh)
    const view = mode.createView({ canvas, renderer, scene })
    assert.equal(view.canvas, canvas)
    assert.equal(view.scene, scene)
    assert.equal(view.renderer, renderer)
    assert.deepEqual(draws, [])
    assert.deepEqual(sizes, [[320, 160, 2]])
    for (const [w, h] of [
      [320, 160],
      [200, 400],
    ]) {
      canvas.clientWidth = w
      canvas.clientHeight = h
      host.dispatchEvent(new Event('resize'))
      assert.deepEqual([view.width, view.height], [w, h])
      const center = view.worldToScreen(mesh.position)
      near(center.x, w / 2)
      near(center.y, h / 2)
      assert.ok(center.visible)
      roundTrip(view, { x: 1, y: 0, z: -0.5 })
      roundTrip(
        view,
        new three.Vector3(0.2, 0.5, 1),
        new three.Plane(new three.Vector3(0, 0, 1), -1),
      )
      assert.equal(view.worldToScreen({ x: 200, y: 0, z: 0 }).visible, false)
    }
    assert.deepEqual(sizes, [
      [320, 160, 2],
      [200, 400, 2],
    ])
    view.render()
    assert.deepEqual(draws, [[scene, view.camera]])
    view.dispose()
    view.dispose()
    view.render()
    assert.equal(draws.length, 1)
    assert.equal(view.resize(2, 2), false)
    assert.equal(view.worldToScreen(mesh.position), null)
    assert.equal(view.screenToPlane(100, 200), null)
    assert.deepEqual(scene.children, [mesh])
  }
})

test('orthographic projection is isometric and keeps world height and camera zoom on resize', () => {
  const view = ortho.createView({ ...surface(), viewHeight: 8 })
  const { camera } = view
  assert.ok(camera.isOrthographicCamera)
  assert.deepEqual([camera.left, camera.right, camera.top, camera.bottom], [-8, 8, 4, -4])
  function axisLength(x, y, z) {
    const p = view.worldToScreen({ x, y, z })
    return Math.hypot(p.x - view.width / 2, p.y - view.height / 2)
  }
  const length = axisLength(1, 0, 0)
  near(length, axisLength(0, 1, 0))
  near(length, axisLength(0, 0, 1))
  camera.zoom = 2
  view.resize(80, 160)
  assert.deepEqual([camera.left, camera.right, camera.top, camera.bottom], [-2, 2, 4, -4])
  near(axisLength(1, 0, 0), length * 2)
  roundTrip(view, { x: 0.5, y: 0, z: 0.5 })
  view.dispose()
})

test('perspective handles zero-size startup, parent motion, parallel rays and points behind the camera', () => {
  const { host, canvas, renderer, sizes } = surface(0, 0)
  const camera = new three.PerspectiveCamera(60, 1, 0.1, 20)
  const rig = new three.Group()
  rig.add(camera)
  const view = three.createView({ canvas, renderer, camera, autoResize: false, maxPixelRatio: 1.5 })
  assert.equal(view.worldToScreen({ x: 0, y: 0, z: -1 }), null)
  assert.equal(view.screenToPlane(0, 0), null)
  canvas.clientWidth = 240
  canvas.clientHeight = 80
  host.dispatchEvent(new Event('resize'))
  assert.deepEqual(sizes, [])
  assert.ok(view.resize())
  assert.deepEqual(sizes, [[240, 80, 1.5]])
  assert.equal(camera.aspect, 3)
  assert.equal(view.screenToPlane(120, 40), null)
  rig.position.set(1, 2, 3)
  near(view.worldToScreen({ x: 1, y: 2, z: 0 }).x, 120)
  assert.equal(view.screenToPlane(120, 40), null)
  assert.equal(view.screenToPlane(120, 10), null)
  assert.equal(view.worldToScreen({ x: 1, y: 2, z: 4 }), null)
  assert.equal(view.worldToScreen({ x: 1, y: 2, z: -40 }).visible, false)
  roundTrip(view, { x: 1, y: 0, z: -4 })
  view.dispose()
})

test('legacy H5 keeps its origin and borrowed orthographic bounds remain opt-in', async () => {
  const { createThreeView } = await import('../src/h5/three.js')
  const legacy = createThreeView(surface())
  assert.deepEqual(legacy.camera.position.toArray(), [0, 0, 0])
  legacy.dispose()
  const camera = new three.OrthographicCamera(-2, 4, 3, -5)
  for (const createView of [ortho.createView, createThreeView]) {
    const view = createView({ ...surface(), camera })
    view.resize(100, 400)
    assert.equal(view.camera, camera)
    assert.deepEqual([camera.left, camera.right, camera.top, camera.bottom], [-2, 4, 3, -5])
    view.dispose()
  }
  const managed = ortho.createView({ ...surface(), camera, viewHeight: 4 })
  assert.deepEqual([camera.left, camera.right, camera.top, camera.bottom], [-4, 4, 2, -2])
  managed.dispose()
  assert.throws(() => three.createView({ ...surface(), camera }), /perspective/)
  assert.throws(
    () => ortho.createView({ ...surface(), camera: new three.PerspectiveCamera() }),
    /orthographic/,
  )
  assert.throws(() => ortho.createView({ ...surface(), viewHeight: 0 }), /viewHeight/)
  assert.throws(() => three.createView({ ...surface(), maxPixelRatio: NaN }), /maxPixelRatio/)
})

test('initialization failure removes listeners without closing a borrowed renderer', () => {
  const { canvas, renderer, host, sizes } = surface()
  let disconnected = false
  host.ResizeObserver = class {
    observe() {
      throw new Error('observer failed')
    }
    disconnect() {
      disconnected = true
    }
  }
  assert.throws(() => three.createView({ canvas, renderer }), /observer failed/)
  host.devicePixelRatio = 1
  host.dispatchEvent(new Event('resize'))
  assert.equal(disconnected, true)
  assert.deepEqual(sizes, [[320, 160, 2]])
})

// A GLB 2.0 header plus a single padded JSON chunk, with no external assets or scene nodes.
function emptyGLB() {
  const json = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{}] })
  const size = Math.ceil(Buffer.byteLength(json) / 4) * 4
  const bytes = Buffer.alloc(20 + size, ' ')
  bytes.write('glTF')
  bytes.writeUInt32LE(2, 4)
  bytes.writeUInt32LE(bytes.length, 8)
  bytes.writeUInt32LE(size, 12)
  bytes.write('JSON', 16)
  bytes.write(json, 20)
  return { src: 'data:model/gltf-binary;base64,' + bytes.toString('base64') }
}

test('the default GLB parser loads on first use and can parse a local in-memory GLB', async (t) => {
  const imports = []
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id.endsWith('/GLTFLoader.js') || id.endsWith('/three-objects.js')) imports.push(id)
      return next(id, context)
    },
  })
  t.after(() => hooks.deregister())
  // Three's browser FileLoader emits ProgressEvent, which Node 24 lacks.
  if (!('ProgressEvent' in globalThis)) {
    globalThis.ProgressEvent = Event
    t.after(() => {
      delete globalThis.ProgressEvent
    })
  }
  const { createThreeLoaders } = await import('../src/render/three-assets.js')
  const loaders = createThreeLoaders({ textureLoader: { loadAsync: (url) => url } })
  assert.equal(await loaders.texture.load({ src: 'texture.png' }), 'texture.png')
  const custom = createThreeLoaders({ glbLoader: { loadAsync: (url) => url } })
  assert.equal(await custom.glb.load({ src: 'model.glb' }), 'model.glb')
  const defaults = createThreeLoaders()
  assert.deepEqual(imports, [])
  t.mock.method(three.TextureLoader.prototype, 'loadAsync', async (url) => url)
  assert.equal(await defaults.texture.load({ src: 'normal.png' }), 'normal.png')
  assert.deepEqual(imports, ['./three-objects.js'])
  const model = await loaders.glb.load(emptyGLB())
  assert.ok(model.scene instanceof three.Group)
  assert.deepEqual(imports, ['./three-objects.js', 'three/addons/loaders/GLTFLoader.js'])
  loaders.glb.dispose(model)
})
