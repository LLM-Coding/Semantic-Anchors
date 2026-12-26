// Measurements for check.mjs. Loaded with the deck, used only when it is opened with ?check.
import * as THREE from 'three'

/** Which part of the subject the camera really sees: 1 is all of it, 0 means it is covered. */
export function visiblePart(renderer, stage, camera, names) {
  const [width, height] = [320, 180]
  const target = new THREE.WebGLRenderTarget(width, height)
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false })
  const black = new THREE.MeshBasicMaterial({ color: '#000000', fog: false })
  const subject = new Set()
  for (const name of names) stage.parts[name].traverse((o) => subject.add(o))

  const meshes = []
  stage.scene.traverse((o) => o.isMesh && meshes.push([o, o.material, o.visible, o.instanceColor]))
  const count = () => {
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(stage.scene, camera)
    const pixels = new Uint8Array(width * height * 4)
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
    renderer.setRenderTarget(null)
    let n = 0
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 127) n += 1
    return n
  }

  for (const [mesh] of meshes) {
    mesh.instanceColor = null
    mesh.material = subject.has(mesh) ? white : black
    if (!subject.has(mesh)) mesh.visible = false
  }
  const alone = count()
  for (const [mesh, , visible] of meshes) mesh.visible = visible && mesh.renderOrder !== -1
  const among = count()
  for (const [mesh, material, visible, color] of meshes)
    Object.assign(mesh, { material, visible, instanceColor: color })
  target.dispose()
  return alone === 0 ? 0 : among / alone
}
