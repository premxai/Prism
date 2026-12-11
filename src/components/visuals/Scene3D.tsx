import { Bounds, ContactShadows, Environment, Lightformer, Line, OrbitControls, Outlines, RoundedBox, useBounds } from '@react-three/drei'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { spreadLabels } from '../../shared/labels'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import {
  TEMPLATES,
  cutNormalFacing,
  cutawayParts,
  focusBox,
  partName,
  primExtent,
  resolvePrims,
  spinUnseen,
  type DrawPrim,
  type Motion,
  type SceneState,
  type Turn,
  type Vec3
} from '../../shared/scene'
import { useAskPart } from './askPart'
import { highlightRgb, linearRgb, meshBlobs, mixColors, type BlobMesh } from '../../shared/blob'
import { DOUBLE_SIDED, PART_BUILDERS } from './parts3d'

const DEG = Math.PI / 180
/** Angle so far (radians) of every turning assembly, by its key: parts that share a key stay in step. */
type Angles = Map<string, number>

/** View options every material follows: cutaway planes and X-ray. */
const ViewContext = createContext<{ clip: THREE.Plane[]; xray: boolean }>({ clip: [], xray: false })

/**
 * A 3D scene from validated primitives / templates (shared/scene.ts). Parts grow in, glow when
 * highlighted, move (spin, oscillate, swing, meshing gears) and can be clicked to ask about
 * them. The camera glides to whatever the lesson focuses on; a cutaway plane or X-ray lets
 * you look inside; the model can be saved as a .glb file.
 */
export function Scene3D({
  state,
  title
}: {
  state: SceneState
  title?: string
}): React.JSX.Element {
  const ask = useAskPart()
  const template = state.spec.template
  const specs = template ? TEMPLATES[template].params : {}
  const [values, setValues] = useState<Record<string, number>>(() => ({ ...(state.spec.params ?? {}) }))
  const all = useMemo(() => resolvePrims(state, values), [state, values])
  const allPrims = all.filter((p) => p.kind !== 'label')
  const labels = all.filter((p) => p.kind === 'label')
  const labelEls = useRef(new Map<string, HTMLDivElement>())
  const [hover, setHover] = useState<string | null>(null)
  // The toolbar cutaway: off, or the normal it was switched on with (facing the camera then).
  const [userCut, setUserCut] = useState<Vec3 | null>(null)
  const toCamera = useRef<Vec3>([0, 0, 1])
  const [xray, setXray] = useState(false)
  const exportRef = useRef<(() => void) | null>(null)
  const angles = useRef<Angles>(new Map()).current
  // The whole-model turntable, for the parts drawn as one melted surface.
  const table = all.find((p) => p.carry?.[0]?.key === 'all')?.carry?.[0]
  const pick = (p: DrawPrim): void => ask?.(partName(p, all))
  const hovered = hover ? all.find((p) => p.id === hover) : undefined

  // Cutaway: a plane through the model's centre (from the lesson, or the toolbar toggle) that
  // removes the half facing the camera. Only the casings are sliced, so the working parts inside
  // stay whole; a model without casings (an organ) is sliced right through, with solid caps.
  const centre = useMemo((): Vec3 => focusBox(all, 'all')?.centre ?? ([0, 0, 0] as Vec3), [all])
  const lessonCut = useMemo(
    () => (state.cutaway ? cutNormalFacing(state.cutaway, toCamera.current) : null),
    [state.cutaway?.join(',')]
  )
  const cutNormal = lessonCut ?? userCut
  const cutSet = useMemo(() => (cutNormal ? cutawayParts(allPrims) : null), [cutNormal !== null, all])
  const prims = cutSet ? allPrims.map((p) => (cutSet === 'all' || cutSet.has(p.id) ? { ...p, cut: true, shell: false } : p)) : allPrims
  const caps = cutSet === 'all'
  const clip = useMemo(() => {
    if (!cutNormal) return []
    const n = new THREE.Vector3(...cutNormal).normalize()
    return [new THREE.Plane(n, -n.dot(new THREE.Vector3(...centre)))]
  }, [cutNormal?.join(','), centre.join(',')])
  // The cut face of a cutaway: the parts' average colour, lightened (like a cross-section).
  const capColor = useMemo(() => {
    const solid = all.filter((p) => p.visible && p.kind !== 'label' && p.kind !== 'arrow' && p.kind !== 'line' && p.kind !== 'tube')
    const c = new THREE.Color(0, 0, 0)
    for (const p of solid) c.add(new THREE.Color(p.color ?? '#8a8f9c'))
    if (solid.length) c.multiplyScalar(1 / solid.length)
    return `#${c.lerp(new THREE.Color('#ffffff'), 0.25).getHexString()}`
  }, [all])
  // Focus on a small part still shows some of its surroundings (a third of the model at least).
  const whole = focusBox(all, 'all')
  const focusHit = state.focus ? focusBox(all, state.focus) : null
  const focus = focusHit ? { ...focusHit, radius: Math.max(focusHit.radius, (whole?.radius ?? 0) * 0.35) } : null
  // A soft shadow on the floor under the model (designs only; templates have their own ground).
  const ground = useMemo(() => {
    const box = focusBox(all, 'all')
    const solid = all.filter((p) => p.visible && p.kind !== 'label' && p.kind !== 'arrow' && p.kind !== 'line')
    if (!box || solid.length === 0) return null
    const y = Math.min(...solid.map((p) => p.pos[1] - primExtent(p) / 2)) - 0.02
    return { centre: box.centre, radius: box.radius, y }
  }, [all])
  const focusKey = state.focus && focus ? `${state.focus}@${focus.centre.map((v) => v.toFixed(1)).join(',')}` : ''

  return (
    <div className="scene3d">
      <div className="scene-canvas">
        <Canvas
          camera={{ position: [0, 4.5, 11], fov: 45 }}
          dpr={[1, 2]}
          gl={{ localClippingEnabled: true, preserveDrawingBuffer: false, stencil: true }}
        >
          <Studio />
          {!template && ground && (
            <ContactShadows
              position={[ground.centre[0], ground.y, ground.centre[2]]}
              scale={ground.radius * 4}
              far={ground.radius * 2}
              blur={2.4}
              opacity={0.45}
              resolution={512}
              frames={Infinity}
            />
          )}
          <ViewContext.Provider value={{ clip, xray }}>
            {/* Framing is Refit's job: Bounds' own fit would measure half-grown parts. */}
            <Bounds clip margin={1.25}>
              <group name="model">
                <MotionClock prims={all} angles={angles} />
                {prims
                  .filter((p) => p.kind !== 'blob')
                  .map((p) => (
                    <Appear
                      key={p.id}
                      prim={p.id === hover ? { ...p, highlighted: true } : p}
                      onPick={p.visible ? pick : undefined}
                      onHover={setHover}
                      angles={angles}
                    />
                  ))}
                <Turned turn={table} angles={angles}>
                  <BlobGroups prims={prims.map((p) => (p.id === hover ? { ...p, highlighted: true } : p))} onPick={pick} onHover={setHover} />
                </Turned>
              </group>
              {!template && !focusKey && <Refit prims={prims} />}
              {focus && <FocusCamera version={focusKey} centre={focus.centre} radius={focus.radius} />}
            </Bounds>
          </ViewContext.Provider>
          <OrbitControls makeDefault enablePan={false} minDistance={0.5} maxDistance={80} target={[0, 1.5, 0]} />
          <CameraWatch centre={centre} out={toCamera} />
          {clip.length > 0 && caps && <CutCaps plane={clip[0]} color={capColor} size={(whole?.radius ?? 5) * 4} />}
          <LabelProjector labels={labels} els={labelEls.current} angles={angles} />
          <Exporter exportRef={exportRef} filename={title || 'model'} />
        </Canvas>
        {/* Labels are plain DOM text over the canvas, positioned each frame from their 3D point. */}
        <div className="scene-labels">
          {labels.map((p) => (
            <div
              key={p.id}
              ref={(el) => {
                if (el) labelEls.current.set(p.id, el)
                else labelEls.current.delete(p.id)
              }}
              className={`scene-label${p.highlighted ? ' hl' : ''}${p.visible ? '' : ' hidden'}`}
            >
              {p.text}
            </div>
          ))}
        </div>
        <div className="scene-tools">
          <button type="button" className={cutNormal ? 'on' : ''} onClick={() => setUserCut((v) => (v || lessonCut ? null : cutNormalFacing(null, toCamera.current)))} title="Cut the model open">
            Cutaway
          </button>
          <button type="button" className={xray ? 'on' : ''} onClick={() => setXray((v) => !v)} title="See through the outer parts">
            X-ray
          </button>
          <button type="button" onClick={() => exportRef.current?.()} title="Save as a 3D file (.glb)">
            Save 3D
          </button>
        </div>
        {hovered && <div className="scene-tip">{partName(hovered, all)}{ask ? ' · click to ask' : ''}</div>}
        <p className="scene-hint">Drag to rotate · scroll to zoom{ask ? ' · click a part to ask about it' : ''}</p>
      </div>
      {Object.keys(specs).length > 0 && (
        <div className="graph-sliders">
          {Object.entries(specs).map(([name, s]) => (
            <label key={name}>
              <span className="slider-name">
                {s.label} = {round(values[name] ?? s.value)}
                {s.unit && s.unit !== '°' ? ` ${s.unit}` : (s.unit ?? '')}
              </span>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={(s.max - s.min) / 200}
                value={values[name] ?? s.value}
                onChange={(e) => setValues((v) => ({ ...v, [name]: Number(e.target.value) }))}
                aria-label={s.label}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

/** Keeps the direction from the model's centre to the camera, for cutting the side you face. */
function CameraWatch({ centre, out }: { centre: Vec3; out: React.MutableRefObject<Vec3> }): null {
  const { camera } = useThree()
  useFrame(() => {
    out.current = [camera.position.x - centre[0], camera.position.y - centre[1], camera.position.z - centre[2]]
  })
  return null
}

/**
 * Re-frames the camera when parts are added, moved or exploded, or the canvas changes size.
 * The box comes from each part's final position and size, never from the meshes: those are
 * still growing in, and a slow frame would leave the camera inside the model.
 */
function Refit({ prims }: { prims: DrawPrim[] }): null {
  const bounds = useBounds()
  const size = useThree((s) => s.size)
  const shown = prims.filter((p) => p.visible && p.kind !== 'label')
  const version = shown.map((p) => `${p.id}@${p.pos.join(',')}:${primExtent(p)}`).join('|')
  useEffect(() => {
    if (shown.length === 0) return
    const box = new THREE.Box3()
    for (const p of shown) {
      const half = primExtent(p) / 2
      for (const [x, y, z] of [p.pos, ...(p.points ?? []), ...(p.to ? [p.to] : [])]) {
        box.expandByPoint(new THREE.Vector3(x - half, y - half, z - half))
        box.expandByPoint(new THREE.Vector3(x + half, y + half, z + half))
      }
    }
    bounds.refresh(box).clip().fit()
  }, [version, bounds, size.width, size.height])
  return null
}

/** Glides the camera to frame one part or subsystem, keeping the current viewing angle. */
function FocusCamera({ version, centre, radius }: { version: string; centre: Vec3; radius: number }): null {
  const bounds = useBounds()
  const { camera, controls } = useThree()
  useEffect(() => {
    const target = new THREE.Vector3(...centre)
    const from = (controls as unknown as { target?: THREE.Vector3 } | null)?.target ?? new THREE.Vector3()
    const dir = camera.position.clone().sub(from).normalize()
    if (dir.lengthSq() < 1e-6) dir.set(0, 0.4, 1).normalize()
    const fov = ((camera as THREE.PerspectiveCamera).fov ?? 45) * DEG
    const dist = Math.max(1.2, (radius * 1.15) / Math.tan(fov / 2)) // the radius is already generous
    const t = setTimeout(() => {
      bounds.to({ position: target.clone().add(dir.multiplyScalar(dist)).toArray() as Vec3, target: centre })
    }, 350)
    return () => clearTimeout(t)
  }, [version])
  return null
}

/** Projects each label's 3D point to the canvas every frame and moves its DOM element there. */
function LabelProjector({ labels, els, angles }: { labels: DrawPrim[]; els: Map<string, HTMLDivElement>; angles: Angles }): null {
  const { camera, size } = useThree()
  const v = useMemo(() => new THREE.Vector3(), [])
  const axis = useMemo(() => new THREE.Vector3(), [])
  const pivot = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ clock }) => {
    // Project every label, then push overlapping ones apart (sizes are read before any write).
    const shown: { el: HTMLDivElement; x: number; y: number; w: number; h: number }[] = []
    for (const p of labels) {
      const el = els.get(p.id)
      if (!el) continue
      v.set(...p.pos)
      // A label follows its part up and down, and rides the turntable with the model.
      if (p.oscillate) {
        const k = wave(p.oscillate, clock.elapsedTime)
        v.set(p.pos[0] + p.oscillate.amp[0] * k, p.pos[1] + p.oscillate.amp[1] * k, p.pos[2] + p.oscillate.amp[2] * k)
      }
      for (let i = (p.carry?.length ?? 0) - 1; i >= 0; i--) {
        const c = p.carry![i]
        v.sub(pivot.set(...c.pivot)).applyAxisAngle(axis.set(...c.spin).normalize(), angles.get(c.key) ?? 0).add(pivot)
      }
      v.project(camera)
      if (v.z > 1) {
        el.style.visibility = 'hidden'
        continue
      }
      shown.push({ el, x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height, w: el.offsetWidth, h: el.offsetHeight })
    }
    const ys = spreadLabels(shown)
    shown.forEach((s, i) => {
      s.el.style.transform = `translate(${s.x}px, ${ys[i]}px) translate(-50%, -50%)`
      s.el.style.visibility = ''
    })
  })
  return null
}

/**
 * Fills the cut face of a cutaway, so a sliced model looks solid (like a cross-section)
 * instead of hollow shells. The classic stencil trick: after the normal frame, the model's
 * back faces add 1 and its front faces subtract 1 in the stencil buffer (both clipped by the
 * plane); where the count isn't zero, the plane is inside solid material, so the cap plane is
 * drawn there. Hollow chambers stay open. Takes over rendering only while a cut is active.
 */
function CutCaps({ plane, color, size }: { plane: THREE.Plane; color: string; size: number }): null {
  const { gl, scene, camera } = useThree()
  const stencil = useMemo(() => {
    const make = (side: THREE.Side, op: THREE.StencilOp): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({
        side,
        colorWrite: false,
        depthWrite: false,
        depthTest: false,
        stencilWrite: true,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilFail: op,
        stencilZFail: op,
        stencilZPass: op
      })
    return { back: make(THREE.BackSide, THREE.IncrementWrapStencilOp), front: make(THREE.FrontSide, THREE.DecrementWrapStencilOp) }
  }, [])
  const cap = useMemo(() => {
    const world = new THREE.Scene()
    const sun = new THREE.DirectionalLight(0xffffff, 0.6)
    sun.position.set(6, 9, 7)
    world.add(new THREE.AmbientLight(0xffffff, 0.9), sun)
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.9,
        side: THREE.DoubleSide,
        stencilWrite: true,
        stencilRef: 0,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.ReplaceStencilOp,
        stencilZFail: THREE.ReplaceStencilOp,
        stencilZPass: THREE.ReplaceStencilOp
      })
    )
    world.add(mesh)
    return { world, mesh }
  }, [])
  useEffect(() => {
    ;(cap.mesh.material as THREE.MeshStandardMaterial).color.set(color)
  }, [color, cap])
  useEffect(
    () => () => {
      stencil.back.dispose()
      stencil.front.dispose()
      cap.mesh.geometry.dispose()
      ;(cap.mesh.material as THREE.Material).dispose()
    },
    [stencil, cap]
  )
  useFrame(() => {
    gl.render(scene, camera) // the normal frame (priority 1 means we render it ourselves)
    const model = scene.getObjectByName('model')
    if (!model) return
    // Solid parts only: lines, outlines (shader materials) and flat planes would upset the count.
    const parts: [THREE.Mesh, THREE.Material | THREE.Material[]][] = []
    model.traverseVisible((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh || Array.isArray(m.material) || (m.material as THREE.ShaderMaterial).isShaderMaterial) return
      if (m.geometry.type === 'PlaneGeometry') return
      if (!(m.material as THREE.Material).clippingPlanes?.length) return // not sliced (arrows, parts inside)
      parts.push([m, m.material])
    })
    stencil.back.clippingPlanes = [plane]
    stencil.front.clippingPlanes = [plane]
    const autoClear = gl.autoClear
    gl.autoClear = false
    gl.clearStencil()
    for (const [m] of parts) m.material = stencil.back
    gl.render(model, camera)
    for (const [m] of parts) m.material = stencil.front
    gl.render(model, camera)
    for (const [m, mat] of parts) m.material = mat
    // The cap: a big square lying in the cut plane, drawn only where the count isn't zero.
    plane.coplanarPoint(cap.mesh.position)
    cap.mesh.lookAt(cap.mesh.position.clone().add(plane.normal))
    cap.mesh.scale.setScalar(size)
    gl.render(cap.world, camera)
    gl.autoClear = autoClear
  }, 1)
  return null
}

/** Lights and studio reflections for metal/glass, generated locally (no HDR download). */
export function Studio(): React.JSX.Element {
  return (
    <>
      <color attach="background" args={['#fbfbf7']} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[6, 9, 7]} intensity={1.1} />
      <directionalLight position={[-6, 4, -4]} intensity={0.35} />
      <Environment resolution={128}>
        <Lightformer intensity={2} position={[0, 6, 0]} scale={[12, 12, 1]} rotation-x={Math.PI / 2} />
        <Lightformer intensity={1} position={[-8, 2, 4]} scale={[6, 4, 1]} rotation-y={Math.PI / 2} />
        <Lightformer intensity={1} position={[8, 2, -4]} scale={[6, 4, 1]} rotation-y={-Math.PI / 2} />
      </Environment>
    </>
  )
}

/** Saves the visible model as a binary glTF (.glb) file. */
function Exporter({ exportRef, filename }: { exportRef: React.MutableRefObject<(() => void) | null>; filename: string }): null {
  const { scene } = useThree()
  useEffect(() => {
    exportRef.current = () => {
      const model = scene.getObjectByName('model')
      if (!model) return
      new GLTFExporter().parse(
        model,
        (result) => {
          const blob = new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(blob)
          a.download = `${filename.replace(/[^\w -]+/g, '').trim().slice(0, 60) || 'model'}.glb`
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 5000)
        },
        () => {},
        { binary: true, onlyVisible: true }
      )
    }
    return () => {
      exportRef.current = null
    }
  }, [scene, filename])
  return null
}

function round(v: number): string {
  return Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)
}

/** Value of a periodic motion at time t (seconds). */
function wave(m: Motion, t: number): number {
  return Math.sin((2 * Math.PI * t) / m.period + m.phase * DEG)
}

/**
 * Advances the angle of everything that turns (once per frame, before the parts are placed), so
 * every part of an assembly, and parts added to it later, read the same angle.
 */
function MotionClock({ prims, angles }: { prims: DrawPrim[]; angles: Angles }): null {
  const speeds = useMemo(() => {
    const out = new Map<string, number>()
    for (const p of prims) {
      if (p.spin && p.turn !== undefined && !p.swing) out.set(p.turn, Math.hypot(...p.spin))
      for (const c of p.carry ?? []) out.set(c.key, Math.hypot(...c.spin))
    }
    return out
  }, [prims])
  useFrame((_, dt) => {
    for (const [key, speed] of speeds) angles.set(key, ((angles.get(key) ?? 0) + speed * DEG * dt) % (2 * Math.PI))
  }, -1)
  return null
}

/** Turns its children about a pivot by the angle the whole assembly shares (see Turn). */
function Turned({ turn, angles, children }: { turn?: Turn; angles: Angles; children: React.ReactNode }): React.JSX.Element {
  const ref = useRef<THREE.Group>(null)
  const axis = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const g = ref.current
    if (!g) return
    if (!turn) g.quaternion.identity()
    else g.quaternion.setFromAxisAngle(axis.set(...turn.spin).normalize(), angles.get(turn.key) ?? 0)
  })
  const pivot: Vec3 = turn?.pivot ?? [0, 0, 0]
  return (
    <group position={pivot}>
      <group ref={ref}>
        <group position={[-pivot[0], -pivot[1], -pivot[2]]}>{children}</group>
      </group>
    </group>
  )
}

/**
 * Grows a part in when it becomes visible (and shrinks it away when hidden), and runs its
 * motion: spin (continuous), swing (back and forth about the pivot), oscillate (back and forth
 * along a vector). Parts stay mounted either way.
 */
function Appear({
  prim,
  onPick,
  onHover,
  angles
}: {
  prim: DrawPrim
  onPick?: (p: DrawPrim) => void
  onHover?: (id: string | null) => void
  angles: Angles
}): React.JSX.Element | null {
  const group = useRef<THREE.Group>(null)
  const mover = useRef<THREE.Group>(null)
  const spinner = useRef<THREE.Group>(null)
  const scale = useRef(0.001)
  const spinAxis = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ clock }, dt) => {
    const g = group.current
    if (!g) return
    const target = prim.visible ? 1 : 0.001
    scale.current += (target - scale.current) * Math.min(1, dt * 7)
    g.scale.setScalar(scale.current)
    g.visible = scale.current > 0.01
    const t = clock.elapsedTime
    const m = mover.current
    if (m) {
      const o = prim.oscillate
      const k = o ? wave(o, t) : 0
      m.position.set(o ? o.amp[0] * k : 0, o ? o.amp[1] * k : 0, o ? o.amp[2] * k : 0)
    }
    const s = spinner.current
    if (s) {
      if (prim.swing) {
        const k = wave(prim.swing, t)
        s.rotation.set(prim.swing.amp[0] * DEG * k, prim.swing.amp[1] * DEG * k, prim.swing.amp[2] * DEG * k)
      } else if (prim.spin && prim.turn !== undefined) {
        // Turn about the spin vector's own direction (a fan's axle, however it is oriented), by
        // the angle its whole assembly shares, so parts that turn together never drift apart.
        const [x, y, z] = prim.spin
        const speed = Math.hypot(x, y, z)
        if (speed > 0) s.quaternion.setFromAxisAngle(spinAxis.set(x / speed, y / speed, z / speed), angles.get(prim.turn) ?? 0)
      }
    }
  })

  // Arrows and lines grow out of their start point; other parts grow around their centre.
  const anchor = prim.kind === 'arrow' || prim.kind === 'line' ? prim.pos : [0, 0, 0]
  // A spinning/swinging subsystem turns as one assembly about its shared pivot.
  const pivot = prim.pivot ?? prim.pos
  const events = onPick
    ? {
        onClick: (e: ThreeEvent<MouseEvent>) => {
          if (e.delta > 4) return // that was a drag to rotate, not a click
          e.stopPropagation()
          onPick(prim)
        },
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          onHover?.(prim.id)
          document.body.style.cursor = 'pointer'
        },
        onPointerOut: () => {
          onHover?.(null)
          document.body.style.cursor = ''
        }
      }
    : {}
  return (
    <group ref={group} position={anchor as Vec3} {...events}>
      <group position={[-anchor[0], -anchor[1], -anchor[2]]}>
        {/* What carries the part (turntable, then the subsystem it rides on), then its own motion. */}
        <Turned turn={prim.carry?.[0]} angles={angles}>
          <Turned turn={prim.carry?.[1]} angles={angles}>
            <group ref={mover}>
              <group position={pivot}>
                <group ref={spinner}>
                  <group position={[-pivot[0], -pivot[1], -pivot[2]]} name={`part:${prim.id}`}>
                    <Shape prim={prim} />
                    {prim.visible && spinUnseen(prim) && <SpinMark prim={prim} />}
                  </group>
                </group>
              </group>
            </group>
          </Turned>
        </Turned>
      </group>
    </group>
  )
}

/** A painted stripe along a turning shaft and across its ends, so the eye can see it turn. */
function SpinMark({ prim: p }: { prim: DrawPrim }): React.JSX.Element {
  const { clip } = useContext(ViewContext)
  const [r = 0.5, h = 1] = p.size ?? []
  const rot = (p.rot ?? [0, 0, 0]).map((d) => d * DEG) as Vec3
  const w = Math.max(0.02, r * 0.3)
  const t = Math.max(0.01, r * 0.06)
  const paint = <meshStandardMaterial color="#2f3640" roughness={0.6} clippingPlanes={p.cut ? clip : undefined} />
  return (
    <group position={p.pos} rotation={rot}>
      <mesh position={[r, 0, 0]}>
        <boxGeometry args={[t, h, w]} />
        {paint}
      </mesh>
      {[h / 2, -h / 2].map((y) => (
        <mesh key={y} position={[r / 2, y, 0]}>
          <boxGeometry args={[r, t, w]} />
          {paint}
        </mesh>
      ))}
    </group>
  )
}

export function Shape({ prim: p }: { prim: DrawPrim }): React.JSX.Element | null {
  const rot = (p.rot ?? [0, 0, 0]).map((d) => d * DEG) as Vec3
  const color = p.color ?? '#8a8f9c'
  const mat = (
    <>
      <Material color={color} highlighted={p.highlighted} dashed={p.dashed} kind={p.material} double={DOUBLE_SIDED.has(p.kind)} shell={p.shell} cut={p.cut} />
      {/* The part being explained (or hovered) gets an orange outline. */}
      {p.highlighted && <Outlines thickness={Math.min(0.06, Math.max(0.012, primExtent(p) * 0.02))} color="#ff8a1f" />}
    </>
  )
  const s = p.size ?? []
  switch (p.kind) {
    case 'box':
      return (
        <mesh position={p.pos} rotation={rot}>
          <boxGeometry args={[s[0] ?? 1, s[1] ?? s[0] ?? 1, s[2] ?? s[0] ?? 1]} />
          {mat}
        </mesh>
      )
    case 'rbox': {
      const [w = 1, h = w, d = w] = s
      return (
        <RoundedBox args={[w, h, d]} radius={Math.min(w, h, d) * 0.15} smoothness={4} position={p.pos} rotation={rot}>
          {mat}
        </RoundedBox>
      )
    }
    case 'sphere':
      return (
        <mesh position={p.pos}>
          <sphereGeometry args={[s[0] ?? 0.5, 32, 16]} />
          {mat}
        </mesh>
      )
    case 'cylinder':
      return (
        <mesh position={p.pos} rotation={rot}>
          <cylinderGeometry args={[s[0] ?? 0.5, s[0] ?? 0.5, s[1] ?? 1, 32]} />
          {mat}
        </mesh>
      )
    case 'cone':
      return (
        <mesh position={p.pos} rotation={rot}>
          <coneGeometry args={[s[0] ?? 0.5, s[1] ?? 1, 32]} />
          {mat}
        </mesh>
      )
    case 'plane':
      return (
        <mesh position={p.pos} rotation={[-Math.PI / 2 + rot[0], rot[1], rot[2]]}>
          <planeGeometry args={[s[0] ?? 10, s[1] ?? s[0] ?? 10]} />
          <meshStandardMaterial color={color} side={THREE.DoubleSide} />
        </mesh>
      )
    case 'wedge':
      return <Wedge p={p} rot={rot} mat={mat} />
    case 'arrow':
      return p.to ? <Arrow from={p.pos} to={p.to} color={color} highlighted={p.highlighted} dashed={p.dashed} /> : null
    case 'line':
      return <PathLine points={p.points ?? [p.pos, p.to ?? p.pos]} color={color} p={p} />
    case 'torus':
      return (
        <mesh position={p.pos} rotation={rot}>
          <torusGeometry args={[s[0] ?? 1, s[1] ?? 0.25, 16, 48]} />
          {mat}
        </mesh>
      )
    case 'capsule':
      return (
        <mesh position={p.pos} rotation={rot}>
          <capsuleGeometry args={[s[0] ?? 0.4, s[1] ?? 1, 8, 20]} />
          {mat}
        </mesh>
      )
    case 'extrude':
    case 'lathe':
    case 'tube':
    case 'gear':
    case 'fan':
    case 'wheel':
    case 'spring':
    case 'bolt':
    case 'chip':
    case 'wing':
    case 'piston':
    case 'rod':
    case 'motor':
      return (
        <>
          <Custom p={p} rot={rot} mat={mat} />
          {p.kind === 'tube' && p.flow && p.points && <PathLine points={p.points} color="#ffffff" p={p} overlay />}
        </>
      )
    case 'label':
      return null // drawn by the DOM label overlay
    case 'blob':
      return null // drawn together with its group by BlobGroups
  }
}

/**
 * Organic blob parts: every group (same parent) is meshed into one smooth surface and
 * split back into one mesh per blob, so each stays clickable and can be highlighted.
 */
export function BlobGroups({
  prims,
  onPick,
  onHover
}: {
  prims: DrawPrim[]
  onPick?: (p: DrawPrim) => void
  onHover?: (id: string | null) => void
}): React.JSX.Element {
  const groups = new Map<string, DrawPrim[]>()
  for (const p of prims) {
    if (p.kind !== 'blob' || !p.visible) continue
    const key = p.parent ?? ''
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  return (
    <>
      {[...groups].map(([key, blobs]) => (
        <BlobGroup key={key || '_'} blobs={blobs} onPick={onPick} onHover={onHover} />
      ))}
    </>
  )
}

function BlobGroup({
  blobs,
  onPick,
  onHover
}: {
  blobs: DrawPrim[]
  onPick?: (p: DrawPrim) => void
  onHover?: (id: string | null) => void
}): React.JSX.Element {
  // Re-mesh only when the shape changes (not on highlight or hover).
  const shapeKey = JSON.stringify(blobs.map((b) => [b.id, b.pos, b.size, b.rot, b.points, b.wall, b.blend, b.color]))
  const geometries = useMemo(() => {
    const meshes = meshBlobs(blobs)
    const out = new Map<string, { g: THREE.BufferGeometry; mesh: BlobMesh }>()
    for (const [id, m] of meshes) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3))
      g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3))
      g.setIndex(new THREE.BufferAttribute(m.index, 1))
      g.computeBoundingSphere()
      out.set(id, { g, mesh: m })
    }
    return out
  }, [shapeKey])
  useEffect(() => () => geometries.forEach(({ g }) => g.dispose()), [geometries])
  // Highlight = a lighter, warmer colour mixed in with the same soft weights as the base
  // colours, so it fades into the neighbouring parts instead of stopping at a jagged edge.
  // Everything highlighted (a new model's first step) means nothing stands out: plain colours.
  const lit = blobs.every((b) => b.highlighted) ? blobs.map(() => false) : blobs.map((b) => b.highlighted)
  const highlightKey = lit.map((h) => (h ? '1' : '0')).join('')
  useEffect(() => {
    const rgbs = blobs.map((b, i) => (lit[i] ? highlightRgb(linearRgb(b.color)) : linearRgb(b.color)))
    for (const { g, mesh } of geometries.values()) {
      g.setAttribute('color', new THREE.BufferAttribute(mixColors(mesh, rgbs), 3))
    }
  }, [geometries, highlightKey])
  return (
    <>
      {blobs.map((b) => {
        const g = geometries.get(b.id)?.g
        if (!g) return null
        const events = onPick
          ? {
              onClick: (e: ThreeEvent<MouseEvent>) => {
                if (e.delta > 4) return
                e.stopPropagation()
                onPick(b)
              },
              onPointerOver: (e: ThreeEvent<PointerEvent>) => {
                e.stopPropagation()
                onHover?.(b.id)
                document.body.style.cursor = 'pointer'
              },
              onPointerOut: () => {
                onHover?.(null)
                document.body.style.cursor = ''
              }
            }
          : {}
        return (
          <mesh key={b.id} geometry={g} {...events}>
            <Material color={b.color ?? '#c9504a'} highlighted={false} kind={b.material ?? 'plastic'} double vertexColors cut={b.cut} />
          </mesh>
        )
      })}
    </>
  )
}

/** A line along points; with `flow`, its dashes move along it (air, current, blood…). */
function PathLine({ points, color, p, overlay }: { points: Vec3[]; color: string; p: DrawPrim; overlay?: boolean }): React.JSX.Element {
  const ref = useRef<{ material?: { dashOffset: number } }>(null)
  useFrame((_, dt) => {
    if (p.flow && ref.current?.material) ref.current.material.dashOffset -= dt * 1.2
  })
  const flowing = !!p.flow
  return (
    <Line
      ref={ref as never}
      points={points}
      color={color}
      lineWidth={overlay ? 2 : p.highlighted ? 4 : 2.5}
      dashed={flowing || p.dashed}
      dashSize={flowing ? 0.35 : 0.2}
      gapSize={flowing ? 0.25 : 0.12}
      transparent={overlay}
      opacity={overlay ? 0.85 : 1}
    />
  )
}

const MATERIAL_LOOK = {
  matte: { roughness: 0.85, metalness: 0 },
  plastic: { roughness: 0.4, metalness: 0 },
  metal: { roughness: 0.28, metalness: 0.85 },
  glass: { roughness: 0.05, metalness: 0.1 },
  glow: { roughness: 0.5, metalness: 0 },
  rubber: { roughness: 0.95, metalness: 0 },
  chrome: { roughness: 0.06, metalness: 1 }
} as const

const NO_CLIP: THREE.Plane[] = []

function Material({
  color,
  highlighted,
  dashed,
  kind = 'matte',
  double = false,
  vertexColors = false,
  shell = false,
  cut = false
}: {
  color: string
  highlighted: boolean
  dashed?: boolean
  kind?: keyof typeof MATERIAL_LOOK
  double?: boolean
  /** The geometry carries its own colours (blobs); `color` is then only the highlight glow. */
  vertexColors?: boolean
  /** A casing around the part being explained: see-through for this step. */
  shell?: boolean
  /** Sliced by the cutaway (casings; everything in a model without casings). */
  cut?: boolean
}): React.JSX.Element {
  const view = useContext(ViewContext)
  const clip = cut ? view.clip : NO_CLIP
  const xray = view.xray
  const ref = useRef<THREE.MeshStandardMaterial>(null)
  const base = kind === 'glow' ? 0.8 : 0
  useFrame(({ clock }) => {
    if (ref.current) ref.current.emissiveIntensity = highlighted ? base + 0.35 + 0.25 * Math.sin(clock.elapsedTime * 5) : base
  })
  const glass = kind === 'glass'
  // X-ray: everything see-through except the highlighted part, so you can see inside.
  const seeThrough = (xray && !highlighted) || shell
  return (
    <meshStandardMaterial
      ref={ref}
      color={vertexColors ? '#ffffff' : color}
      vertexColors={vertexColors}
      emissive={highlighted || kind === 'glow' ? color : '#000000'} // glow in its own colour
      transparent={dashed || glass || seeThrough}
      opacity={shell ? 0.22 : seeThrough ? 0.18 : glass ? 0.35 : dashed ? 0.55 : 1}
      depthWrite={!seeThrough}
      // A sliced casing is matte, so its inside walls catch the light instead of mirroring nothing (black).
      roughness={clip.length > 0 ? Math.max(0.65, MATERIAL_LOOK[kind].roughness) : MATERIAL_LOOK[kind].roughness}
      metalness={clip.length > 0 ? Math.min(0.2, MATERIAL_LOOK[kind].metalness) : MATERIAL_LOOK[kind].metalness}
      side={glass || double || clip.length > 0 ? THREE.DoubleSide : THREE.FrontSide}
      clippingPlanes={clip}
      clipShadows
    />
  )
}

/** Generated geometry: extrude, lathe, tube, and the ready-made parts (gear, fan, wheel…). */
function Custom({ p, rot, mat }: { p: DrawPrim; rot: Vec3; mat: React.JSX.Element }): React.JSX.Element | null {
  const key = JSON.stringify([p.kind, p.points, p.depth, p.size, p.n, p.twist])
  const geometry = useMemo(() => {
    const pts = p.points ?? []
    try {
      const build = PART_BUILDERS[p.kind]
      if (build) return build(p)
      if (p.kind === 'extrude') {
        const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))
        const depth = p.depth ?? 0.2
        const g = new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: true,
          bevelSize: Math.min(0.03, depth / 4),
          bevelThickness: Math.min(0.03, depth / 4),
          bevelSegments: 2
        })
        g.translate(0, 0, -depth / 2)
        return g
      }
      if (p.kind === 'lathe') {
        return new THREE.LatheGeometry(
          pts.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)),
          40
        )
      }
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
      return new THREE.TubeGeometry(curve, Math.max(16, pts.length * 10), p.size?.[0] ?? 0.05, 10, false)
    } catch {
      return null
    }
  }, [key])
  useEffect(() => () => geometry?.dispose(), [geometry])
  if (!geometry) return null
  // Tubes are drawn in world coordinates along their path; the others sit at pos with rot.
  return p.kind === 'tube' ? (
    <mesh geometry={geometry}>{mat}</mesh>
  ) : (
    <mesh position={p.pos} rotation={rot} geometry={geometry}>
      {mat}
    </mesh>
  )
}

/** Right-triangle prism: the slope rises from (-w/2, 0) to (w/2, h); depth d along z. */
function Wedge({ p, rot, mat }: { p: DrawPrim; rot: Vec3; mat: React.JSX.Element }): React.JSX.Element {
  const [w, h, d] = [p.size?.[0] ?? 4, p.size?.[1] ?? 2, p.size?.[2] ?? 2]
  const geometry = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(-w / 2, 0)
    shape.lineTo(w / 2, 0)
    shape.lineTo(w / 2, h)
    shape.closePath()
    const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false })
    g.translate(0, 0, -d / 2)
    return g
  }, [w, h, d])
  useEffect(() => () => geometry.dispose(), [geometry]) // the angle slider rebuilds it
  return (
    <mesh position={p.pos} rotation={rot} geometry={geometry}>
      {mat}
    </mesh>
  )
}

function Arrow({
  from,
  to,
  color,
  highlighted,
  dashed
}: {
  from: Vec3
  to: Vec3
  color: string
  highlighted: boolean
  dashed?: boolean
}): React.JSX.Element | null {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const dir = b.clone().sub(a)
    const len = dir.length()
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize())
    return { position: a, quaternion: q, length: len }
  }, [from[0], from[1], from[2], to[0], to[1], to[2]])
  if (length < 1e-3) return null
  const head = Math.min(0.35, length * 0.35)
  const r = highlighted ? 0.07 : 0.05
  return (
    <group position={position} quaternion={quaternion}>
      <mesh position={[0, (length - head) / 2, 0]}>
        <cylinderGeometry args={[r, r, length - head, 16]} />
        {/* Arrows don't glow (the user found it distracting); a current one is just thicker. */}
        <Material color={color} highlighted={false} dashed={dashed} />
      </mesh>
      <mesh position={[0, length - head / 2, 0]}>
        <coneGeometry args={[r * 2.8, head, 20]} />
        <Material color={color} highlighted={false} dashed={dashed} />
      </mesh>
    </group>
  )
}
