// Solid things to build scenes from. Sizes are in metres. Everything stands on its base, so that
// an object at [x, 0, z] stands on the ground.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

/** A fixed pseudo-random number between 0 and 1 for each index: the same on every run. */
export const scatter = (i, salt = 0) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453
  return x - Math.floor(x)
}

function speckle() {
  const size = 256
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const v = 226 + 29 * scatter(i)
    data.set([v, v, v, 255], i * 4)
  }
  const map = new THREE.DataTexture(data, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

function ripples() {
  const size = 256
  const data = new Uint8Array(size * size * 4)
  // waves with whole numbers of periods, so that the tile repeats without a seam
  const waves = Array.from({ length: 22 }, (_, i) => ({
    x: Math.round(2 + scatter(i, 1) * 13) * (scatter(i, 2) > 0.5 ? 1 : -1),
    y: Math.round(2 + scatter(i, 3) * 17),
    phase: scatter(i, 4) * 6.28,
  }))
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let [dx, dy] = [0, 0]
      for (const w of waves) {
        const c = Math.cos(((w.x * x + w.y * y) / size) * 6.2832 + w.phase) / Math.hypot(w.x, w.y)
        dx += c * w.x
        dy += c * w.y
      }
      const n = new THREE.Vector3(-dx * 0.075, -dy * 0.075, 1).normalize()
      data.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], (y * size + x) * 4)
    }
  const map = new THREE.DataTexture(data, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

export function createKit(scene, accent) {
  const ambient = [] // called with the seconds since the deck started, for water and the like

  const material = (color, { rough = 0.7, metal = 0, glow = 0 } = {}) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness: metal,
      emissive: glow ? color : 0,
      emissiveIntensity: glow,
    })

  /** Any three.js geometry as a solid that casts and receives shadows. */
  function solid(geometry, color, look) {
    const mesh = new THREE.Mesh(geometry, material(color, look))
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }

  const kit = {
    accent,
    ambient,
    scatter,
    material,
    solid,

    /** A box with slightly rounded edges; they catch the light and take away the toy look. */
    box([width, height, depth], color, look = {}) {
      const round = look.round ?? Math.min(width, height, depth) * 0.06
      const geometry = new RoundedBoxGeometry(width, height, depth, 3, round)
      return solid(geometry.translate(0, height / 2, 0), color, look)
    },

    ball(radius, color, look) {
      return solid(new THREE.SphereGeometry(radius, 64, 40).translate(0, radius, 0), color, look)
    },

    cylinder(radius, height, color, look) {
      const geometry = new THREE.CylinderGeometry(radius, radius, height, 48)
      return solid(geometry.translate(0, height / 2, 0), color, look)
    },

    /** A figure for scale, 1.75 m tall, like the ones in architects' models. */
    person(color = '#3b4754', height = 1.75) {
      const outline = [
        [0, 0],
        [0.055, 0],
        [0.07, 0.03],
        [0.082, 0.3],
        [0.1, 0.5],
        [0.105, 0.6],
        [0.125, 0.74],
        [0.115, 0.8],
        [0.06, 0.835],
        [0.035, 0.85],
        [0.035, 0.87],
        [0.058, 0.9],
        [0.064, 0.935],
        [0.055, 0.97],
        [0.03, 0.993],
        [0, 1],
      ].map(([x, y]) => new THREE.Vector2(x * height, y * height))
      const curve = new THREE.SplineCurve(outline).getPoints(60)
      const figure = solid(new THREE.LatheGeometry(curve, 40), color)
      figure.scale.z = 0.72
      return figure
    },

    /**
     * Many copies of one solid in a single draw call. `arrange(place)` sets every copy; call it
     * once in build(), or in update() if the copies move. `place(i)` returns
     * { at: [x, y, z], turn: degrees, size: number or [x, y, z], color } or null for a hidden one.
     */
    many(geometry, count, place, color = '#8d9aa6', look) {
      const mesh = new THREE.InstancedMesh(geometry, material('#ffffff', look), count)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      const item = new THREE.Object3D()
      const tint = new THREE.Color()
      mesh.arrange = (put) => {
        for (let i = 0; i < count; i++) {
          const p = put(i)
          item.position.fromArray(p?.at ?? [0, 0, 0])
          item.rotation.y = THREE.MathUtils.degToRad(p?.turn ?? 0)
          const size = p ? (p.size ?? 1) : 0
          if (Array.isArray(size)) item.scale.fromArray(size)
          else item.scale.setScalar(size)
          item.updateMatrix()
          mesh.setMatrixAt(i, item.matrix)
          mesh.setColorAt(i, tint.set(p?.color ?? color))
        }
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true // null for an empty set
      }
      mesh.arrange(place)
      return mesh
    },

    /** A flat, endless ground. Its texture fits itself to the distance of the camera. */
    ground(color = '#b9b6ae', { grain, rough = 0.95 } = {}) {
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 96), material(color, { rough }))
      mesh.rotation.x = -Math.PI / 2
      mesh.receiveShadow = true
      mesh.material.map = speckle()
      mesh.userData.endless = (reach, distance) => {
        mesh.scale.setScalar(reach)
        mesh.material.map.repeat.setScalar(reach / (grain ?? distance * 0.08))
      }
      scene.add(mesh)
      return mesh
    },

    /** Moving water that mirrors the sky. Its waves fit themselves to the camera, too. */
    water(color = '#2b6c86', { wave } = {}) {
      const mesh = new THREE.Mesh(
        new THREE.CircleGeometry(1, 96),
        new THREE.MeshStandardMaterial({ color, roughness: 0.2, normalMap: ripples() })
      )
      mesh.rotation.x = -Math.PI / 2
      mesh.receiveShadow = true
      mesh.userData.endless = (reach, distance) => {
        mesh.scale.setScalar(reach)
        mesh.material.normalMap.repeat.setScalar(reach / (wave ?? distance * 0.32))
      }
      ambient.push((seconds) => mesh.material.normalMap.offset.set(seconds * 0.012, seconds * 0.02))
      scene.add(mesh)
      return mesh
    },

    /** A band along points on the ground. `route.draw(k)` shows its first part, k from 0 to 1. */
    route(points, color = accent, { width = 1, height = 0.05 } = {}) {
      const curve = new THREE.CatmullRomCurve3(
        points.map((p) => new THREE.Vector3(...p)),
        false,
        'catmullrom',
        0.2
      )
      const steps = Math.max(2, points.length * 24)
      const parts = []
      const spots = curve.getSpacedPoints(steps)
      for (let i = 0; i < steps; i++) {
        const [a, b] = [spots[i], spots[i + 1]]
        const length = a.distanceTo(b)
        const piece = new THREE.BoxGeometry(width, height, length * 1.02)
        piece.applyMatrix4(
          new THREE.Matrix4()
            .lookAt(b, a, new THREE.Vector3(0, 1, 0))
            .setPosition(a.clone().add(b).multiplyScalar(0.5))
        )
        parts.push(piece)
      }
      const group = new THREE.Group()
      const paint = material(color, { rough: 0.5 })
      for (const piece of parts) {
        const mesh = new THREE.Mesh(piece, paint)
        mesh.castShadow = mesh.receiveShadow = true
        group.add(mesh)
      }
      group.draw = (k) => group.children.forEach((m, i) => (m.visible = i < k * steps))
      group.pointAt = (k) => curve.getPointAt(Math.min(1, Math.max(0, k))).toArray()
      scene.add(group)
      return group
    },

    /** Put things into the scene at a place: add(thing, [x, y, z], turn in degrees). */
    add(thing, at = [0, 0, 0], turn = 0) {
      thing.position.fromArray(at)
      thing.rotation.y += THREE.MathUtils.degToRad(turn)
      scene.add(thing)
      return thing
    },
  }
  return kit
}
