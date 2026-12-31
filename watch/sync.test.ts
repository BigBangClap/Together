import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSync, type Reading } from './sync.ts'

/** A pretend player with its own clock, so the tests run instantly. */
function setup(isHost: boolean, duration = 600) {
  const video: Reading = { playing: false, position: 0, duration, ended: false }
  const calls: string[] = []
  const sent: { playing: boolean; position: number }[] = []
  let ends = 0
  let blocked = false
  const sync = createSync(
    {
      read: () => ({ ...video }),
      play: () => {
        calls.push('play')
        if (!blocked) video.playing = true
      },
      pause: () => {
        calls.push('pause')
        video.playing = false
      },
      seek: (position) => {
        calls.push('seek')
        video.position = position
      },
    },
    () => isHost,
    (state, ended) => {
      sent.push(state)
      if (ended) ends++
    },
  )
  let now = 0
  let stuck = false
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 4; i++) {
      now += 250
      if (video.playing) video.position = Math.min(video.position! + 0.25, duration)
      if (video.position === duration) video.playing = false
      video.ended = video.position === duration
      stuck = sync.tick(now)
    }
  }
  return {
    video, calls, sent, run,
    room: (playing: boolean, position: number) => sync.set({ playing, position }, now),
    block: () => (blocked = true),
    stuck: () => stuck,
    ends: () => ends,
  }
}
const near = (actual: number | null, expected: number) => assert.ok(Math.abs(actual! - expected) <= 1, `${actual} is not near ${expected}`)

test('a late joiner jumps to where the room is and plays', () => {
  const g = setup(false)
  g.room(true, 120)
  g.run(3)
  assert.equal(g.video.playing, true)
  near(g.video.position, 123)
  assert.deepEqual(g.sent, [])
})

test('a guest who pauses or skips is brought back and never controls the room', () => {
  const g = setup(false)
  g.room(true, 0)
  g.run(10)
  g.video.playing = false
  g.run(2)
  assert.equal(g.video.playing, true)
  g.video.position = 300
  g.run(1)
  near(g.video.position, 13)
  assert.deepEqual(g.sent, [])
})

test("the host's play, skip and pause are each sent once", () => {
  const h = setup(true)
  h.run(1)
  h.video.playing = true
  h.run(5)
  h.video.position = 200
  h.run(2)
  h.video.playing = false
  h.run(5)
  h.video.position = 50
  h.run(5)
  assert.deepEqual(h.sent.map((s) => [s.playing, Math.round(s.position / 10) * 10]), [[true, 0], [true, 200], [false, 200], [false, 50]])
  assert.deepEqual(h.calls, [])
})

test('a host who presses play right away is heard, and pausing is not the same as ending', () => {
  const h = setup(true)
  h.video.playing = true
  h.run(3)
  h.video.playing = false
  h.run(1)
  assert.deepEqual(h.sent.map((s) => s.playing), [true, false])
  assert.equal(h.ends(), 0)
})

test('a host who refreshes picks up where the room is without changing it', () => {
  for (const playing of [true, false]) {
    const h = setup(true)
    h.room(playing, 300)
    h.run(4)
    assert.equal(h.video.playing, playing)
    near(h.video.position, playing ? 304 : 300)
    assert.deepEqual(h.sent, [])
  }
})

test('a host whose video is still loading is not paused, and a stall does not move the room', () => {
  const h = setup(true)
  h.run(1)
  h.video.playing = null
  h.run(3)
  assert.deepEqual(h.calls, [])
  h.video.playing = true
  h.run(5)
  assert.equal(h.sent.length, 1)
  h.video.playing = null
  h.run(4)
  h.video.playing = true
  h.run(1)
  assert.equal(h.sent.length, 1)
  near(h.video.position, 10)
})

test('nobody restarts the video when it ends', () => {
  const [h, g] = [setup(true, 10), setup(false, 10)]
  h.run(1)
  h.video.playing = true
  h.run(15)
  assert.deepEqual(h.sent.at(-1), { playing: false, position: 10 })
  assert.equal(h.ends(), 1)
  g.room(true, 0)
  g.run(15)
  assert.equal(g.video.position, 10)
  assert.equal(g.calls.filter((c) => c === 'play').length, 1)
})

test('a blocked video is reported, and a slow player is not skipped over and over', () => {
  const g = setup(false)
  g.block()
  g.room(true, 0)
  g.run(5)
  assert.equal(g.stuck(), true)
  g.video.playing = true
  g.run(1)
  assert.equal(g.stuck(), false)

  const slow = setup(false)
  slow.room(true, 0)
  slow.run(1)
  // Every skip costs this player three seconds of loading, so it always ends up behind again.
  let skips = 0
  for (let i = 0; i < 120; i++) {
    const loading = slow.calls.filter((c) => c === 'seek').length > skips || i === 0
    if (loading) {
      skips = slow.calls.filter((c) => c === 'seek').length
      slow.video.playing = null
      slow.run(3)
      slow.video.playing = true
    }
    slow.run(1)
  }
  assert.ok(skips >= 2 && skips <= 6, `skipped ${skips} times`)
})
