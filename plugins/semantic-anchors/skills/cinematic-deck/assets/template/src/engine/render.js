// The renderer with one shared grade for all scenes, and a guard for the frame rate.
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { createGuard } from './quality.js'

// a soft vignette, and one step of noise that keeps skies free of bands
const GRADE = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `
    varying vec2 at;
    void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 at;
    void main() {
      vec3 c = texture2D(tDiffuse, at).rgb;
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
      c *= 1.0 - 0.3 * smoothstep(0.35, 0.95, distance(at, vec2(0.5)));
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      gl_FragColor = vec4(c + (n - 0.5) / 160.0, 1.0);
    }`,
}

// What is given up, in this order, when the machine is too slow.
const LEVELS = [
  { scale: 1.5, bloom: true, shadows: true },
  { scale: 1, bloom: true, shadows: true },
  { scale: 1, bloom: false, shadows: true },
  { scale: 0.75, bloom: false, shadows: true },
  { scale: 0.6, bloom: false, shadows: false },
]

/** `checking`: one picture pixel per screen pixel. `fixed`: never lower the quality. */
export function createRenderer(canvas, { checking, fixed }) {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.NeutralToneMapping
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })
  const composer = new EffectComposer(renderer, target)
  const pass = new RenderPass(null, null)
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.16, 0.6, 0.96)
  composer.addPass(pass)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  composer.addPass(new ShaderPass(GRADE))

  // on a plain display the first two levels are the same; keep only those that differ
  const levels = LEVELS.map((l) => ({ ...l, scale: Math.min(devicePixelRatio, l.scale) })).filter(
    (l, i, all) => i === 0 || JSON.stringify(l) !== JSON.stringify(all[i - 1])
  )
  const guard = createGuard(fixed ? 1 : levels.length)

  function apply() {
    const { scale, bloom: glow, shadows } = levels[guard.level]
    const ratio = checking ? 1 : scale
    composer.setPixelRatio(ratio)
    composer.setSize(innerWidth, innerHeight)
    renderer.setPixelRatio(ratio)
    renderer.setSize(innerWidth, innerHeight, false)
    bloom.enabled = glow
    if (renderer.shadowMap.enabled !== shadows) {
      renderer.shadowMap.enabled = shadows
      pass.scene?.traverse((o) => o.material && (o.material.needsUpdate = true))
    }
  }

  return {
    three: renderer,
    resize: apply,
    draw(scene, camera) {
      pass.scene = scene
      pass.camera = camera
      composer.render()
    },
    /** Called with the time of every animated frame. Returns true if the canvas was resized. */
    watch(ms) {
      const changed = guard.watch(ms)
      if (changed) apply()
      return changed
    },
    info() {
      const gl = renderer.getContext()
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      return {
        gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unknown',
        size: `${canvas.width} x ${canvas.height}`,
        level: guard.level,
      }
    },
  }
}
