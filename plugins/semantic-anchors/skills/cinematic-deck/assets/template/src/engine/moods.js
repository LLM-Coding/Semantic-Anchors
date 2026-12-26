// Sky, light and haze. Every mood is bright enough for a projector in a room that is not dark.
// `veil` is the colour behind the line of text; bright moods carry dark text on a light veil.
import * as THREE from 'three'
import { direction } from './camera.js'

const MOODS = {
  day: {
    horizon: '#dcebf5',
    zenith: '#5a9bd0',
    sun: '#fff1da',
    power: 3.4,
    fill: 0.9,
    yaw: -48,
    pitch: 42,
    veil: '#eef5fa',
    bright: true,
  },
  dusk: {
    horizon: '#ffc890',
    zenith: '#5f7fb4',
    sun: '#ffb266',
    power: 4.2,
    fill: 0.95,
    yaw: -62,
    pitch: 24,
    veil: '#2b1f2b',
  },
  night: {
    horizon: '#8199bf',
    zenith: '#2c3f63',
    sun: '#e6ecfb',
    power: 2.6,
    fill: 0.9,
    yaw: 40,
    pitch: 38,
    veil: '#0d1728',
  },
  studio: {
    horizon: '#f3eee4',
    zenith: '#d9d3c7',
    sun: '#ffffff',
    power: 2.6,
    fill: 0.85,
    yaw: -40,
    pitch: 55,
    veil: '#f8f4ec',
    bright: true,
  },
}

function sky({ horizon, zenith, sun, yaw, pitch }) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    uniforms: {
      horizon: { value: new THREE.Color(horizon) },
      zenith: { value: new THREE.Color(zenith) },
      sun: { value: new THREE.Color(sun) },
      toSun: { value: new THREE.Vector3(...direction(yaw, pitch)) },
    },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 horizon, zenith, sun, toSun;
      varying vec3 ray;
      void main() {
        vec3 d = normalize(ray);
        vec3 c = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
        float s = max(dot(d, toSun), 0.0);
        c += sun * (0.28 * pow(s, 6.0) + 0.9 * pow(s, 350.0));
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material)
  dome.renderOrder = -1
  dome.frustumCulled = false
  return dome
}

/** Lights the scene and returns what the engine adjusts once it knows how big the scene is. */
export function light(scene, name = 'day', renderer) {
  const mood = MOODS[name]
  if (!mood) throw new Error(`unknown mood "${name}": use ${Object.keys(MOODS).join(', ')}`)

  const dome = sky(mood)
  scene.add(dome)
  const mirror = new THREE.Scene()
  mirror.add(sky(mood))
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(mirror, 0.02, 0.1, 10).texture
  scene.environmentIntensity = mood.fill
  pmrem.dispose()

  const sun = new THREE.DirectionalLight(mood.sun, mood.power)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  sun.shadow.radius = 3
  scene.add(sun, sun.target)
  scene.fog = new THREE.Fog(mood.horizon, 1, 2)

  return {
    veil: mood.veil,
    bright: Boolean(mood.bright),
    /** @param {THREE.Box3} box - everything the camera ever looks at
     *  @param {number} far - the largest camera distance on this slide */
    fit(box, far) {
      const centre = box.getCenter(new THREE.Vector3())
      const reach = Math.max(box.getSize(new THREE.Vector3()).length() * 0.6, far * 0.35)
      sun.target.position.copy(centre)
      sun.position
        .fromArray(direction(mood.yaw, mood.pitch))
        .multiplyScalar(reach * 3)
        .add(centre)
      Object.assign(sun.shadow.camera, {
        left: -reach,
        right: reach,
        top: reach,
        bottom: -reach,
        near: reach * 0.5,
        far: reach * 6,
      })
      sun.shadow.camera.updateProjectionMatrix()
      sun.shadow.normalBias = reach / 1500
      scene.fog.near = far * 1.05
      scene.fog.far = far * 5
    },
    follow(camera) {
      dome.position.copy(camera.position)
      dome.scale.setScalar(camera.far * 0.5)
    },
  }
}
