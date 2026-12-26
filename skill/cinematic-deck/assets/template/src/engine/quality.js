// Keeps the frame rate up by giving up quality. No three.js in here, so it can be tested.

const TOO_SLOW = 19 // ms per frame, a little above the 16.7 ms of 60 fps
const FRAMES = 45 // frames that make one measurement

/**
 * Steps down through `count` levels while the frames take too long. If even the last level is
 * hardly faster than the first one, the display itself is slow and quality was not the reason:
 * then it goes back to level 0 for good.
 */
export function createGuard(count) {
  let level = 0
  let times = []
  let first = null // average at level 0
  let settled = count < 2

  return {
    get level() {
      return level
    },
    /** Takes the time of one animated frame; returns true if the level changed. */
    watch(ms) {
      if (settled) return false
      times.push(ms)
      if (times.length < FRAMES) return false
      const average = times.reduce((a, b) => a + b) / times.length
      times = []
      if (average <= TOO_SLOW) return false
      if (level === 0) first = average
      if (level < count - 1) level += 1
      else {
        settled = true
        if (average < first * 0.8) return false
        level = 0
      }
      return true
    },
  }
}
