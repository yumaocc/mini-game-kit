import { mount } from './mount.js'
import { orientation } from './modes.js'

const host = document.querySelector('#surface')
host.dataset.orientation = orientation
const response = await fetch(new URL('./content.json', import.meta.url))
if (!response.ok) throw new Error('读取内容包失败 ' + response.status)
const pack = await response.json()
export const app = await mount(pack, { host })
// Add your project modules here. The starter intentionally renders an empty surface.
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) app.dispose()
})
