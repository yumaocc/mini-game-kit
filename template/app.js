import { createRuntime, createSaves, createLoop } from './kit/core.js'
import { validatePack } from './kit/content.js'

// Supply plugins explicitly. Starting the clock and mounting a view are host decisions.
export function createApp(pack, { plugins = [], clock = {}, saves = {}, loop = false } = {}) {
  validatePack(pack)
  const runtime = createRuntime({ ...clock, id: pack.id, version: pack.version, plugins })
  try {
    const slots = createSaves(runtime, saves)
    if (loop) createLoop(runtime, loop === true ? {} : loop)
    return { runtime, saves: slots, dispose: runtime.dispose }
  } catch (error) {
    runtime.dispose()
    throw error
  }
}
