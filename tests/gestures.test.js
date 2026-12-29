import test from 'node:test'
import assert from 'node:assert/strict'
import { createInput } from '../src/h5/input.js'

function emit(node, type, fields) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields)
  node.dispatchEvent(event)
  return event
}

function setup(t, options = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const host = new EventTarget()
  const doc = Object.assign(new EventTarget(), { defaultView: host })
  const captures = new Set()
  const target = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    getBoundingClientRect: () => ({ left: 10, top: 20 }),
    setPointerCapture: (id) => captures.add(id),
    hasPointerCapture: (id) => captures.has(id),
    releasePointerCapture: (id) => captures.delete(id),
  })
  const events = []
  const input = createInput({ target, onGesture: (event) => events.push(event), ...options })
  const point = (type, pointerId, clientX, clientY) =>
    emit(target, type, { pointerId, clientX, clientY })
  const key = () => emit(host, 'keydown', { code: 'Space' })
  t.after(input.dispose)
  return { input, captures, host, doc, point, events, key }
}

test('Nested locks clear all input and release independently of manual suspension', (t) => {
  const { input, captures, point, events, key } = setup(t)
  key()
  point('pointerdown', 1, 0, 0)
  point('pointermove', 1, 64, 0)
  assert.deepEqual(input.axes(), { x: 1, y: 0 })
  const lockInput = input.lock
  const a = lockInput(),
    b = lockInput()
  assert.equal(captures.size, 0)
  assert.deepEqual(input.axes(), { x: 0, y: 0 })
  assert.equal(input.consume('accept'), false)
  assert.equal(input.down('accept'), false)
  assert.equal(a(), true)
  assert.equal(a(), false)
  input.resume()
  assert.equal(key().defaultPrevented, false)
  assert.equal(point('pointerdown', 2, 0, 0).defaultPrevented, false)
  input.suspend()
  b()
  key()
  assert.equal(input.down('accept'), false)
  input.resume()
  key()
  assert.equal(input.down('accept'), true)
  assert.deepEqual(
    events.map((e) => e.type),
    ['cancel'],
  )
  const unlock = lockInput()
  input.dispose()
  assert.equal(unlock(), false)
  assert.equal(input.lock()(), false)
  assert.equal(key().defaultPrevented, false)
})

test('Pointers recognize independent taps and swipes while just one drives the axes', (t) => {
  const { input, events, point, host } = setup(t, {
    actionAt: (x) => (x < 0 ? false : x >= 100 ? 'accept' : undefined),
  })
  point('pointerdown', 0, 0, 0)
  point('pointerdown', 1, 20, 40)
  point('pointerdown', 2, 40, 60)
  point('pointerdown', 3, 150, 60)
  point('pointermove', 1, 52, 40)
  point('pointermove', 2, 40, 20)
  assert.deepEqual(input.axes(), { x: 0.5, y: 0 })
  assert.equal(input.down('accept'), true)
  point('pointerup', 3, 151, 60)
  emit(host, 'pointerup', { pointerId: 2, clientX: 40, clientY: 10 })
  point('pointerup', 1, 52, 40)
  point('lostpointercapture', 1)
  t.mock.timers.tick(1000)
  assert.deepEqual(events, [
    { type: 'tap', pointerId: 3, action: 'accept', x: 140, y: 40, dx: 1, dy: 0 },
    {
      type: 'swipe',
      pointerId: 2,
      action: undefined,
      x: 30,
      y: 40,
      dx: 0,
      dy: -50,
      direction: 'up',
    },
    {
      type: 'swipe',
      pointerId: 1,
      action: undefined,
      x: 10,
      y: 20,
      dx: 32,
      dy: 0,
      direction: 'right',
    },
  ])
  assert.equal(input.down('accept'), false)
  assert.equal(input.consume('accept'), true)
})

test('A hold fires once before release and excursions outside tap slop suppress taps', (t) => {
  const { events, point } = setup(t, { tapSlop: 5, swipeDistance: 20, longPressMs: 100 })
  point('pointerdown', 1, 10, 10)
  point('pointermove', 1, 13, 14)
  point('pointerdown', 2, 30, 10)
  point('pointermove', 2, 40, 10)
  point('pointermove', 2, 30, 10)
  t.mock.timers.tick(99)
  assert.equal(events.length, 0)
  t.mock.timers.tick(1)
  assert.equal(events[0].type, 'longpress')
  point('pointerup', 1, 80, 40)
  point('pointerup', 2, 30, 10)
  t.mock.timers.tick(500)
  assert.deepEqual(
    events.map((e) => [e.pointerId, e.type]),
    [
      [1, 'longpress'],
      [2, 'cancel'],
    ],
  )
})

test('Visibility, capture loss, blur, locks and disposal cancel each pending hold once', (t) => {
  const { events, point, host, doc, input, captures, key } = setup(t)
  const cancel = [
    () => point('pointercancel', 1),
    () => point('lostpointercapture', 1),
    () => emit(host, 'blur'),
    () => emit(host, 'pagehide'),
    () => input.release(),
    () => {
      input.suspend()
      input.resume()
    },
    () => input.lock()(),
    () => {
      doc.hidden = true
      emit(doc, 'visibilitychange')
      assert.equal(key().defaultPrevented, false)
      assert.equal(point('pointerdown', 2, 0, 0).defaultPrevented, false)
      doc.hidden = false
      emit(doc, 'visibilitychange')
    },
    () => input.dispose(),
  ]
  for (const fn of cancel) {
    point('pointerdown', 1, 0, 0)
    fn()
    assert.equal(captures.size, 0)
    point('pointerup', 1, 0, 0)
    t.mock.timers.tick(600)
  }
  assert.deepEqual(
    events.map((e) => e.type),
    cancel.map(() => 'cancel'),
  )
})

test('Gestures stay opt-in and invalid options fail before binding listeners', (t) => {
  const { point, captures } = setup(t, { onGesture: undefined })
  point('pointerdown', 1, 0, 0)
  point('pointerdown', 2, 0, 0)
  assert.equal(captures.size, 1)
  const target = new EventTarget()
  assert.throws(() => createInput({ target, onGesture: true }), TypeError)
  for (const options of [{ tapSlop: -1 }, { swipeDistance: 10 }, { longPressMs: NaN }]) {
    assert.throws(() => createInput({ target, onGesture() {}, ...options }), RangeError)
  }
})
