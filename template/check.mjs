import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createApp } from './app.js'

const pack = JSON.parse(await readFile(new URL('./content.json', import.meta.url), 'utf8'))
const app = createApp(pack)
try {
  const { runtime, saves } = app
  assert.equal(runtime.status, 'ready')
  runtime.start()
  runtime.advance(1 / 60)
  saves.save()
  runtime.advance(1 / 60)
  runtime.pause()
  assert.ok(saves.load())
  assert.equal(runtime.frame, 1)
  assert.equal(runtime.status, 'paused')
  runtime.resume()
} finally {
  app.dispose()
}
assert.equal(app.runtime.status, 'disposed')

const info = JSON.parse(await readFile(new URL('./kit/project.json', import.meta.url), 'utf8'))
for (const file of info.files) await readFile(new URL('./kit/' + file, import.meta.url))
const modules = {
  assets: 'createWebLoaders',
  input: 'createInput',
  audio: 'createAudio',
  common: 'timers',
  ui: 'createLayers',
  scenes: 'scenes',
  'three-assets': 'createThreeLoaders',
}
for (const name of info.modules) {
  assert.ok(Object.hasOwn(modules, name), 'Unknown optional module: ' + name)
  const entry = await import('./kit/' + name + '.js')
  assert.equal(typeof entry[modules[name]], 'function', 'Invalid module: ' + name)
}
if (info.modes.length) {
  assert.equal(typeof (await import('./mount.js')).mount, 'function')
  const { loaders } = await import('./modes.js')
  assert.deepEqual(Object.keys(loaders), info.modes)
  for (const load of Object.values(loaders)) assert.equal(typeof (await load()).createView, 'function')
}
console.log(pack.id + ' · 内容包、生命周期、存读档和已选模块导入验证通过')
