import { chromium } from 'playwright'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { scaffold, engines } from '../tools/create.mjs'

const temp = mkdtempSync(join(tmpdir(), 'kit-browser-'))
const graph = JSON.parse(readFileSync(new URL('../dist/graph.json', import.meta.url)))
const files = new Map()
const server = createServer((req, res) => {
  const file = files.get(req.url)
  if (!file) return res.writeHead(404).end()
  res.setHeader(
    'Content-Type',
    file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : 'application/json',
  )
  res.end(readFileSync(file))
})
let browser
try {
  const presets = {
    ...Object.fromEntries(Object.keys(engines).map((id) => [id, { mode: id }])),
    mixed: { mode: 'all', with: 'all', orientation: 'portrait' },
  }
  for (const [name, preset] of Object.entries(presets)) {
    const root = scaffold(join(temp, name), 'blank', preset)
    for (const file of readdirSync(root, { recursive: true })) {
      if (/\.(js|json|html)$/.test(file)) files.set('/' + name + '/' + file, join(root, file))
    }
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({
    channel: 'chromium',
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [],
  })
  for (const mobile of [false, true]) {
    for (const [name, preset] of Object.entries(presets)) {
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 800, height: 480 },
        deviceScaleFactor: mobile ? 3 : 1,
        isMobile: mobile,
        hasTouch: mobile,
      })
      const errors = [],
        requests = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('requestfailed', (req) => errors.push(req.url()))
      page.on('response', (res) => {
        if (res.status() >= 400) errors.push(res.url())
      })
      page.on('request', (req) => requests.push(new URL(req.url()).pathname))
      await page.goto(base + '/' + name + '/index.html')
      await page.evaluate(async () => {
        const { app } = await import('./main.js')
        window.app = app
      })
      await page.waitForFunction(() => window.app.runtime.frame >= 1, null, { timeout: 6000 })
      const initial = preset.mode === 'all' ? '2d' : preset.mode
      // Verify actual requests, including anonymous shared chunks. A code-split file still counts.
      const allowed = new Set(
        ['core', 'content', 'render', engines[initial]].flatMap((id) => graph[id].files),
      )
      for (const req of requests.filter((r) => r.includes('/kit/'))) {
        assert.ok(allowed.has(req.split('/kit/')[1]), 'Unexpected initial request: ' + req)
      }
      const result = await page.evaluate(
        async ({ mobile, initial }) => {
          const { runtime, display } = window.app
          if (display.mode !== initial) throw new Error('unexpected mode')
          runtime.pause()
          const view = display.view,
            canvas = view.canvas,
            api = display.module
          const ratio = mobile ? 2 : 1
          if (
            canvas.width !== canvas.clientWidth * ratio ||
            canvas.height !== canvas.clientHeight * ratio
          )
            throw new Error(
              'DPR ' +
                initial +
                ': ' +
                canvas.width +
                ' x ' +
                canvas.height +
                ' vs ' +
                canvas.clientWidth +
                ' x ' +
                canvas.clientHeight,
            )
          function pixel(gl, x, y) {
            const out = new Uint8Array(4)
            gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
            if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL read failed')
            return [...out]
          }
          if (initial === '2d' || initial === '2.5d') {
            view.setViewport({ offsetX: 100, offsetY: 60 })
            const iso = initial === '2.5d'
            const p = view.project(1, 1)
            const back = view.unproject(p.x, p.y)
            if (back.x !== 1 || back.y !== 1 || p.x !== (iso ? 100 : 101) || p.y !== (iso ? 92 : 61))
              throw new Error('Projection mismatch')
            const paint = (color) => (ctx) => {
              ctx.fillStyle = color
              ctx.fillRect(-8, -8, 16, 16)
            }
            view.add({ x: 1, y: 1, layer: iso ? 0 : 1, draw: paint('#ff0000') })
            // Reverse registration. The first node wins because of its depth or explicit layer.
            view.add({ x: iso ? 0 : 1, y: iso ? 0 : 1, z: iso ? -1 : 0, draw: paint('#0000ff') })
            view.render()
            return [...canvas.getContext('2d').getImageData(p.x * ratio, p.y * ratio, 1, 1).data]
          }
          if (initial === '2d-pixi') {
            const shape = new api.Graphics().rect(0, 0, 80, 80).fill(0xff0000)
            view.stage.addChild(shape)
            view.render()
            const data = pixel(view.renderer.gl, 10, canvas.height - 10)
            shape.destroy()
            return data
          }
          const mesh = new api.Mesh(
            new api.BoxGeometry(),
            new api.MeshBasicMaterial({ color: 0xff0000 }),
          )
          view.scene.add(mesh)
          view.render()
          const p = view.worldToScreen(mesh.position)
          if (!p?.visible || !view.screenToPlane(p.x, p.y)) throw new Error('Projection failed')
          const data = pixel(
            view.renderer.getContext(),
            Math.floor(canvas.width / 2),
            Math.floor(canvas.height / 2),
          )
          view.scene.remove(mesh)
          mesh.geometry.dispose()
          mesh.material.dispose()
          return data
        },
        { mobile, initial },
      )
      assert.ok(
        result[0] > 220 && result[1] < 40 && result[2] < 40 && result[3] > 220,
        name + ' pixel was ' + result,
      )
      if (name === 'mixed') {
        await page.evaluate(async () => {
          const { display } = window.app
          const host = document.querySelector('#surface')
          if (Math.abs(host.clientWidth / host.clientHeight - 9 / 16) > 0.01)
            throw new Error('portrait layout')
          const first = display.view
          try {
            await display.show('3d', { maxPixelRatio: 0 })
            throw new Error('Bad options accepted')
          } catch (e) {
            if (!/maxPixelRatio/.test(e.message)) throw e
          }
          if (display.view !== first) throw new Error('lost previous view')
          let Mesh
          for (const mode of ['2.5d', '3d', '2.5d-ortho', '2d-pixi', '2d']) {
            await display.show(mode)
            if (mode === '3d') Mesh = display.module.Mesh
            if (mode === '2.5d-ortho' && Mesh !== display.module.Mesh)
              throw new Error('Duplicate Three.js')
            if (host.querySelectorAll('canvas').length !== 1 || display.mode !== mode)
              throw new Error('view switch')
            display.render()
          }
          if (first.canvas.isConnected) throw new Error('old canvas retained')
          const { createLayers } = await import('./kit/ui.js')
          const { createInput } = await import('./kit/input.js')
          const input = createInput({
            target: display.view.canvas,
            actionAt: (x) => (x > 10 ? 'select' : undefined),
          })
          const layers = createLayers({ host, lockInput: input.lock })
          const close = layers.push(document.createElement('div'), { modal: true })
          window.probe = { input, layers, close }
        })
        if (!mobile) {
          await page.keyboard.press('ArrowRight')
          assert.equal(await page.evaluate(() => window.probe.input.consume('right')), false)
        }
        await page.evaluate(() => window.probe.close())
        if (mobile) {
          await page.locator('canvas').tap({ position: { x: 70, y: 60 } })
          assert.equal(await page.evaluate(() => window.probe.input.consume('select')), true)
        } else {
          await page.keyboard.press('ArrowRight')
          assert.equal(await page.evaluate(() => window.probe.input.consume('right')), true)
        }
        await page.evaluate(() => {
          window.probe.input.dispose()
          window.probe.layers.dispose()
        })
      }
      await page.setViewportSize(mobile ? { width: 844, height: 390 } : { width: 550, height: 640 })
      await page.waitForFunction(
        (ratio) => {
          const el = document.querySelector('canvas')
          return (
            el.width === el.clientWidth * ratio && el.height === el.clientHeight * ratio && el.height > 0
          )
        },
        mobile ? 2 : 1,
        { timeout: 4000 },
      )
      await page.evaluate(async () => {
        const { createApp } = await import('./app.js')
        const config = await (await fetch('./content.json')).json()
        const opts = { saves: { storage: localStorage } }
        const a = createApp(config, opts)
        a.runtime.start()
        a.runtime.advance(0.05)
        const snap = a.saves.save()
        a.dispose()
        const b = createApp(config, opts)
        if (!b.saves.load() || b.runtime.frame !== snap.frame) throw new Error('save round trip failed')
        b.saves.remove()
        b.dispose()
        window.app.dispose()
        if (document.querySelector('canvas')) throw new Error('canvas leak')
      })
      assert.deepEqual(errors, [])
      console.log(
        mobile ? 'Touch' : 'Desktop',
        name,
        'pixel',
        result.join(','),
        'resize and disposal OK',
      )
      await page.close()
    }
  }
} finally {
  await browser?.close()
  server.close()
  rmSync(temp, { recursive: true, force: true })
}
