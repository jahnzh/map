import * as T from 'three'

export type XYZ = [number, number, number]
export type Label = { text: string; world: XYZ; priority?: number }
export const mix = T.MathUtils.lerp
export const ease = (lo: number, hi: number, p: number) => T.MathUtils.smoothstep(p, lo, hi)
export const ink = 0x252426,
  wood = 0x693a28,
  gold = 0xe1a456,
  tile = 0x445258,
  red = 0xbd3921
export const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
export function grid(cols: number, rows: number, vertex: (u: number, t: number) => XYZ) {
  const g = new T.PlaneGeometry(1, 1, cols, rows)
  const pos = g.attributes.position
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) pos.setXYZ(j * (cols + 1) + i, ...vertex(i / cols, j / rows))
  g.computeVertexNormals()
  return g
}

// World-space grain keeps neighboring stones in register during camera moves.
export function workshop(low: boolean, sky: number, fog: number, span: number) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 1, 0.032, 220)
  scene.background = new T.Color(sky)
  scene.fog = new T.FogExp2(sky, fog)
  const sun = new T.DirectionalLight(0xffdfa8, 3.25)
  sun.position.set(-0.92 * span, 0.94 * span, -0.52 * span)
  sun.castShadow = !low
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, {
    left: -span,
    right: span,
    bottom: -span,
    top: span,
    near: 0.1,
    far: 4 * span,
  })
  sun.shadow.normalBias = 0.0017 * span
  sun.shadow.bias = -0.0003
  scene.add(new T.HemisphereLight(0xf3f5ff, 0x8b5b45, 1.35), sun, sun.target)
  let seed = 9137
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const pick = (a: number[]) => a[Math.floor(rnd() * a.length)]
  const bytes = new Uint8Array(256 * 256)
  for (let i = 0; i < bytes.length; i++) bytes[i] = rnd() * 256
  const grain = new T.DataTexture(bytes, 256, 256, T.RedFormat)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.magFilter = T.LinearFilter
  grain.minFilter = T.LinearMipMapLinearFilter
  grain.generateMipmaps = true
  grain.needsUpdate = true
  const matte = new T.MeshLambertMaterial({ side: T.DoubleSide })
  matte.onBeforeCompile = (s) => {
    s.uniforms.grain = { value: grain }
    s.vertexShader =
      'varying vec3 stone;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `
 vec4 local=vec4(transformed,1.);
 #ifdef USE_INSTANCING
 local=instanceMatrix*local;
 #endif
 stone=(modelMatrix*local).xyz;
 #include <project_vertex>`,
      )
    s.fragmentShader =
      'varying vec3 stone; uniform sampler2D grain;\n' +
      s.fragmentShader.replace(
        '#include <color_fragment>',
        `
 #include <color_fragment>
 vec2 st=stone.xy+stone.z*vec2(.57,.84);
 float f=texture2D(grain,st*.38).r*.48+texture2D(grain,st*.036).r*.24+texture2D(grain,st*vec2(.007,.03)).r*.28;
 diffuseColor.rgb*=.50+f;`,
      )
  }
  const shade = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {},
    vertexShader: `
 varying vec2 q;
 void main(){q=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 q;void main(){gl_FragColor=vec4(.055,.038,.05,.68*pow(max(0.,1.-dot(q,q)),2.));}`,
  })
  const boxGeometry = new T.BoxGeometry()
  const rock = new T.IcosahedronGeometry(0.5)
  const tube = new T.CylinderGeometry(0.5, 0.5, 1, low ? 7 : 10)
  const disc = new T.PlaneGeometry()
  const ring = new T.TorusGeometry(0.5, 0.023, 6, 28)
  const batches = new Map<T.BufferGeometry, { matrix: T.Matrix4; color: number }[]>()
  function stamp(
    g: T.BufferGeometry,
    c: number,
    x: number,
    y: number,
    z: number,
    w = 1,
    h = 1,
    d = 1,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const matrix = new T.Matrix4()
      .makeRotationFromEuler(new T.Euler(rx, ry, rz, 'YXZ'))
      .scale(v(w, h, d))
      .setPosition(x, y, z)
    if (!batches.has(g)) batches.set(g, [])
    batches.get(g)!.push({ matrix, color: c })
    return matrix
  }
  const box = stamp.bind(null, boxGeometry),
    stone = stamp.bind(null, rock),
    hoop = stamp.bind(null, ring),
    post = stamp.bind(null, tube)
  function rod(c: number, a: XYZ, b: XYZ, r: number) {
    const dir = v(...b).sub(v(...a))
    stamp(tube, c, 0, 0, 0)
      .makeRotationFromQuaternion(
        new T.Quaternion().setFromUnitVectors(v(0, 1, 0), dir.clone().normalize()),
      )
      .scale(v(r, dir.length(), r))
      .setPosition(v(...a).addScaledVector(dir, 0.5))
  }
  function shadow(x: number, y: number, z: number, w: number, d: number) {
    stamp(disc, 0, x, y + 0.009, z, w, d, 1, -Math.PI / 2)
  }
  function flush() {
    for (const [g, items] of batches) {
      const m = new T.InstancedMesh(g, g === disc ? shade : matte, items.length)
      items.forEach(({ matrix, color }, i) => {
        m.setMatrixAt(i, matrix)
        if (g !== disc) m.setColorAt(i, new T.Color(color))
      })
      m.receiveShadow = g !== disc
      m.castShadow = g !== disc && g !== rock && g !== ring
      if (g === disc) m.renderOrder = 2
      scene.add(m)
    }
    batches.clear()
  }
  function solid(g: T.BufferGeometry, c: number) {
    const mesh = new T.Mesh(g, matte.clone())
    mesh.material.onBeforeCompile = matte.onBeforeCompile
    mesh.material.color.setHex(c)
    mesh.receiveShadow = mesh.castShadow = true
    scene.add(mesh)
    return mesh
  }
  // The direction of the current is +Z. Highlights break across small wavelets.
  function water(c: number, width: number, length: number, reflections = false) {
    const time = { value: 0 }
    const m = new T.MeshPhongMaterial({ color: c, shininess: 26, specular: 0x867f71 })
    m.customProgramCacheKey = () => String(reflections)
    m.onBeforeCompile = (s) => {
      s.uniforms.tide = time
      s.uniforms.grain = { value: grain }
      s.fragmentShader =
        'uniform float tide; uniform sampler2D grain;\n' +
        s.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `
 #include <normal_fragment_maps>
 vec2 flow=(vec4(-vViewPosition,1.)*viewMatrix).xz+cameraPosition.xz-vec2(0.,tide);
 vec2 ripple=flow*vec2(.013,.055);
 float wave=texture2D(grain,ripple).r*.6+texture2D(grain,ripple*.41+vec2(.007,.026)*tide).r*.4;
 normal=normalize(normal+vec3(wave-.5,wave-.5,0.)*.56);
 float sparkle=smoothstep(.70,.93,wave);
 float beam=exp(-pow(abs(flow.x+1.+wave*1.9)*.72,2.));
 diffuseColor.rgb*=.68+wave*.68;
 diffuseColor.rgb+=vec3(1.,.84,.55)*(sparkle*.25+beam*(.14+sparkle));
 ${
   reflections
     ? `float window=abs(sin(flow.x*.98+wave*.6));
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.032,.047,.044),smoothstep(.78,.93,window)*.8);
 diffuseColor.rgb+=vec3(.76,.23,.06)*smoothstep(.85,1.,window)*wave*wave;`
     : ''
 }`,
        )
    }
    const surface = new T.Mesh(new T.PlaneGeometry(width, length), m)
    surface.rotation.x = -Math.PI / 2
    surface.receiveShadow = true
    scene.add(surface)
    return { surface, time }
  }
  function look(aspect: number, eye: XYZ, target: XYZ, fov = 48) {
    camera.aspect = aspect
    camera.fov = fov
    camera.position.set(...eye)
    camera.lookAt(...target)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  function dispose() {
    const materials = new Set<T.Material>([matte, shade])
    const shapes = new Set<T.BufferGeometry>([boxGeometry, rock, tube, disc, ring])
    scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points) {
        if (o instanceof T.InstancedMesh) o.dispose()
        shapes.add(o.geometry)
        materials.add(o.material)
      }
    })
    shapes.forEach((g) => g.dispose())
    materials.forEach((m) => m.dispose())
    sun.shadow.dispose()
    grain.dispose()
    scene.clear()
  }
  return {
    scene,
    camera,
    low,
    flush,
    look,
    dispose,
    box,
    post,
    stone,
    hoop,
    rod,
    shadow,
    solid,
    rnd,
    pick,
    stamp,
    water,
    sun,
  }
}
export type Studio = ReturnType<typeof workshop>
