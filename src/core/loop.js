// Frame scheduling is injectable, so the same core can run under RAF, a host timer or tests.
export function createLoop(
  runtime,
  {
    request = globalThis.requestAnimationFrame?.bind(globalThis),
    cancel = globalThis.cancelAnimationFrame?.bind(globalThis),
    visibility = globalThis.document,
  } = {},
) {
  if (!request || !cancel) throw new TypeError('Missing frame scheduler')
  let handle = null,
    previous = null,
    disposed = false,
    autoPaused = false
  function stop() {
    if (handle !== null) cancel(handle)
    handle = null
    previous = null
  }
  function schedule() {
    if (!disposed && runtime.status === 'running' && handle === null) handle = request(frame)
  }
  function frame(now) {
    handle = null
    if (disposed || runtime.status !== 'running') return
    const seconds = previous === null ? 0 : Math.max(0, (now - previous) / 1000)
    previous = now
    runtime.advance(seconds)
    schedule()
  }
  function focus() {
    if (visibility?.hidden) {
      if (runtime.status === 'running') {
        autoPaused = true
        runtime.pause()
      }
    } else if (autoPaused) {
      autoPaused = false
      runtime.resume()
    }
  }
  function wake() {
    focus()
    schedule()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    stop()
    visibility?.removeEventListener('visibilitychange', focus)
    for (const off of remove) off()
  }
  const remove = [
    runtime.events.on('runtime:paused', stop),
    runtime.events.on('runtime:resumed', wake),
    runtime.events.on('runtime:started', wake),
    runtime.events.on('runtime:disposed', dispose),
  ]
  visibility?.addEventListener('visibilitychange', focus)
  wake()
  return { dispose }
}
