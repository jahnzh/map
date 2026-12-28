// Capture recipe for a high-quality reservoir shot, before renderer.render().
// Match camera, relief and ripple phase across dates. Only the selected mask
// and the presence of the illustrated dam differ.
export function reservoirStill(shot, year) {
  if (year !== 1993 && year !== 2013) throw new RangeError('Unknown Landsat observation')
  shot.update(.53, 1.6, false)
  const camera = shot.camera.clone()
  if (year === 1993) {
    shot.update(.2, 1.6, false)
    shot.camera.copy(camera)
    shot.scene.traverse(obj => {
      const uniforms = obj.material?.uniforms
      if (uniforms?.epoch) uniforms.time.value = .53 * 15
    })
  }
  return shot
}
