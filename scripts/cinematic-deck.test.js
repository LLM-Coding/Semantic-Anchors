import { describe, it, expect } from 'vitest'
import {
  createTimeline,
  progress,
  smooth,
} from '../skill/cinematic-deck/assets/template/src/engine/timeline.js'
import { createGuard } from '../skill/cinematic-deck/assets/template/src/engine/quality.js'
import {
  direction,
  frameBox,
  moveCamera,
  pullBack,
} from '../skill/cinematic-deck/assets/template/src/engine/camera.js'

/*
 * Issue #971: the engine of the cinematic-deck skill. The Cinematic Deck contract asks for
 * animation that is a pure function of beat time and scrubs both ways. These tests check that as
 * a property over many decks and key sequences, not for one example.
 */

// small deterministic generator, so that a failing case can be repeated
const random = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 2 ** 32
}
const deck = (rnd) =>
  Array.from({ length: 1 + Math.floor(rnd() * 5) }, () =>
    Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => 0.5 + rnd() * 6)
  )
const CASES = Array.from({ length: 60 }, (_, i) => i + 1)

describe('cinematic-deck timeline (#971)', () => {
  it.each(CASES)('steps back through the same moments it stepped forward (deck %i)', (seed) => {
    const seconds = deck(random(seed))
    const line = createTimeline(seconds)
    line.settle()
    const forward = [line.now()]
    for (let i = 1; i < seconds.flat().length; i++) {
      line.next()
      line.settle()
      forward.push(line.now())
    }
    expect(forward.map((m) => [m.slide, m.beat])).toEqual(
      seconds.flatMap((beats, s) => beats.map((_, b) => [s, b]))
    )
    const backward = [line.now()]
    for (let i = 1; i < forward.length; i++) {
      line.prev()
      line.settle()
      backward.unshift(line.now())
    }
    expect(backward).toEqual(forward)
  })

  it.each(CASES)('stays inside the deck for any order of keys and pauses (deck %i)', (seed) => {
    const rnd = random(seed + 1000)
    const seconds = deck(rnd)
    const line = createTimeline(seconds)
    for (let i = 0; i < 200; i++) {
      const move = Math.floor(rnd() * 5)
      if (move === 0) line.next()
      if (move === 1) line.prev()
      if (move === 2) line.scrub((rnd() - 0.5) * 8)
      if (move > 2) line.advance(rnd() * 3)
      const now = line.now()
      expect(now.t).toBeGreaterThanOrEqual(0)
      expect(now.t).toBeLessThanOrEqual(seconds[now.slide][now.beat] + 1e-9)
      expect(line.beat).toBeLessThan(seconds[line.slide].length)
    }
    // wherever it was left, time alone brings the beat on stage to its end
    line.settle()
    expect(line.now().beat).toBe(line.beat)
    expect(line.now().t).toBeCloseTo(seconds[line.slide][line.beat])
  })

  it('plays every moment again on the way back', () => {
    const line = createTimeline([[2, 4]], 1)
    line.settle()
    line.next()
    const seen = []
    while (line.advance(0.25)) seen.push(line.now().t + line.now().beat * 2)
    line.prev()
    const back = []
    while (line.advance(0.25)) back.push(line.now().t + line.now().beat * 2)
    expect(back.reverse()).toEqual([2, ...seen.slice(0, -1)])
  })

  it('finishes the running beat before it starts the next one', () => {
    const line = createTimeline([[4, 4]])
    line.advance(1)
    line.next()
    expect(line.now()).toEqual({ slide: 0, beat: 0, t: 4 })
    line.advance(1)
    expect(line.now()).toEqual({ slide: 0, beat: 1, t: 1 })
  })

  it('holds a scrubbed moment until the next key, then plays on from there', () => {
    const line = createTimeline([[4, 4]])
    line.scrub(1)
    expect(line.advance(1)).toBe(false)
    line.next()
    line.advance(1)
    expect(line.now()).toEqual({ slide: 0, beat: 0, t: 2 })
  })

  it.each(CASES)('scrubs by seconds, also across beats of different length (deck %i)', (seed) => {
    const rnd = random(seed + 2000)
    const beats = deck(rnd)[0]
    const line = createTimeline([beats])
    const length = beats.reduce((a, b) => a + b)
    // seconds since the start of the slide
    const clock = () => {
      const { beat, t } = line.now()
      return beats.slice(0, beat).reduce((a, b) => a + b, 0) + t
    }
    let expected = 0
    for (let i = 0; i < 60; i++) {
      const step = (rnd() - 0.45) * 5
      expected = Math.min(length, Math.max(0, expected + step))
      line.scrub(step)
      expect(clock()).toBeCloseTo(expected, 6)
    }
  })

  it('comes back to exactly the moment it was saved at', () => {
    const line = createTimeline([[4, 4], [3]])
    line.next()
    line.advance(1.5)
    const saved = line.save()
    const before = line.now()
    line.seek(1, 0)
    line.restore(saved)
    expect(line.now()).toEqual(before)
    line.advance(1)
    expect(line.now().t).toBeCloseTo(before.t + 1) // it still plays
  })

  it('progress never jumps where one beat meets the next', () => {
    const seconds = [3, 2, 5]
    for (let beat = 0; beat < 3; beat++) {
      let last = 0
      for (let b = 0; b < 3; b++)
        for (let t = 0; t <= seconds[b] + 1e-9; t += 0.05) {
          const k = progress({ beat: b, t }, beat, 0.4, seconds[beat], smooth)
          expect(k).toBeGreaterThanOrEqual(last - 1e-12)
          expect(k - last).toBeLessThan(0.06)
          last = k
        }
      expect(last).toBe(1)
    }
  })
})

describe('cinematic-deck camera (#971)', () => {
  const lens = { fov: 35, aspect: 16 / 9, band: 0.22 }
  const RAD = Math.PI / 180

  // where a point lands in the free area: 1 is its edge
  function land(point, pose, { fov, aspect, band }) {
    const f = pose.look.map((v, i) => v - pose.at[i])
    const n = Math.hypot(...f)
    const [fx, fy, fz] = f.map((v) => v / n)
    const flat = Math.hypot(fx, fz)
    const right = [-fz / flat, 0, fx / flat]
    const up = [right[1] * fz - right[2] * fy, right[2] * fx - right[0] * fz, right[0] * fy - 0]
    const d = point.map((v, i) => v - pose.at[i])
    const dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]
    const depth = dot([fx, fy, fz])
    const tan = Math.tan((fov / 2) * RAD)
    return [
      Math.abs(dot(right)) / depth / tan / aspect,
      Math.abs(dot(up)) / depth / tan / (1 - band),
    ]
  }

  it.each(CASES)('fills exactly the share of the picture that was asked for (box %i)', (seed) => {
    const rnd = random(seed)
    const min = [rnd() * 40 - 20, rnd() * 5, rnd() * 40 - 20]
    const max = min.map((v) => v + 0.1 + rnd() * 30)
    const shot = { yaw: rnd() * 360 - 180, pitch: rnd() * 80, fill: 0.3 + rnd() * 0.6 }
    const pose = frameBox({ min, max }, shot, lens)
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) =>
      [0, 1, 2].map((axis) => ((c >> axis) & 1 ? max : min)[axis])
    )
    const reach = Math.max(...corners.flatMap((corner) => land(corner, pose, lens)))
    expect(reach).toBeCloseTo(shot.fill, 6)
  })

  it.each(CASES)('moves from pose to pose without a jump (move %i)', (seed) => {
    const rnd = random(seed)
    const pose = () => {
      const look = [rnd() * 20, rnd() * 5, rnd() * 20]
      const back = direction(rnd() * 360 - 180, rnd() * 80)
      const r = 2 + rnd() * 50
      return { look, at: look.map((v, i) => v + back[i] * r) }
    }
    const [from, to] = [pose(), pose()]
    expect(moveCamera(from, to, 0)).toEqual(from)
    expect(moveCamera(from, to, 1)).toEqual(to)
    let last = from
    const far = (a, b) => Math.hypot(...a.at.map((v, i) => v - b.at[i]))
    for (let k = 0.01; k < 1; k += 0.01) {
      const now = moveCamera(from, to, k)
      expect(far(now, last)).toBeLessThan(8)
      last = now
    }
    expect(far(last, to)).toBeLessThan(8)
  })

  it('opens a slide further out, looking at the same point', () => {
    const open = pullBack({ at: [0, 3, 10], look: [0, 1, 0] }, 1.5)
    expect(open).toEqual({ look: [0, 1, 0], at: [0, 4, 15] })
  })
})

describe('cinematic-deck frame rate guard (#971)', () => {
  // plays `frames` frames on a machine that needs cost[level] ms for a frame
  const run = (cost, frames = 2000) => {
    const guard = createGuard(cost.length)
    for (let i = 0; i < frames; i++) guard.watch(cost[guard.level])
    return guard.level
  }

  it.each(CASES)('stops at the first level that is fast enough (machine %i)', (seed) => {
    const rnd = random(seed)
    const cost = [20 + rnd() * 60]
    while (cost.length < 5) cost.push(cost[cost.length - 1] * (0.4 + rnd() * 0.5))
    const enough = cost.findIndex((ms) => ms <= 19)
    expect(run(cost)).toBe(enough === -1 ? 4 : enough)
  })

  it('keeps full quality on a display that is slow by itself', () => {
    expect(run([33.3, 33.3, 33.3, 33.3, 33.3])).toBe(0)
  })

  it('goes on past a level that brings nothing', () => {
    expect(run([40, 40, 38, 15, 10])).toBe(3)
  })

  it('leaves a fast machine alone', () => {
    expect(run([8.3, 7, 6, 5, 4])).toBe(0)
  })
})
