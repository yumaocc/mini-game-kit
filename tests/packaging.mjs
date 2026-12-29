import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { scaffold, engines } from '../tools/create.mjs'

const dir = fs.mkdtempSync(path.join(tmpdir(), 'kit-pack-'))
const graph = JSON.parse(fs.readFileSync(new URL('../dist/graph.json', import.meta.url)))
const packages = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))
try {
  for (const [key, value] of Object.entries(packages.exports)) {
    assert.ok(fs.existsSync(new URL('../' + value, import.meta.url)), key)
  }
  const excluded = ['h5', 'kinema', 'systems', 'overworld']
  for (const mode of ['none', ...Object.keys(engines), '2d,3d', 'all']) {
    const dest = path.join(dir, mode)
    scaffold(dest, 'app', { mode })
    const info = JSON.parse(fs.readFileSync(path.join(dest, 'kit/project.json')))
    const actual = fs
      .readdirSync(path.join(dest, 'kit'), { recursive: true })
      .filter((f) => f.endsWith('.js'))
      .sort()
    const views = mode === 'none' ? [] : mode === 'all' ? Object.keys(engines) : mode.split(',')
    assert.deepEqual(info.modes, views)
    assert.equal(fs.existsSync(path.join(dest, 'index.html')), mode !== 'none')
    const ids = ['core', 'content', ...(views.length ? ['render'] : []), ...views.map((m) => engines[m])]
    const names = [...new Set(ids.flatMap((id) => graph[id].files))].sort()
    assert.deepEqual(actual, names)
    for (const id of excluded) assert.ok(!actual.includes(id + '.js'))
    const libs = new Set(ids.flatMap((id) => graph[id].libraries))
    assert.equal(libs.has('three'), views.includes('3d') || views.includes('2.5d-ortho'))
    assert.equal(libs.has('pixi.js'), views.includes('2d-pixi'))
    assert.throws(() => scaffold(dest, 'other'), /未覆盖/)
    execFileSync(process.execPath, ['check.mjs'], { cwd: dest })
    const size = actual.reduce((n, f) => n + fs.statSync(path.join(dest, 'kit', f)).size, 0)
    console.log(mode, size + ' bytes of JS in kit/', [...libs].join(', '))
  }
  const target = path.join(dir, 'bad')
  for (const opts of [
    { mode: 'custom' },
    { mode: '2d', with: 'three-assets' },
    { mode: '2.5d', with: 'systems' },
    { orientation: 'diagonal' },
  ]) {
    assert.throws(() => scaffold(target, 'app', opts))
    assert.ok(!fs.existsSync(target))
  }
  const lite = scaffold(path.join(dir, 'lite'), 'lite', { mode: '2d', with: 'all' })
  const files = JSON.parse(fs.readFileSync(path.join(lite, 'kit/project.json')))
  assert.ok(!files.files.some((f) => ['three-assets.js', 'h5.js', 'pixi.js'].includes(f)))
  assert.ok(files.files.includes('ui.js'))
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
