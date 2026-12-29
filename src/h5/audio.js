import { assetURL } from './url.js'

// No context is allocated during import or setup. Call unlock() from a user gesture.
export function createAudio({ context, baseURL, fetcher = globalThis.fetch } = {}) {
  const active = new Map()
  let master = 1,
    muted = false
  function updateLevels() {
    for (const { gain, level } of active.values()) gain.gain.value = muted ? 0 : level * master
  }
  function setVolume(value) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('Invalid master volume')
    master = value
    updateLevels()
  }
  function setMuted(value) {
    if (typeof value !== 'boolean') throw new TypeError('Expected boolean mute state')
    muted = value
    updateLevels()
  }
  let audio = context,
    disposed = false
  function getContext() {
    if (disposed) throw new Error('Audio disposed')
    if (!audio) {
      const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext
      if (!Audio) throw new Error('Web Audio unavailable')
      audio = new Audio()
    }
    return audio
  }
  async function unlock() {
    const ctx = getContext()
    if (ctx.state !== 'running') await ctx.resume()
  }
  async function load(asset) {
    getContext()
    const response = await fetcher(assetURL(asset, baseURL))
    if (!response.ok) throw new Error('Audio HTTP ' + response.status + ': ' + asset.src)
    const bytes = await response.arrayBuffer()
    const buffer = await getContext().decodeAudioData(bytes)
    if (disposed) throw new Error('Audio disposed')
    return buffer
  }
  function play(buffer, { volume = 1, loop = false } = {}) {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1)
      throw new RangeError('Invalid audio volume')
    const ctx = getContext()
    const source = ctx.createBufferSource(),
      gain = ctx.createGain()
    source.buffer = buffer
    source.loop = loop
    gain.gain.value = muted ? 0 : volume * master
    function finish() {
      if (!active.delete(stop)) return
      source.onended = null
      source.disconnect()
      gain.disconnect()
    }
    function stop() {
      if (!active.has(stop)) return
      try {
        source.stop()
      } finally {
        finish()
      }
    }
    active.set(stop, { gain, level: volume })
    source.onended = finish
    try {
      source.connect(gain)
      gain.connect(ctx.destination)
      source.start()
    } catch (error) {
      finish()
      throw error
    }
    return stop
  }
  function stopAll() {
    for (const stop of active.keys()) stop()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    stopAll()
    if (!context && audio && audio.state !== 'closed') return audio.close()
  }
  return {
    unlock,
    load,
    play,
    stopAll,
    dispose,
    setVolume,
    setMuted,
    get volume() {
      return master
    },
    get muted() {
      return muted
    },
  }
}
