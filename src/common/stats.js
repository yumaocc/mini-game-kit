// now() is a host-supplied monotonic clock in milliseconds. Logic time cannot measure FPS.
export function frameStats({ now } = {}) {
  if (now !== undefined && typeof now !== 'function') throw new TypeError('Invalid frame clock')
  return {
    id: 'frameStats',
    setup(ctx) {
      let steps, frames, previous, frameMs, maxFrameMs, samples, elapsed
      function reset() {
        steps = frames = samples = elapsed = 0
        previous = frameMs = maxFrameMs = null
      }
      reset()
      ctx.on('runtime:paused', () => {
        previous = null
      })
      ctx.on('runtime:restored', reset)
      function render() {
        frames++
        if (!now) return
        const time = now()
        if (!Number.isFinite(time) || (previous !== null && time < previous))
          throw new RangeError('Expected a monotonic clock in milliseconds')
        if (previous !== null) {
          frameMs = time - previous
          maxFrameMs = Math.max(maxFrameMs ?? 0, frameMs)
          samples++
          elapsed += frameMs
        }
        previous = time
      }
      function read() {
        return {
          steps,
          frames,
          frameMs,
          maxFrameMs,
          fps: elapsed > 0 ? (samples * 1000) / elapsed : null,
        }
      }
      return {
        api: { read, reset },
        tick() {
          steps++
        },
        render,
        dispose: reset,
      }
    },
  }
}
