// Draws the deck. The picture depends on the slide, the beat, the time inside the beat and the
// handle, and on nothing else. That is what makes every beat run backward and what lets check.mjs
// photograph any moment.
import * as THREE from 'three'
import { createTimeline, progress, smooth, clamp } from './timeline.js'
import { frameBox, moveCamera, pullBack } from './camera.js'
import { createKit } from './kit.js'
import { createPresenter } from './presenter.js'
import { createRenderer } from './render.js'
import { light } from './moods.js'
import { visiblePart } from './inspect.js'

const FOV = 35
const BAND = 0.22 // share of the height that belongs to the line of text
const $ = (id) => document.getElementById(id)
const options = new URLSearchParams(location.search)

export function start(deck) {
  const checking = options.has('check')
  const problems = []
  const line = createTimeline(
    deck.slides.map((s) => s.beats.map((b) => b.seconds ?? 4)),
    2.5
  )
  const stages = [] // built scenes; null for one that failed
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 100)
  let idle = 0
  const usesIdle = new Set() // slides whose update() reads ctx.idle
  // A moved handle and a drag belong to one beat. Both remember it and count for nothing elsewhere,
  // so it does not matter when a key, the mouse and the next picture come in which order.
  const here = () => `${line.slide}.${line.beat}`
  let grabbed = null // { at, value } once the speaker has moved the handle of that beat
  const held = () => (grabbed?.at === here() ? grabbed.value : null)
  let dirty = true
  let shownFor = null // the beat whose handle is on screen
  let dragging = null // the beat whose handle is being pulled
  const spot = new THREE.Vector3() // reused for every projection

  document.title = deck.title
  paintAccent(deck.accent)

  let view = null
  try {
    if (options.has('nogl')) throw new Error('WebGL switched off')
    view = createRenderer($('stage'), {
      checking,
      fixed: checking || options.has('bench'),
    })
  } catch (error) {
    console.warn('No WebGL: the deck shows its text only.', error)
  }

  // ---------------------------------------------------------------- one scene

  /** What update() gets: the moment, and helpers that turn it into motion. */
  function moment(slide, beat, t, handle) {
    const def = deck.slides[slide]
    return {
      beat,
      t,
      handle,
      get idle() {
        usesIdle.add(slide) // from now on this scene is drawn all the time
        return idle
      },
      /** 0 before the seconds [from, to] of that beat, 1 after them, eased in between. */
      k(of, from, to, ease = smooth) {
        const length = def.beats[of]?.seconds ?? 4
        if (!def.beats[of] || from < 0 || to <= from || to > length + 1e-6)
          report(`slide ${slide + 1}: k(${of}, ${from}, ${to}) does not fit its beat`)
        return progress({ beat, t }, of, from, to, ease)
      },
    }
  }

  function momentWithHandle(slide, beat, t, value = null) {
    const handle = deck.slides[slide].handle
    const now = moment(slide, beat, t, 0)
    now.handle = handle ? clamp(value ?? handle.value?.(now) ?? 1) : 0
    return now
  }

  function build(slide) {
    const def = deck.slides[slide]
    if (!view) return null
    if (options.get('break') === String(slide + 1)) throw new Error('broken on purpose')
    const scene = new THREE.Scene()
    const lights = light(scene, def.mood, view.three)
    const kit = createKit(scene, deck.accent)
    const made = def.build({ THREE, scene, kit, accent: deck.accent }) ?? {}
    const stage = { scene, kit, lights, parts: {}, update() {}, ...made }

    // find the camera poses: put the scene into the final state of each beat and measure it
    const everything = new THREE.Box3()
    const pose = (shot, box) => {
      if (shot.at) return { at: shot.at, look: shot.look }
      everything.union(box)
      return frameBox(
        { min: box.min.toArray(), max: box.max.toArray() },
        { yaw: shot.yaw, pitch: shot.pitch, fill: shot.fill },
        { fov: FOV, aspect: 16 / 9, band: BAND }
      )
    }
    stage.poses = []
    stage.boxes = []
    def.beats.forEach((beat, i) => {
      if (!beat.shot) {
        if (i === 0) throw new Error('the first beat needs a shot')
        stage.poses.push(stage.poses[i - 1])
        stage.boxes.push(stage.boxes[i - 1])
        return
      }
      stage.update(momentWithHandle(slide, i, beat.seconds ?? 4))
      const box = beat.shot.of ? measure(stage, beat.shot.of) : null
      // the whole way of the handle has to be in the picture
      if (box && def.handle?.beat === i)
        for (const end of [def.handle.from, def.handle.to]) box.expandByPoint(spot.set(...end))
      stage.boxes.push(box)
      stage.poses.push(pose(beat.shot, box))
    })
    if (def.open) {
      stage.update(momentWithHandle(slide, 0, 0))
      stage.open = pose(def.open, def.open.of ? measure(stage, def.open.of) : null)
    } else stage.open = pullBack(stage.poses[0])

    const distances = [...stage.poses, stage.open].map((p) =>
      Math.hypot(...p.at.map((v, i) => v - p.look[i]))
    )
    for (const p of stage.poses) everything.expandByPoint(new THREE.Vector3(...p.look))
    stage.near = Math.min(...distances) / 40
    stage.far = Math.max(...distances) * 40
    lights.fit(everything, Math.max(...distances))
    // texture sizes follow the closest shot, so that they never look coarse
    scene.traverse((o) => o.userData.endless?.(stage.far * 0.5, Math.min(...distances)))

    stage.labels = (stage.labels ?? []).map((label) => {
      const el = document.createElement('p')
      el.className = label.accent ? 'label accent' : 'label'
      el.hidden = true
      $('labels').append(el)
      return { ...label, el, beats: [label.beats ?? 0].flat() }
    })
    return stage
  }

  function stageOf(slide) {
    if (stages[slide] === undefined) {
      try {
        stages[slide] = build(slide)
      } catch (error) {
        failed(slide, error)
      }
    }
    return stages[slide]
  }

  function failed(slide, error) {
    const labels = stages[slide]?.labels ?? []
    stages[slide] = null // first of all, whatever was thrown
    for (const label of labels) label.el?.remove()
    console.error(`Slide ${slide + 1} failed; its title is shown instead.`, error)
    report(`slide ${slide + 1} failed: ${describe(error)}`)
  }

  function report(text) {
    if (!problems.includes(text)) problems.push(text)
  }

  // ---------------------------------------------------------------- drawing

  function draw() {
    dirty = false
    const now = line.now()
    const def = deck.slides[now.slide]
    const handle = def.handle
    if (held() === null) grabbed = null // left for good: the handle starts afresh next time
    if (dragging !== here()) dragging = null
    const stage = stageOf(now.slide)
    write(def, stage)
    for (const s of stages) if (s) for (const l of s.labels) l.el.hidden = true
    $('handle').hidden = true
    shownFor = null
    if (!stage) return
    try {
      const ctx = momentWithHandle(now.slide, now.beat, now.t, held())
      for (const flow of stage.kit.ambient) flow(idle)
      stage.update(ctx)
      const beat = def.beats[now.beat]
      const seconds = beat.seconds ?? 4
      const move = beat.shot?.seconds ?? seconds * 0.8
      const from = now.beat === 0 ? stage.open : stage.poses[now.beat - 1]
      aim(moveCamera(from, stage.poses[now.beat], smooth(now.t / move)), stage)
      view.draw(stage.scene, camera)
      place(stage, ctx, handle)
    } catch (error) {
      failed(now.slide, error)
      draw()
    }
  }

  function aim({ at, look }, stage) {
    const [w, h] = [innerWidth, innerHeight]
    camera.near = stage.near
    camera.far = stage.far
    camera.aspect = w / h
    // on a screen narrower than 16:9, keep the width of the picture
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * Math.max(1, 16 / 9 / camera.aspect)
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half))
    camera.position.set(at[0], Math.max(at[1], stage.near * 2), at[2])
    camera.lookAt(...look)
    camera.setViewOffset(w, h, 0, (-BAND / 2) * h, w, h) // the subject sits below the line
    camera.updateMatrixWorld()
    stage.lights.follow(camera)
  }

  function write(def, stage) {
    const beat = def.beats[line.beat]
    const failing = !stage
    document.body.classList.toggle('failed', failing)
    document.body.classList.toggle('bright', Boolean(stage?.lights.bright))
    if (stage) document.body.style.setProperty('--veil', stage.lights.veil)
    const text = failing ? `${def.title}\n${beat.line}` : beat.line
    if ($('line').dataset.text !== text) {
      $('line').dataset.text = text
      $('line').textContent = ''
      if (failing) {
        const title = document.createElement('b')
        title.textContent = def.title
        $('line').append(title)
      }
      $('line').append(beat.line)
    }
    $('source').textContent = beat.source ?? ''
    $('place').textContent = `${line.slide + 1}.${line.beat + 1}`
  }

  function toScreen(point) {
    spot.set(...point).project(camera)
    return spot.z < 1
      ? { x: ((spot.x + 1) / 2) * innerWidth, y: ((1 - spot.y) / 2) * innerHeight }
      : null
  }

  function place(stage, ctx, handle) {
    const u = Math.min(innerWidth / 1920, innerHeight / 1080)
    for (const label of stage.labels) {
      const shown =
        label.beats.includes(ctx.beat) &&
        (ctx.beat !== label.beats[0] || ctx.t >= (label.after ?? 0))
      const text = shown && (typeof label.text === 'function' ? label.text(ctx) : label.text)
      const point = text && (label.on ? topOf(stage, label.on) : resolve(label.at, ctx))
      const at = point && toScreen(point)
      label.el.hidden = !at
      if (!at) continue
      if (label.el.textContent !== text) label.el.textContent = text
      const lowest = innerHeight - 100 * u
      put(label.el, at.x, clamp(at.y, innerHeight * BAND + 110 * u, lowest) - 34 * u, 1)
    }
    if (handle && ctx.beat === handle.beat && line.beat === handle.beat) {
      const at = toScreen(alongHandle(handle, ctx.handle))
      if (!at) return
      const el = $('handle')
      el.hidden = false
      shownFor = here()
      $('handle-text').textContent = handle.text?.(ctx.handle) ?? 'drag'
      el.setAttribute('aria-label', handle.label)
      el.setAttribute('aria-valuenow', Math.round(ctx.handle * 100))
      put(el, at.x, clamp(at.y, innerHeight * BAND + 110 * u, innerHeight - 150 * u), 0.5)
    }
  }

  /**
   * Puts an element's centre at x, and at y its middle (0.5) or its lower edge (1). Whole pixels
   * only: on fractions, browsers draw the same text differently from time to time.
   */
  function put(el, x, y, share) {
    const [w, h] = [el.offsetWidth, el.offsetHeight]
    const edge = Math.min(24, innerWidth * 0.0125)
    el.style.left = `${Math.round(clamp(x - w / 2, edge, innerWidth - w - edge))}px`
    el.style.top = `${Math.round(y - h * share)}px`
  }

  const resolve = (at, ctx) => (typeof at === 'function' ? at(ctx) : at)
  const alongHandle = ({ from, to }, v) => from.map((a, i) => a + (to[i] - a) * v)

  // ---------------------------------------------------------------- the handle

  const grip = $('handle')
  const handleNow = () => {
    const handle = deck.slides[line.slide].handle
    return handle?.beat === line.beat ? handle : null
  }
  const grab = (value) => {
    grabbed = { at: here(), value: clamp(value) }
    draw()
  }
  grip.addEventListener('pointerdown', (e) => {
    dragging = shownFor // what was clicked, even if a key has already gone on
    grip.setPointerCapture(e.pointerId)
  })
  grip.addEventListener('pointermove', (e) => {
    if (dragging !== here()) return
    const { from, to } = handleNow()
    const [a, b] = [toScreen(from), toScreen(to)]
    if (!a || !b) return
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    grab(((e.clientX - a.x) * dx + (e.clientY - a.y) * dy) / (dx * dx + dy * dy))
  })
  for (const end of ['pointerup', 'pointercancel'])
    grip.addEventListener(end, () => {
      dragging = null
      grip.blur()
    })

  function nudge(step) {
    if (!handleNow()) return
    const now = line.now()
    grab(momentWithHandle(now.slide, now.beat, now.t, held()).handle + step)
  }

  // ---------------------------------------------------------------- running

  const api = {
    deck,
    line,
    problems,
    draw,
    nudge,
    view,
    camera,
    redraw: () => (dirty = true),
    beats: deck.slides.flatMap((s, i) => s.beats.map((_, b) => [i, b])),
    /** Draw one moment and nothing else; used for the overview and by check.mjs. */
    show(slide, beat, t, handle = null) {
      line.seek(slide, beat, t)
      grabbed = handle === null ? null : { at: here(), value: handle }
      draw()
    },
    /** Remember what is on stage; the returned function brings it back. */
    remember() {
      const [state, value] = [line.save(), grabbed]
      return () => {
        line.restore(state)
        grabbed = value
        draw()
      }
    },
    /** Where the end of the current handle's way lies on the screen. */
    handleEnd: () => toScreen(handleNow().to),
    /** Where the subject of the current shot lies in the free picture area, from 0 to 1. */
    subject() {
      const now = line.now()
      const stage = stages[now.slide]
      const box = stage?.boxes[now.beat]
      if (!box) return null
      const xs = []
      const ys = []
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z]) {
            const at = toScreen([x, y, z])
            if (!at) return null
            xs.push(at.x / innerWidth)
            ys.push((at.y / innerHeight - BAND) / (1 - BAND))
          }
      const [left, right, top, bottom] = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...ys),
        Math.max(...ys),
      ]
      const names = [
        deck.slides[now.slide].beats.findLast((b, i) => i <= now.beat && b.shot).shot.of,
      ]
      const seen = visiblePart(view.three, stage, camera, names.flat())
      return { left, right, top, bottom, seen }
    },
  }
  window.deck = api

  addEventListener('resize', () => {
    view?.resize()
    dirty = true
  })
  view?.resize()
  const presenter = createPresenter(api)

  // build every scene ahead of time, so that a cut never stalls on stage
  const ready = document.fonts.ready.then(async () => {
    draw()
    for (let i = 0; i < deck.slides.length; i++) {
      if (!checking) await new Promise((r) => setTimeout(r, 30))
      const stage = stageOf(i)
      try {
        if (options.get('break-compile') === String(i + 1)) throw new Error('broken on purpose')
        if (stage) view.three.compile(stage.scene, camera)
      } catch (error) {
        failed(i, error)
      }
    }
    draw()
  })
  api.ready = ready

  if (checking) return
  let last = null
  function frame(time) {
    const ms = last === null ? 0 : time - last
    last = time
    const dt = Math.min(0.1, ms / 1000)
    const moved = line.advance(dt)
    const stage = stages[line.slide]
    const flowing = Boolean(stage) && (stage.kit.ambient.length > 0 || usesIdle.has(line.slide))
    if (flowing) idle += dt
    if (moved || flowing || dirty) {
      if (view?.watch(ms)) dirty = true // a new size clears the canvas
      draw()
    }
    presenter.tick(ms, moved || flowing)
    requestAnimationFrame(frame)
  }
  ready.then(() => requestAnimationFrame(frame))
}

// ------------------------------------------------------------------ helpers

/** Any thrown value as text. Nothing that a scene throws may stop the other scenes. */
function describe(error) {
  try {
    return String(error?.message ?? error)
  } catch {
    return 'an error that cannot be shown as text'
  }
}

/** The bounding box of the visible parts with these names. */
function measure(stage, names) {
  const box = boxOf(stage, names)
  if (box.isEmpty()) throw new Error(`"${names}" is not visible at the end of its beat`)
  return box
}

function boxOf(stage, names) {
  stage.scene.updateMatrixWorld(true)
  const box = new THREE.Box3()
  for (const name of [names].flat()) {
    const part = stage.parts[name]
    if (!part) throw new Error(`no part "${name}": use ${Object.keys(stage.parts).join(', ')}`)
    if (onStage(part)) grow(box, part)
  }
  return box
}

/** False if the object or any group around it is hidden. */
function onStage(object) {
  for (let o = object; o; o = o.parent) if (!o.visible) return false
  return true
}

const small = new THREE.Box3()
const matrix = new THREE.Matrix4()
function grow(box, object) {
  if (!object.visible) return
  if (object.geometry) {
    object.geometry.boundingBox ?? object.geometry.computeBoundingBox()
    const own = object.geometry.boundingBox
    if (object.isInstancedMesh)
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix)
        if (matrix.determinant() === 0) continue // a hidden copy
        box.union(small.copy(own).applyMatrix4(matrix).applyMatrix4(object.matrixWorld))
      }
    else box.union(small.copy(own).applyMatrix4(object.matrixWorld))
  }
  for (const child of object.children) grow(box, child)
}

/** The point a label stands on, or null while the part is not visible yet. */
function topOf(stage, name) {
  const box = boxOf(stage, name)
  if (box.isEmpty()) return null
  return [(box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2]
}

/** The accent for the page, with the text colour on it that has the better contrast. */
function paintAccent(accent) {
  const { r, g, b } = new THREE.Color(accent) // linear values, as WCAG wants them
  const bright = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const root = document.documentElement.style
  root.setProperty('--accent', accent)
  root.setProperty('--on-accent', (bright + 0.05) ** 2 > 0.055 * 0.95 ? '#0b1118' : '#f7f5f0')
}
