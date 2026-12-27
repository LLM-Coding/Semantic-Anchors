// Camera maths on plain arrays, so that it can be tested without three.js.
// A pose is { at: [x, y, z], look: [x, y, z] }. Angles are in degrees.

const RAD = Math.PI / 180
const mix = (a, b, k) => a + (b - a) * k
const sub = (a, b) => a.map((v, i) => v - b[i])
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Unit vector from the subject to the camera. Yaw 0 looks from +z, pitch lifts the camera. */
export function direction(yaw, pitch) {
  const c = Math.cos(pitch * RAD)
  return [Math.sin(yaw * RAD) * c, Math.sin(pitch * RAD), Math.cos(yaw * RAD) * c]
}

/**
 * The closest pose from which the whole box fills `fill` of the free picture area.
 * @param {{min: number[], max: number[]}} box - bounding box of the subject
 * @param {{yaw: number, pitch: number, fill: number}} shot
 * @param {{fov: number, aspect: number, band: number}} lens - band: share of the height that the
 *   line of text covers; the engine shifts the picture so that the subject sits in the rest
 */
export function frameBox(box, { yaw = 25, pitch = 12, fill = 0.7 }, { fov, aspect, band }) {
  const look = box.min.map((v, i) => (v + box.max[i]) / 2)
  const back = direction(yaw, pitch)
  const right = [Math.cos(yaw * RAD), 0, -Math.sin(yaw * RAD)]
  const up = [
    back[1] * right[2] - back[2] * right[1],
    back[2] * right[0] - back[0] * right[2],
    back[0] * right[1] - back[1] * right[0],
  ]
  const tanY = Math.tan((fov / 2) * RAD)
  const reachX = tanY * aspect * fill
  const reachY = tanY * (1 - band) * fill
  let distance = 0
  for (const x of [box.min[0], box.max[0]])
    for (const y of [box.min[1], box.max[1]])
      for (const z of [box.min[2], box.max[2]]) {
        const corner = sub([x, y, z], look)
        const near = dot(corner, back)
        distance = Math.max(
          distance,
          Math.abs(dot(corner, right)) / reachX + near,
          Math.abs(dot(corner, up)) / reachY + near
        )
      }
  return { at: look.map((v, i) => v + back[i] * distance), look }
}

/** One camera move: the look-at point travels straight, the camera swings around it. */
export function moveCamera(from, to, k) {
  if (k <= 0) return from
  if (k >= 1) return to
  const look = from.look.map((v, i) => mix(v, to.look[i], k))
  const [a, b] = [from, to].map((pose) => {
    const o = sub(pose.at, pose.look)
    const r = Math.hypot(...o)
    return { r, yaw: Math.atan2(o[0], o[2]), pitch: Math.asin(o[1] / r) }
  })
  let turn = b.yaw - a.yaw
  if (turn > Math.PI) turn -= 2 * Math.PI
  if (turn < -Math.PI) turn += 2 * Math.PI
  const r = a.r * Math.pow(b.r / a.r, k)
  const back = direction((a.yaw + turn * k) / RAD, mix(a.pitch, b.pitch, k) / RAD)
  return { at: look.map((v, i) => v + back[i] * r), look }
}

/** The opening pose of a slide: a little further out than its first shot. */
export function pullBack(pose, factor = 1.18) {
  return { look: pose.look, at: pose.at.map((v, i) => pose.look[i] + (v - pose.look[i]) * factor) }
}
