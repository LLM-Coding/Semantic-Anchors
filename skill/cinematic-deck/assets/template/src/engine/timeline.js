// Where the deck stands and where it is going. No DOM and no three.js in here, so every rule
// is covered by a unit test.
//
// Inside a slide, `p` runs from 0 to the number of beats. Beat 0 plays from 0 to 1, beat 1 from
// 1 to 2, and so on. The end of a beat and the start of the next one are the same moment. That is
// why every beat plays backward as well as forward.

export const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x))
export const smooth = (x) => {
  const c = clamp(x)
  return c * c * (3 - 2 * c)
}

/** 0 before the window [from, to] of that beat, 1 after it, eased in between. */
export function progress(now, beat, from, to, ease = smooth) {
  if (now.beat !== beat) return now.beat < beat ? 0 : 1
  return ease(clamp((now.t - from) / (to - from)))
}

/**
 * @param {number[][]} seconds - length of every beat, one array per slide
 * @param {number} rewind - how much faster a beat runs backward
 */
export function createTimeline(seconds, rewind = 2.5) {
  let slide = 0
  let p = 0
  let target = 1 // the beat on stage is finished when p reaches target
  let held = false // scrubbed by hand: time stands still until the next key

  const beatsOf = (s) => seconds[s].length

  function enter(s, atEnd) {
    slide = s
    target = atEnd ? beatsOf(s) : 1
    p = atEnd ? target : 0
  }

  return {
    get slide() {
      return slide
    },
    /** The beat whose line is on screen. It changes with the key press, not with the animation. */
    get beat() {
      return target - 1
    },
    get resting() {
      return held || p === target
    },

    /** The moment to draw: beat index and seconds since the start of that beat. */
    now() {
      const beat = Math.max(0, Math.ceil(p) - 1)
      return { slide, beat, t: (p - beat) * seconds[slide][beat] }
    },

    next() {
      if (held && p < target) held = false
      else if (target < beatsOf(slide)) {
        p = target // a press during the animation finishes the beat first
        target += 1
      } else if (slide < seconds.length - 1) enter(slide + 1, false)
      else p = target
      held = false
    },

    prev() {
      held = false
      if (target > 1) {
        target -= 1
        p = Math.min(p, target + 1)
      } else if (slide > 0) enter(slide - 1, true)
      else p = target
    },

    /** Let time pass. Returns true if the picture changed. */
    advance(dt) {
      if (held || p === target) return false
      if (p < target) p = Math.min(target, p + dt / seconds[slide][Math.floor(p)])
      else p = Math.max(target, p - (dt * rewind) / seconds[slide][Math.ceil(p) - 1])
      return true
    },

    /** Move by hand inside the slide, in seconds, forward or backward. */
    scrub(dt) {
      const beats = seconds[slide]
      let left = dt
      while (left !== 0) {
        const beat = left > 0 ? Math.floor(p) : Math.ceil(p) - 1
        if (beat < 0 || beat >= beats.length) break // the end of the slide
        const edge = left > 0 ? beat + 1 : beat
        const room = (edge - p) * beats[beat] // seconds to the edge of this beat, with a sign
        if (Math.abs(left) < Math.abs(room)) {
          p += left / beats[beat]
          left = 0
        } else {
          p = edge
          left -= room
        }
      }
      target = Math.max(1, Math.ceil(p))
      held = true
    },

    /** The whole state, to come back to it after looking at other moments. */
    save: () => ({ slide, p, target, held }),
    restore(state) {
      ;({ slide, p, target, held } = state)
    },

    /** Jump to a moment of a beat. Without `t`, to its end. */
    seek(s, beat, t = seconds[s][beat]) {
      slide = s
      target = beat + 1
      p = beat + clamp(t / seconds[s][beat])
      held = true
    },

    /** Start a beat from its beginning. */
    play(s, beat) {
      slide = s
      target = beat + 1
      p = beat
      held = false
    },

    settle() {
      p = target
      held = false
    },
  }
}
