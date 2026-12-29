import { createApp } from './app.js'
import { displayPlugin } from './kit/render.js'
import { loaders } from './modes.js'

// One runtime drives the selected renderer. Set mode to null to defer drawing entirely.
export async function mount(
  pack,
  { host, mode = Object.keys(loaders)[0], view = {}, plugins = [], loop = true, ...options } = {},
) {
  const app = createApp(pack, {
    ...options,
    loop,
    plugins: [...plugins, displayPlugin({ host, loaders })],
  })
  try {
    const display = app.runtime.get('display')
    if (mode !== null) await display.show(mode, view)
    app.runtime.start()
    return { ...app, display }
  } catch (error) {
    app.dispose()
    throw error
  }
}
