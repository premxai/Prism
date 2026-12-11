/**
 * 3D scenes from safe primitives and tested templates. The model never writes geometry
 * code: it picks a template (whose physics numbers are computed here, and unit-tested) or
 * lists a few allowlisted primitives, then animates them step by step with scene_ops.
 * Pure (no three.js), so main validates and tests it; the renderer only draws the result.
 */
import { z } from 'zod'

export type Vec3 = [number, number, number]

export const PRIM_KINDS = [
  'box', 'sphere', 'cylinder', 'cone', 'plane', 'wedge', 'arrow', 'line', 'label',
  'extrude', 'lathe', 'tube', 'torus', 'capsule',
  // ready-made parts, generated accurately from a few numbers (axis along y, like cylinder)
  'gear', 'fan', 'wheel', 'spring', 'bolt', 'chip', 'rbox',
  'wing', 'piston', 'rod', 'motor',
  // organic: soft shapes that melt together (see shared/blob.ts)
  'blob'
] as const
export const MATERIALS = ['matte', 'plastic', 'metal', 'glass', 'glow', 'rubber', 'chrome'] as const
export type MaterialKind = (typeof MATERIALS)[number]
export type PrimKind = (typeof PRIM_KINDS)[number]

export interface Prim {
  id: string
  kind: PrimKind
  pos: Vec3
  /** arrow/line end point. */
  to?: Vec3
  /**
   * line/tube: the path (3D). extrude: the 2D outline (x, y; z ignored), given thickness `depth`
   * along z. lathe: the profile (x = radius, y = height), spun around the y axis.
   */
  points?: Vec3[]
  /** extrude thickness */
  depth?: number
  /** box/wedge [w,h,d], sphere [r], cylinder/cone [r,h], plane [w,d], torus [R, r], capsule [r, length], tube [r]. */
  size?: number[]
  material?: MaterialKind
  /** Subsystem this part belongs to ("engine", "left_wing"): a scene_op target for the whole subsystem. */
  parent?: string
  /** gear: teeth; fan: blades; wheel: spokes; spring: coils; chip: pins per side; wing: tip chord % of root. */
  n?: number
  /** fan blade twist / pitch, degrees; wing: sweep angle, degrees */
  twist?: number
  /** blob: hollow inside, with walls this thick (a heart chamber, a stomach). */
  wall?: number
  /** blob: how softly it melts into its neighbours (scene units). */
  blend?: number
  /** degrees */
  rot?: Vec3
  color?: string
  text?: string
  /** base = drawn first; forces = arrows of a template; extra = hidden until shown. */
  group?: 'base' | 'forces' | 'extra'
  dashed?: boolean
}

// --- Validation of model-supplied primitives ----------------------------------------
const num = z.number().finite().min(-1000).max(1000)
const vec3 = z.tuple([num, num, num])
const NAMED_COLORS = ['red', 'blue', 'green', 'orange', 'purple', 'yellow', 'gray', 'grey', 'black', 'white', 'brown', 'pink', 'teal', 'navy'] as const
export const colorSchema = z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.enum(NAMED_COLORS)])
export const idSchema = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/)
/** scene_op targets: part ids. */
export const targetSchema = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)

export const PrimSchema = z
  .object({
    id: idSchema,
    kind: z.enum(PRIM_KINDS),
    pos: vec3,
    to: vec3.optional(),
    size: z.array(z.number().finite().positive().max(1000)).max(3).optional(),
    rot: vec3.optional(),
    color: colorSchema.optional(),
    text: z.string().trim().min(1).max(40).optional(),
    points: z.array(vec3).max(64).optional(),
    depth: z.number().finite().positive().max(1000).optional(),
    material: z.enum(MATERIALS).optional(),
    parent: idSchema.optional(),
    n: z.number().int().min(1).max(120).optional(),
    twist: z.number().finite().min(-89).max(89).optional(),
    wall: z.number().finite().positive().max(100).optional(),
    blend: z.number().finite().min(0).max(100).optional()
  })
  .strict()
  .refine((p) => (p.kind === 'arrow' ? p.to !== undefined : true), 'arrow needs `to`')
  .refine((p) => (p.kind === 'line' ? p.to !== undefined || (p.points?.length ?? 0) >= 2 : true), 'line needs `to` or points')
  .refine((p) => (p.kind === 'label' ? p.text !== undefined : true), 'label needs text')
  .refine((p) => (p.kind === 'extrude' ? (p.points?.length ?? 0) >= 3 : true), 'extrude needs an outline of 3+ points')
  .refine((p) => (p.kind === 'lathe' || p.kind === 'tube' ? (p.points?.length ?? 0) >= 2 : true), 'lathe/tube need 2+ points')
  .refine((p) => (p.kind === 'blob' && p.points ? p.points.length >= 2 : true), 'a blob tube needs 2+ points')

/** Parts per scene / scene_add action, and in a whole scene. */
export const MAX_PRIMS = 60
export const MAX_SCENE_PRIMS = 200

// --- Templates ----------------------------------------------------------------------------
export interface ParamSpec {
  min: number
  max: number
  value: number
  unit?: string
  label: string
}

export const G = 9.81

/** Forces on a block resting/sliding on a ramp (SI units). */
export function inclineForces(mass: number, angleDeg: number, mu: number, g = G) {
  const t = (angleDeg * Math.PI) / 180
  const weight = mass * g
  const normal = weight * Math.cos(t) // perpendicular to the slope
  const along = weight * Math.sin(t) // component pulling it down the slope
  const maxFriction = mu * normal
  const slides = maxFriction < along
  const friction = slides ? maxFriction : along // static friction only needs to match `along`
  return { weight, normal, along, friction, slides, accel: slides ? (along - maxFriction) / mass : 0 }
}

/** Projectile launched from the ground, no air resistance. */
export function projectileStats(speed: number, angleDeg: number, g = G) {
  const t = (angleDeg * Math.PI) / 180
  return {
    range: (speed * speed * Math.sin(2 * t)) / g,
    height: (speed * Math.sin(t)) ** 2 / (2 * g),
    time: (2 * speed * Math.sin(t)) / g
  }
}

const fmt = (v: number, unit: string): string => `${Number(v.toPrecision(3))} ${unit}`

function inclinedPlane(p: Record<string, number>): Prim[] {
  const { mass, angle, mu } = p
  const f = inclineForces(mass, angle, mu)
  const t = (angle * Math.PI) / 180
  const S = 6 // slope length
  const b = S * Math.cos(t)
  const h = S * Math.sin(t)
  const u: [number, number] = [Math.cos(t), Math.sin(t)] // up the slope
  const n: [number, number] = [-Math.sin(t), Math.cos(t)] // out of the slope
  const half = 0.45 // half the block size
  // Block centre: middle of the slope, lifted by half its size along the normal.
  const c: Vec3 = [-b / 2 + u[0] * S * 0.5 + n[0] * half, u[1] * S * 0.5 + n[1] * half, 0]
  const k = 2.6 / f.weight // weight arrow is 2.6 units long; others to scale
  const tip = (dir: [number, number], mag: number): Vec3 => [c[0] + dir[0] * mag * k, c[1] + dir[1] * mag * k, 0]
  const labelAt = (v: Vec3, dx: number, dy: number): Vec3 => [v[0] + dx, v[1] + dy, 0]
  const weightTip: Vec3 = [c[0], c[1] - f.weight * k, 0]
  const normalTip = tip(n, f.normal)
  const frictionTip = tip(u, f.friction)
  const prims: Prim[] = [
    { id: 'ground', kind: 'plane', pos: [0, 0, 0], size: [12, 6], color: '#e9e6dc', group: 'base' },
    { id: 'ramp', kind: 'wedge', pos: [0, 0, 0], size: [b, h, 2], color: '#c9a77c', group: 'base' },
    { id: 'block', kind: 'box', pos: c, size: [0.9, 0.9, 0.9], rot: [0, 0, angle], color: '#4f7cc4', group: 'base' },
    { id: 'angle_label', kind: 'label', pos: [-b / 2 + 1.1, 0.3, 1.1], text: `θ = ${fmt(angle, '°').replace(' °', '°')}`, group: 'base' },
    { id: 'weight', kind: 'arrow', pos: c, to: weightTip, color: '#d1453b', group: 'forces' },
    { id: 'weight_label', kind: 'label', pos: labelAt(weightTip, 0.5, -0.2), text: `W = ${fmt(f.weight, 'N')}`, group: 'forces' },
    { id: 'normal', kind: 'arrow', pos: c, to: normalTip, color: '#24508f', group: 'forces' },
    { id: 'normal_label', kind: 'label', pos: labelAt(normalTip, -0.2, 0.35), text: `N = ${fmt(f.normal, 'N')}`, group: 'forces' },
    { id: 'friction', kind: 'arrow', pos: c, to: frictionTip, color: '#2e8b57', group: 'forces' },
    { id: 'friction_label', kind: 'label', pos: labelAt(frictionTip, 0.3, 0.3), text: `f = ${fmt(f.friction, 'N')}`, group: 'forces' },
    // Weight split into parts along and into the slope (shown on request).
    { id: 'weight_perp', kind: 'arrow', pos: c, to: tip([-n[0], -n[1]], f.normal), color: '#8a8f9c', group: 'extra', dashed: true },
    { id: 'weight_perp_label', kind: 'label', pos: labelAt(tip([-n[0], -n[1]], f.normal), 0.2, -0.3), text: `W cos θ = ${fmt(f.normal, 'N')}`, group: 'extra' },
    { id: 'weight_para', kind: 'arrow', pos: c, to: tip([-u[0], -u[1]], f.along), color: '#8a8f9c', group: 'extra', dashed: true },
    { id: 'weight_para_label', kind: 'label', pos: labelAt(tip([-u[0], -u[1]], f.along), -0.4, -0.3), text: `W sin θ = ${fmt(f.along, 'N')}`, group: 'extra' }
  ]
  return prims
}

function projectile(p: Record<string, number>): Prim[] {
  const { speed, angle, g } = p
  const s = projectileStats(speed, angle, g)
  const t = (angle * Math.PI) / 180
  const scale = 9 / Math.max(s.range, 2 * s.height, 1) // fit the flight into ~9 units
  const x0 = -4.5
  const points: Vec3[] = []
  for (let i = 0; i <= 40; i++) {
    const tt = (s.time * i) / 40
    points.push([x0 + speed * Math.cos(t) * tt * scale, (speed * Math.sin(t) * tt - (g * tt * tt) / 2) * scale, 0])
  }
  const peak: Vec3 = [x0 + (s.range / 2) * scale, s.height * scale, 0]
  const land: Vec3 = [x0 + s.range * scale, 0, 0]
  const v = 1.6
  return [
    { id: 'ground', kind: 'plane', pos: [0, 0, 0], size: [12, 5], color: '#e9e6dc', group: 'base' },
    { id: 'launcher', kind: 'sphere', pos: [x0, 0.15, 0], size: [0.15], color: '#1a2238', group: 'base' },
    { id: 'velocity', kind: 'arrow', pos: [x0, 0, 0], to: [x0 + v * Math.cos(t), v * Math.sin(t), 0], color: '#d1453b', group: 'forces' },
    { id: 'velocity_label', kind: 'label', pos: [x0 + v * Math.cos(t), v * Math.sin(t) + 0.35, 0], text: `v₀ = ${fmt(speed, 'm/s')}`, group: 'forces' },
    { id: 'path', kind: 'line', pos: points[0], to: points[points.length - 1], points, color: '#24508f', group: 'forces' },
    { id: 'peak', kind: 'sphere', pos: peak, size: [0.12], color: '#2e8b57', group: 'forces' },
    { id: 'peak_label', kind: 'label', pos: [peak[0], peak[1] + 0.45, 0], text: `max height ${fmt(s.height, 'm')}`, group: 'forces' },
    { id: 'range_label', kind: 'label', pos: [land[0], -0.45, 0], text: `range ${fmt(s.range, 'm')}`, group: 'forces' }
  ]
}

function vectors3d(p: Record<string, number>): Prim[] {
  const a: Vec3 = [p.ax, p.ay, p.az]
  const b: Vec3 = [p.bx, p.by, p.bz]
  const sum: Vec3 = [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
  const o: Vec3 = [0, 0, 0]
  return [
    ...axes(5),
    { id: 'a', kind: 'arrow', pos: o, to: a, color: '#d1453b', group: 'forces' },
    { id: 'a_label', kind: 'label', pos: a, text: 'a', group: 'forces' },
    { id: 'b', kind: 'arrow', pos: o, to: b, color: '#24508f', group: 'forces' },
    { id: 'b_label', kind: 'label', pos: b, text: 'b', group: 'forces' },
    { id: 'b_from_a', kind: 'arrow', pos: a, to: sum, color: '#24508f', group: 'extra', dashed: true },
    { id: 'sum', kind: 'arrow', pos: o, to: sum, color: '#8a4fbf', group: 'extra' },
    { id: 'sum_label', kind: 'label', pos: sum, text: 'a + b', group: 'extra' }
  ]
}

function axes(len: number): Prim[] {
  return [
    { id: 'x_axis', kind: 'arrow', pos: [0, 0, 0], to: [len, 0, 0], color: '#d1453b', group: 'base' },
    { id: 'x_label', kind: 'label', pos: [len + 0.3, 0, 0], text: 'x', group: 'base' },
    { id: 'y_axis', kind: 'arrow', pos: [0, 0, 0], to: [0, len, 0], color: '#2e8b57', group: 'base' },
    { id: 'y_label', kind: 'label', pos: [0, len + 0.3, 0], text: 'y', group: 'base' },
    { id: 'z_axis', kind: 'arrow', pos: [0, 0, 0], to: [0, 0, len], color: '#24508f', group: 'base' },
    { id: 'z_label', kind: 'label', pos: [0, 0, len + 0.3], text: 'z', group: 'base' }
  ]
}

export const TEMPLATES = {
  inclined_plane: {
    params: {
      mass: { min: 0.1, max: 50, value: 2, unit: 'kg', label: 'mass' },
      angle: { min: 5, max: 75, value: 30, unit: '°', label: 'angle θ' },
      mu: { min: 0, max: 1, value: 0.3, label: 'friction μ' }
    } as Record<string, ParamSpec>,
    build: inclinedPlane
  },
  projectile: {
    params: {
      speed: { min: 1, max: 50, value: 15, unit: 'm/s', label: 'launch speed' },
      angle: { min: 5, max: 85, value: 45, unit: '°', label: 'angle' },
      g: { min: 1, max: 25, value: G, unit: 'm/s²', label: 'gravity g' }
    } as Record<string, ParamSpec>,
    build: projectile
  },
  vectors_3d: {
    params: {
      ax: { min: -5, max: 5, value: 3, label: 'a x' },
      ay: { min: -5, max: 5, value: 1, label: 'a y' },
      az: { min: -5, max: 5, value: 0, label: 'a z' },
      bx: { min: -5, max: 5, value: 1, label: 'b x' },
      by: { min: -5, max: 5, value: 3, label: 'b y' },
      bz: { min: -5, max: 5, value: 2, label: 'b z' }
    } as Record<string, ParamSpec>,
    build: vectors3d
  },
  coordinate_axes: {
    params: {} as Record<string, ParamSpec>,
    build: (): Prim[] => axes(5)
  }
} as const

export type TemplateId = keyof typeof TEMPLATES
export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[]

/** Template params: known names only, clamped into range, defaults for the rest. */
export function resolveParams(template: TemplateId, given: Record<string, number> = {}): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [name, spec] of Object.entries(TEMPLATES[template].params)) {
    const v = given[name]
    out[name] = typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, spec.min), spec.max) : spec.value
  }
  return out
}

export function buildTemplate(template: TemplateId, params: Record<string, number>): Prim[] {
  return TEMPLATES[template].build(resolveParams(template, params))
}

// --- Scene state per step ---------------------------------------------------------------
export const SCENE_OPS = [
  'show', 'hide', 'highlight', 'move', 'rotate', 'explode', 'spin', 'stop',
  'oscillate', 'swing', 'mesh', 'flow', 'focus', 'cutaway'
] as const
export type SceneOp = (typeof SCENE_OPS)[number]

export interface SceneSpec {
  template?: TemplateId
  params?: Record<string, number>
  objects?: Prim[]
  /** 'base' = only the base parts at first; forces etc. appear when shown. */
  reveal?: 'all' | 'base'
}

export interface SceneOpSpec {
  op: SceneOp
  target: string
  to?: Vec3
  /** oscillate/swing: seconds per cycle */
  period?: number
  /** oscillate/swing: phase in degrees (sync a piston with its crank) */
  phase?: number
  /** mesh: the gear this one is driven by */
  with?: string
}

export interface Motion {
  /** oscillate: amplitude (units); swing: amplitude (degrees) per axis */
  amp: Vec3
  period: number
  phase: number
}

export interface SceneState {
  spec: SceneSpec
  /** Step that declared the scene (changes => new scene). */
  step: number
  /** scene_ops since the scene was declared, in order (later ones win). */
  ops: SceneOpSpec[]
  /** Parts added by later steps (scene_add), in order, with the step that added them. */
  added: (Prim & { addedAt: number })[]
  /** Targets highlighted in the current step (incl. parts the current step added). */
  highlight: string[]
  /** Part/subsystem the camera should frame (latest focus op; 'all' = whole model). */
  focus?: string
  /** Cut the model open: plane normal through its centre, or null. */
  cutaway?: Vec3 | null
}

/** The latest scene up to `upTo`, with every scene_op since then, in order. */
export function sceneFor(
  steps: { actions: readonly unknown[] }[],
  upTo: number,
  /** The scene still on screen from the previous lesson (follow-ups about one of its parts). */
  base: SceneState | null = null
): SceneState | null {
  let state: SceneState | null = base
    ? { spec: base.spec, step: -1, ops: [...base.ops], added: [...base.added], highlight: [] }
    : null
  steps.slice(0, upTo + 1).forEach((s, step) => {
    for (const raw of s.actions) {
      const a = raw as { type?: string; spec?: SceneSpec; op?: SceneOp; target?: string; to?: Vec3; objects?: Prim[] }
      // A design (no template) that already has a scene keeps building it: models often send
      // "scene" again where they meant "scene_add".
      const plain = (t?: TemplateId): boolean => t === undefined || t === 'coordinate_axes'
      /** Parts not already in the scene (by id), within the scene's part budget. */
      const fresh = (st: SceneState, parts: Prim[]): Prim[] => {
        const existing = [
          ...(st.spec.template ? buildTemplate(st.spec.template, st.spec.params ?? {}) : []),
          ...(st.spec.objects ?? []),
          ...st.added
        ]
        const taken = new Set(existing.map((p) => p.id))
        const out = parts.filter((p) => !taken.has(p.id) && (taken.add(p.id), true))
        return out.slice(0, Math.max(0, MAX_SCENE_PRIMS - existing.length))
      }
      const addsToDesign = a.type === 'scene' && a.spec && state && plain(state.spec.template) && plain(a.spec.template)
      if (addsToDesign && a.spec?.objects) {
        const parts = fresh(state!, a.spec.objects)
        state!.added.push(...parts.map((p) => ({ ...p, addedAt: step })))
        if (step === upTo) state!.highlight.push(...parts.map((p) => p.id))
      } else if (a.type === 'scene' && a.spec) {
        state = { spec: a.spec, step, ops: [], added: [], highlight: [] }
        // A design scene's first parts are "new" while step 1 explains them.
        if (step === upTo && !a.spec.template) state.highlight.push(...(a.spec.objects ?? []).map((p) => p.id))
      } else if (a.type === 'scene_add' && state && a.objects) {
        const parts = fresh(state, a.objects)
        state.added.push(...parts.map((p) => ({ ...p, addedAt: step })))
        if (step === upTo) state.highlight.push(...parts.map((p) => p.id))
      } else if (a.type === 'scene_op' && state && a.op && a.target) {
        const extra = a as { period?: number; phase?: number; with?: string }
        state.ops.push({
          op: a.op,
          target: a.target,
          ...(a.to ? { to: a.to } : {}),
          ...(extra.period !== undefined ? { period: extra.period } : {}),
          ...(extra.phase !== undefined ? { phase: extra.phase } : {}),
          ...(extra.with !== undefined ? { with: extra.with } : {})
        })
        if (a.op === 'focus') state.focus = a.target
        if (a.op === 'cutaway') state.cutaway = a.target === 'none' ? null : (a.to ?? [0, 0, -1])
        if (a.op === 'highlight' && step === upTo) state.highlight.push(a.target)
      }
    }
  })
  return state
}

/** A rotation that carries parts with it: the whole-model turntable, or a subsystem turning as one. */
export interface Turn {
  /** Parts with the same key turn together, in step (the renderer keeps one angle per key). */
  key: string
  /** degrees per second about x, y, z */
  spin: Vec3
  pivot: Vec3
}

export type DrawPrim = Prim & {
  visible: boolean
  highlighted: boolean
  /** The part's own turning (alone, or with the rest of its assembly), degrees per second. */
  spin?: Vec3
  pivot?: Vec3
  /** Key of the assembly it turns with (parts with the same key stay in step). */
  turn?: string
  /**
   * Rotations that carry the part, outermost first: the whole-model turntable, then the
   * subsystem it rides on (a planet gear on its carrier). Its own motion happens inside them.
   */
  carry?: Turn[]
  oscillate?: Motion
  swing?: Motion
  /** animated dashes along a line/tube (flow of air, current, blood…) */
  flow?: boolean
  /** A casing drawn see-through because a part inside it is being explained or is moving. */
  shell?: boolean
  /** Sliced by the cutaway plane (the casings; everything when the model has none). */
  cut?: boolean
}

interface Live {
  visible: boolean
  /** Translation applied so far (moves, explode). */
  shift: Vec3
  /** Rotation in degrees (meshes rotate in place; arrows/lines rotate about their start). */
  rot?: Vec3
  /** Continuous rotation, degrees per second about x, y, z... */
  spin?: Vec3
  /** ...about this point (on the axle of the assembly the spin op turned). */
  pivot?: Vec3
  /** The assembly it turns with, and how many parts that has. */
  key?: string
  mates?: number
  /** A bigger assembly that carries it while it turns by itself. */
  ride?: Turn
  /** Index of the last stop op that hit it. */
  stopped?: number
  oscillate?: Motion
  swing?: Motion
  flow?: boolean
}

/**
 * Final prims to draw: template output + model objects, with every scene_op applied in
 * order. A target is a part id, a group name ("forces", "extra", "base") or "all"; a label
 * "<id>_label" follows its part. Moves translate (labels keep their offset), explode pushes
 * parts away from the centre, and arrows/lines/paths move and rotate as a whole.
 */
export function resolvePrims(state: SceneState, liveParams?: Record<string, number>): DrawPrim[] {
  const { spec } = state
  const prims = [
    ...(spec.template ? buildTemplate(spec.template, liveParams ?? spec.params ?? {}) : []),
    ...(spec.objects ?? []),
    ...state.added
  ]
  const byId = new Map(prims.map((p) => [p.id, p]))
  const owner = (p: Prim): string | undefined =>
    p.kind === 'label' && p.id.endsWith('_label') && byId.has(p.id.slice(0, -6)) ? p.id.slice(0, -6) : undefined
  const matches = (p: Prim, target: string): boolean =>
    target === 'all' || p.id === target || p.group === target || p.parent === target || owner(p) === target
  const live = new Map<string, Live>(
    prims.map((p) => {
      const hidden = p.group === 'extra' || (spec.reveal === 'base' && p.group !== undefined && p.group !== 'base')
      return [p.id, { visible: !hidden, shift: [0, 0, 0] as Vec3, rot: p.rot }]
    })
  )
  const centre = centroid(prims)

  const at = (p: Prim): Vec3 => add(p.pos, live.get(p.id)!.shift)
  const rotOf = (p: Prim): Vec3 | undefined => live.get(p.id)?.rot ?? p.rot
  // How close two parts must be to count as joined: a little of the model's size.
  const span = Math.max(0, ...[0, 1, 2].map((k) => Math.max(...prims.map((p) => p.pos[k]), 0) - Math.min(...prims.map((p) => p.pos[k]), 0)))
  const tol = Math.max(0.02, span * 0.02)
  /** The whole-model turntable (spin target=all): it carries every part, whatever else they do. */
  let table: Vec3 | undefined
  /** Gives a part a new turning, composing it with what it already does (see Turn). */
  const applyTurn = (st: Live, turn: Turn, mates: number): void => {
    const old = st.spin && st.pivot && st.key ? { key: st.key, spin: st.spin, pivot: st.pivot } : null
    st.swing = undefined
    if (old && (st.mates ?? 1) !== mates && !sameAxle(old, turn, tol)) {
      // A part turning by itself inside a bigger turning assembly keeps both: it rides the assembly.
      if (mates > (st.mates ?? 1)) {
        st.ride = turn
        return
      }
      st.ride = old
    }
    st.spin = turn.spin
    st.pivot = turn.pivot
    st.key = turn.key
    st.mates = mates
  }
  const meshGear = (op: SceneOpSpec, solid: Prim[]): boolean => {
    // Meshing gears turn the other way, at (driver teeth / own teeth) times the driver's speed.
    const driver = byId.get(op.with!) ?? prims.find((q) => q.kind !== 'label' && matches(q, op.with!))
    const ds = driver ? live.get(driver.id)?.spin : undefined
    if (!driver || !ds || solid.length === 0) return false
    const own = solid.find((p) => p.kind === 'gear') ?? byId.get(axleOf(solid, rotOf, at)?.id ?? '') ?? solid[0]
    const ratio =
      driver.n && own.n ? driver.n / own.n : !driver.n && !own.n && driver.size?.[0] && own.size?.[0] ? driver.size[0] / own.size[0] : 1
    const turn: Turn = { key: `${op.target}@mesh`, spin: [-ds[0] * ratio, -ds[1] * ratio, -ds[2] * ratio], pivot: at(own) } // on its own axle
    for (const p of solid) applyTurn(live.get(p.id)!, turn, solid.length)
    return true
  }
  /** Mesh ops whose driving gear wasn't turning yet (the model wrote mesh before spin). */
  const waiting: { op: SceneOpSpec; solid: Prim[]; index: number }[] = []

  state.ops.forEach((op, index) => {
    const hit = prims.filter((p) => matches(p, op.target))
    if (hit.length === 0) return
    // For moves: how far the target (or the group's first part) travels; labels move with it.
    const anchor = byId.get(op.target) ?? hit.find((p) => p.kind !== 'label') ?? hit[0]
    const anchorPos = add(anchor.pos, live.get(anchor.id)!.shift)
    const delta: Vec3 = op.to ? [op.to[0] - anchorPos[0], op.to[1] - anchorPos[1], op.to[2] - anchorPos[2]] : [0, 0, 0]
    const solid = hit.filter((p) => p.kind !== 'label')
    if (op.op === 'spin' && op.to) {
      // The whole model on a turntable: left as written, and it carries the parts' own motion.
      if (op.target === 'all') table = Math.hypot(...op.to) > 0 ? op.to : undefined
      else if (Math.hypot(...op.to) === 0) for (const p of solid) Object.assign(live.get(p.id)!, { spin: undefined, key: undefined, mates: undefined })
      // Each connected body turns as one about its own axle (a fan facing forward spins about x
      // even if the model wrote ty; four propellers named as one group each turn in place).
      else
        for (const a of spinAssemblies(solid, op.to, rotOf, at, tol))
          for (const p of a.parts) applyTurn(live.get(p.id)!, { key: `${op.target}@${a.axle}`, spin: a.spin, pivot: a.pivot }, a.parts.length)
      return
    }
    if (op.op === 'mesh' && op.with) {
      if (!meshGear(op, solid)) waiting.push({ op, solid, index })
      return
    }
    const hitCentre: Vec3 = solid.length ? (centroid(solid.map((p) => ({ ...p, pos: at(p) }))) as Vec3) : anchorPos
    if (op.op === 'stop' && op.target === 'all') table = undefined
    for (const p of hit) {
      const st = live.get(p.id)!
      if (op.op === 'show' || op.op === 'highlight') st.visible = true
      else if (op.op === 'hide') st.visible = false
      else if (op.op === 'move' && op.to) st.shift = add(st.shift, delta)
      else if (op.op === 'rotate' && op.to && p.kind !== 'label') st.rot = op.to
      else if (op.op === 'stop') {
        st.spin = undefined
        st.key = undefined
        st.mates = undefined
        st.oscillate = undefined
        st.swing = undefined
        st.flow = false
        st.stopped = index
        // Stopping a whole subsystem stops what carries its parts; stopping one part leaves it riding.
        if (op.target === 'all' || solid.length > 1) st.ride = undefined
      } else if (op.op === 'oscillate' && op.to) {
        st.oscillate = { amp: op.to, period: op.period ?? 1.5, phase: op.phase ?? 0 }
      } else if (op.op === 'swing' && op.to && p.kind !== 'label') {
        st.swing = { amp: op.to, period: op.period ?? 2, phase: op.phase ?? 0 }
        st.pivot = hitCentre
        st.spin = undefined
        st.key = undefined
        st.mates = undefined
      } else if (op.op === 'flow') st.flow = true
      else if (op.op === 'explode') {
        const pos = add(p.pos, st.shift)
        st.shift = add(st.shift, [(pos[0] - centre[0]) * 0.6, (pos[1] - centre[1]) * 0.6, (pos[2] - centre[2]) * 0.6])
      }
    }
  })
  // A gear meshed before its driver was spun follows it all the same (chains settle in a few rounds).
  for (let round = 0; round < waiting.length; round++) {
    let settled = 0
    for (const w of waiting) {
      const idle = w.solid.every((p) => !live.get(p.id)!.spin && (live.get(p.id)!.stopped ?? -1) < w.index)
      if (idle && meshGear(w.op, w.solid)) settled++
    }
    if (settled === 0) break
  }
  // The turntable turns about the middle of what is on screen.
  let tableTurn: Turn | undefined
  if (table) {
    const seen = prims.filter((p) => p.kind !== 'label' && live.get(p.id)!.visible)
    const boxes = (seen.length ? seen : prims)
      .map((p) => worldBox({ ...p, pos: at(p), rot: rotOf(p) }))
      .filter((b): b is Box3 => b !== null)
    const mid: Vec3 = boxes.length
      ? ([0, 1, 2].map((k) => (Math.min(...boxes.map((b) => b.min[k])) + Math.max(...boxes.map((b) => b.max[k]))) / 2) as Vec3)
      : centroid(prims.map((p) => ({ ...p, pos: at(p) })))
    tableTurn = { key: 'all', spin: table, pivot: mid.map((v) => Number(v.toFixed(4))) as Vec3 }
  }

  const highlighted = (p: Prim): boolean => state.highlight.some((t) => matches(p, t))
  const drawn = prims.map((p) => {
    const st = live.get(p.id)!
    const move = (v: Vec3): Vec3 => add(v, st.shift)
    const pos = move(p.pos)
    // Arrows, lines and tubes are drawn from world-space points (no mesh rotation): move and
    // rotate the points themselves, about the start. Extrude/lathe points are a local outline.
    const pathLike = p.kind === 'arrow' || p.kind === 'line' || p.kind === 'tube' || (p.kind === 'blob' && !!p.points)
    const turn = (v: Vec3): Vec3 => (pathLike && st.rot ? rotateAbout(v, pos, st.rot) : v)
    return {
      ...p,
      pos,
      to: p.to ? turn(move(p.to)) : undefined,
      points: pathLike ? p.points?.map((q) => turn(move(q))) : p.points,
      rot: pathLike ? undefined : st.rot,
      visible: st.visible,
      highlighted: highlighted(p),
      spin: st.spin,
      pivot: st.spin || st.swing ? (st.pivot ? st.pivot : add(p.pos, st.shift)) : undefined,
      turn: st.spin ? st.key : undefined,
      carry: tableTurn || st.ride ? [...(tableTurn ? [tableTurn] : []), ...(st.ride ? [st.ride] : [])] : undefined,
      oscillate: st.oscillate,
      swing: st.swing,
      flow: st.flow || undefined
    }
  })
  const shells = hidingShells(drawn)
  return shells.size === 0 ? drawn : drawn.map((p) => (shells.has(p.id) ? { ...p, shell: true } : p))
}

/** Solid kinds that can hide other parts inside them (not paths, labels, organic blobs or glass). */
const SHELL_KINDS = new Set(['box', 'rbox', 'cylinder', 'sphere', 'capsule', 'cone', 'lathe', 'extrude', 'torus'])

/**
 * Casings that hide what the lesson is showing: a solid part whose box holds the centre of a
 * smaller part that is highlighted, moving or flowing. The engine block around a moving piston,
 * the nacelle around a spinning turbine. They are drawn see-through for that step, so the
 * explanation is visible without the model having to say "make the casing glass".
 */
export function hidingShells(prims: DrawPrim[], everything = false, casingsOnly = false): Set<string> {
  // everything: any part hidden inside counts (the checker's pictures must show the inside).
  const active = prims.filter(
    (p) => p.visible && p.kind !== 'label' && (everything || p.highlighted || p.spin || p.oscillate || p.swing || p.flow)
  )
  const out = new Set<string>()
  if (active.length === 0) return out
  const boxOf = new Map(prims.map((p) => [p.id, worldBox(p)]))
  const volume = (b: Box3): number => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2])
  for (const shell of prims) {
    if (!shell.visible || shell.highlighted || shell.spin || shell.oscillate || shell.swing) continue
    if (!SHELL_KINDS.has(shell.kind) || shell.material === 'glass' || shell.material === 'glow') continue
    const sb = boxOf.get(shell.id)
    if (!sb) continue
    const sv = volume(sb)
    const hides = active.some((a) => {
      if (a.id === shell.id || a.parent === shell.id) return false
      // A casing holds parts of another group (the block around the piston), not its own pieces
      // (the piston around its pin, the crankshaft around its pin).
      if (casingsOnly && (a.parent ?? a.id) === (shell.parent ?? shell.id)) return false
      const ab = boxOf.get(a.id)
      if (!ab || volume(ab) >= sv * 0.6) return false
      const c = [0, 1, 2].map((k) => (ab.min[k] + ab.max[k]) / 2)
      return [0, 1, 2].every((k) => c[k] > sb.min[k] && c[k] < sb.max[k])
    })
    if (hides) out.add(shell.id)
  }
  return out
}

/**
 * What a cutaway slices: the casings that hold working parts (engine block and head, a pump's
 * housing), so the parts inside stay whole and can be seen working, like a cutaway drawing.
 * 'all' when nothing is a casing (an organ, a planet): then the whole model is sliced.
 */
export function cutawayParts(prims: DrawPrim[]): Set<string> | 'all' {
  const casings = hidingShells(
    prims.map((p) => ({ ...p, highlighted: false, spin: undefined, oscillate: undefined, swing: undefined })),
    true,
    true
  )
  return casings.size > 0 ? casings : 'all'
}

/**
 * The cut plane's normal: the lesson's direction (or straight at the viewer) turned so that the
 * half facing the camera is the one removed. `toCamera` points from the model to the camera.
 */
export function cutNormalFacing(given: Vec3 | null, toCamera: Vec3): Vec3 {
  const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2])
  let n: Vec3
  if (given && len(given) > 1e-6) n = given
  else {
    // Snap to the nearest side axis, so the cut is a clean straight slice.
    const [x, , z] = toCamera
    n = Math.abs(x) > Math.abs(z) ? [-Math.sign(x) || -1, 0, 0] : [0, 0, -Math.sign(z) || -1]
  }
  const dot = n[0] * toCamera[0] + n[1] * toCamera[1] + n[2] * toCamera[2]
  return dot > 0 ? [-n[0], -n[1], -n[2]] : n
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

/** Rotates point v about `origin` by Euler angles in degrees (X, then Y, then Z). */
export function rotateAbout(v: Vec3, origin: Vec3, deg: Vec3): Vec3 {
  let [x, y, z] = [v[0] - origin[0], v[1] - origin[1], v[2] - origin[2]]
  const [ax, ay, az] = deg.map((d) => (d * Math.PI) / 180)
  ;[y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)]
  ;[x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)]
  ;[x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)]
  return [x + origin[0], y + origin[1], z + origin[2]]
}

function centroid(prims: Prim[]): Vec3 {
  if (prims.length === 0) return [0, 0, 0]
  const s = prims.reduce<Vec3>((acc, p) => [acc[0] + p.pos[0], acc[1] + p.pos[1], acc[2] + p.pos[2]], [0, 0, 0])
  return [s[0] / prims.length, s[1] / prims.length, s[2] / prims.length]
}

/** Molecule names for PubChem: letters, digits and a few punctuation marks only. */
export const moleculeNameSchema = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 ,()'+-]{0,59}$/)

const MAX_SDF = 2_000_000

/** A plausible, bounded SDF/MOL record (counts line + atom block + END marker). */
export function isValidSdf(sdf: string): boolean {
  if (typeof sdf !== 'string' || sdf.length === 0 || sdf.length > MAX_SDF) return false
  const lines = sdf.split(/\r?\n/)
  return lines.length >= 5 && /V2000|V3000/.test(lines[3] ?? '') && sdf.includes('M  END')
}

/**
 * Parses the compact part list the model writes for designs: one part per line,
 * `id kind key=value ...`, e.g.
 *   fuselage lathe pts=0,0 0.6,1 0.7,6 0,9 pos=-4.5,0,0 rot=0,0,-90 color=#8a9099 material=metal parent=body
 *   tag label pos=0,2,0 text="Air intake"
 * Keys: pos, to, size, rot (x,y,z lists), pts (space-separated x,y or x,y,z points), depth,
 * color, material, parent, text. This is data parsing only; every part is then validated
 * with PrimSchema, and anything unknown or malformed is dropped.
 */
export function parseParts(text: string, max = MAX_PRIMS): Prim[] {
  if (typeof text !== 'string') return []
  const out: Prim[] = []
  for (const rawLine of text.split(/\r?\n|;/)) {
    if (out.length >= max) break
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || line.startsWith('//')) continue
    const tokens = line.match(/[A-Za-z_]+="[^"]*"|\S+/g) ?? []
    if (tokens.length < 2) continue
    const [id, kind, ...rest] = tokens
    const fields: Record<string, string[]> = {}
    let key = ''
    for (const t of rest) {
      const m = /^([A-Za-z_]+)=(.*)$/.exec(t)
      if (m) {
        key = m[1].toLowerCase()
        fields[key] = m[2] === '' ? [] : [m[2]]
      } else if (key) fields[key].push(t) // more points for pts=
    }
    const nums = (k: string): number[] | undefined => {
      const v = fields[k]?.join(',')
      if (v === undefined) return undefined
      const ns = v.split(',').filter((x) => x.trim() !== '').map(Number)
      return ns.every(Number.isFinite) ? ns : undefined
    }
    const vec = (k: string): Vec3 | undefined => {
      const n = nums(k)
      return n && n.length >= 2 ? [n[0], n[1], n[2] ?? 0] : undefined
    }
    const points = fields.pts
      ?.map((p) => p.split(',').map(Number))
      .filter((p) => p.length >= 2 && p.every(Number.isFinite))
      .slice(0, 64)
      .map((p) => [p[0], p[1], p[2] ?? 0] as Vec3)
    // A key that is present but garbled (pos=a,b,c) drops the part rather than defaulting it.
    const garbled = (['pos', 'to', 'rot'] as const).some((k) => fields[k] !== undefined && vec(k) === undefined) ||
      (['size', 'depth', 'n', 'twist', 'wall', 'blend'] as const).some((k) => fields[k] !== undefined && nums(k) === undefined)
    if (garbled) continue
    const str = (k: string): string | undefined => {
      const v = fields[k]?.join(' ')
      return v === undefined ? undefined : v.replace(/^"|"$/g, '')
    }
    // The prompt names sizes and turns "sx, sy, sz" and "rx, ry, rz": models write them that way too.
    const axes = (keys: string[]): number[] | undefined => {
      const v = keys.map((k) => nums(k)?.[0])
      if (v.every((x) => x === undefined)) return undefined
      let last = 0
      v.forEach((x, i) => {
        if (x !== undefined) last = i
      })
      return v.slice(0, last + 1).map((x) => x ?? 0)
    }
    const size = nums('size') ?? axes(['sx', 'sy', 'sz'])
    const rotAxes = axes(['rx', 'ry', 'rz'])
    const lower = kind.toLowerCase()
    const pathKind = ['tube', 'blob'].includes(lower)
    let pts = points && points.length > 0 ? points : undefined
    let pos = vec('pos')
    // Tubes are drawn through their points in world space. A tube whose pos lies outside its own
    // points was written relative to pos (a pipe "at the valve"): shift the points there.
    if (lower === 'tube' && pts && pos && !insideBox(pos, pts, 0.25)) {
      const at = pos
      pts = pts.map((q) => [q[0] + at[0], q[1] + at[1], q[2] + at[2]] as Vec3)
      pos = undefined
    }
    const candidate: Record<string, unknown> = {
      id,
      kind: lower,
      // A path drawn through points sits where its points are (for camera framing and pivots).
      pos: pos ?? (pts && pathKind ? midpoint(pts) : [0, 0, 0]),
      to: vec('to'),
      size,
      rot: vec('rot') ?? (rotAxes ? [rotAxes[0] ?? 0, rotAxes[1] ?? 0, rotAxes[2] ?? 0] : undefined),
      points: pts,
      depth: nums('depth')?.[0],
      color: str('color')?.toLowerCase(),
      material: str('material')?.toLowerCase(),
      parent: str('parent'),
      text: str('text'),
      n: nums('n')?.[0],
      twist: nums('twist')?.[0],
      wall: nums('wall')?.[0],
      blend: nums('blend')?.[0]
    }
    for (const k of Object.keys(candidate)) if (candidate[k] === undefined) delete candidate[k]
    const parsed = PrimSchema.safeParse(candidate)
    if (parsed.success) out.push(parsed.data as Prim)
  }
  return out
}

/** A readable name for a part: its label's text, else its id (or subsystem) in words. */
export function partName(p: Prim, all: Prim[]): string {
  const label = all.find((q) => q.kind === 'label' && q.id === `${p.id}_label`)
  const generic = /^(part|piece|obj|object|item|mesh|shape|p)[_-]?\d*$/i.test(p.id)
  const raw = label?.text ?? (generic && p.parent ? p.parent : p.id.replace(/[_-]?\d+$/, '') || p.id)
  return raw.replace(/[_-]+/g, ' ').trim()
}

/** Rough size of a part (its largest dimension), for camera framing. */
export function primExtent(p: Prim): number {
  const s = p.size ?? []
  const pts = [...(p.points ?? []), ...(p.to ? [p.to] : [])]
  const fromPts = pts.length ? Math.max(...pts.map((q) => Math.hypot(q[0] - p.pos[0], q[1] - p.pos[1], q[2] - p.pos[2]))) : 0
  return Math.max(0.3, ...s.map((v) => v * (['sphere', 'gear', 'fan', 'wheel', 'piston', 'motor', 'blob'].includes(p.kind) ? 2 : 1)), fromPts)
}

/** Centre and radius of the parts a focus target names ('all' = everything visible). */
export function focusBox(prims: DrawPrim[], target: string): { centre: Vec3; radius: number } | null {
  const hit = prims.filter(
    (p) => p.visible && p.kind !== 'label' && (target === 'all' || p.id === target || p.parent === target || p.group === target)
  )
  if (hit.length === 0) return null
  const c = centroid(hit)
  const radius = Math.max(...hit.map((p) => Math.hypot(p.pos[0] - c[0], p.pos[1] - c[1], p.pos[2] - c[2]) + primExtent(p) / 2))
  return { centre: c, radius: Math.max(0.5, radius) }
}


export interface Box3 {
  min: Vec3
  max: Vec3
}

/** The part's box in its own frame (before rot), matching how the renderer builds it. */
function localBox(p: Prim): Box3 | null {
  const s = p.size ?? []
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 => ({ min: [x0, y0, z0], max: [x1, y1, z1] })
  const round = (r: number, y0: number, y1: number): Box3 => box(-r, y0, -r, r, y1, r)
  switch (p.kind) {
    case 'box':
    case 'rbox': {
      const [w = 1, h = s[0] ?? 1, d = s[0] ?? 1] = s
      return box(-w / 2, -h / 2, -d / 2, w / 2, h / 2, d / 2)
    }
    case 'wedge': {
      const [w = 4, h = 2, d = 2] = s
      return box(-w / 2, 0, -d / 2, w / 2, h, d / 2)
    }
    case 'sphere': {
      const r = s[0] ?? 0.5
      return round(r, -r, r)
    }
    case 'cylinder':
    case 'cone': {
      const [r = 0.5, h = 1] = s
      return round(r, -h / 2, h / 2)
    }
    case 'capsule': {
      const [r = 0.4, len = 1] = s
      return round(r, -len / 2 - r, len / 2 + r)
    }
    case 'torus': {
      const [R = 1, r = 0.25] = s
      return box(-R - r, -R - r, -r, R + r, R + r, r)
    }
    case 'gear':
    case 'piston': {
      const [r = 1, t = 0.3] = s
      return round(r, -t / 2, t / 2)
    }
    case 'fan': {
      const [r = 1, hub = 0.25 * r] = s
      return round(r, -Math.max(hub / 2, 0.15 * r), Math.max(hub / 2, 0.15 * r))
    }
    case 'wheel': {
      const [r = 1, w = 0.35 * r] = s
      return round(r, -w / 2, w / 2)
    }
    case 'spring': {
      const [r = 0.5, len = 2, wire = 0.06] = s
      return round(r + wire, -len / 2, len / 2)
    }
    case 'bolt': {
      const [r = 0.2, len = 1.2] = s
      return round(1.8 * r, -len / 2, len / 2 + 1.2 * r)
    }
    case 'chip': {
      const [w = 1, d = 1] = s
      return box(-0.6 * w, 0, -d / 2, 0.6 * w, 0.12 * Math.min(w, d) + 0.05, d / 2)
    }
    case 'motor': {
      const [r = 0.5, len = 1.2] = s
      return round(r, -len / 2, len / 2 + 0.35 * len)
    }
    case 'rod': {
      const [len = 2, w = 0.4, t = 0.15] = s
      return box(-0.75 * w, -len / 2 - 0.75 * w, -t / 2, 0.75 * w, len / 2 + 0.45 * w, t / 2)
    }
    case 'wing': {
      const [span = 4, chord = 1] = s
      const sweep = Math.abs((span / 2) * Math.tan(((p.twist ?? 0) * Math.PI) / 180))
      return box(-span / 2, -0.15 * chord, -chord / 2, span / 2, 0.15 * chord, chord / 2 + sweep)
    }
    case 'extrude': {
      const pts = p.points ?? []
      if (pts.length === 0) return null
      const d = p.depth ?? 0.2
      const xs = pts.map((q) => q[0])
      const ys = pts.map((q) => q[1])
      return box(Math.min(...xs), Math.min(...ys), -d / 2, Math.max(...xs), Math.max(...ys), d / 2)
    }
    case 'blob': {
      if (p.points) return null // a tube in world coordinates: see worldBox
      const [rx = 0.5, ry = s[0] ?? 0.5, rz = s[0] ?? 0.5] = s
      return box(-rx, -ry, -rz, rx, ry, rz)
    }
    case 'lathe': {
      const pts = p.points ?? []
      if (pts.length === 0) return null
      const r = Math.max(...pts.map((q) => Math.abs(q[0])))
      return round(r, Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[1])))
    }
    default:
      return null // plane, arrow, line, label, tube (world coordinates: see worldBox)
  }
}

/** Parts that turn about an axle, most telling first; their axle in their own frame. */
const AXLE_KINDS = ['fan', 'wheel', 'gear', 'motor', 'cylinder', 'lathe', 'cone', 'torus', 'spring', 'bolt'] as const
const AXLE_LOCAL: Record<string, Vec3> = { torus: [0, 0, 1] } // the rest turn about their y axis

const unit = (v: Vec3): Vec3 => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / len, v[1] / len, v[2] / len]
}
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
/** How far point p is from the line through `on` along the unit vector `axis`. */
const offLine = (p: Vec3, on: Vec3, axis: Vec3): number => {
  const d = sub(p, on)
  const along = dot(d, axis)
  return Math.hypot(d[0] - axis[0] * along, d[1] - axis[1] * along, d[2] - axis[2] * along)
}

/** Whether two turns are about the same axle line (then one simply replaces the other). */
function sameAxle(a: Turn, b: Turn, tol: number): boolean {
  const ua = unit(a.spin)
  return Math.abs(dot(ua, unit(b.spin))) > 0.999 && offLine(b.pivot, a.pivot, ua) <= tol
}

type RotOf = (p: Prim) => Vec3 | undefined
type PosOf = (p: Prim) => Vec3

/**
 * The axle a set of parts turns about: the axis of its most telling part (a fan, wheel, gear or
 * motor; else the round part most of the others line up with), as it is oriented, through that
 * part's centre. Blades and spokes (round parts pointing away from the middle in different
 * directions) are not axles: without anything better, the axle is square to them, through the
 * middle. Null when nothing in the set is round.
 */
export function axleOf(parts: Prim[], rotOf: RotOf, posOf: PosOf = (p) => p.pos): { axis: Vec3; pos: Vec3; id: string } | null {
  const kinds = AXLE_KINDS as readonly string[]
  const rank = (p: Prim): number => kinds.indexOf(p.kind)
  const round = parts.filter((p) => kinds.includes(p.kind))
  if (round.length === 0) return null
  const axisOf = (p: Prim): Vec3 => unit(rotateXYZ(AXLE_LOCAL[p.kind] ?? [0, 1, 0], rotOf(p) ?? [0, 0, 0]))
  const best = Math.min(...round.map(rank))
  let candidates = round.filter((p) => rank(p) === best)
  if (best > kinds.indexOf('motor')) {
    const mid = centroid(parts.map((p) => ({ ...p, pos: posOf(p) })))
    const radial = round.filter((p) => {
      const d = sub(posOf(p), mid)
      const far = Math.hypot(d[0], d[1], d[2])
      return far > primExtent(p) * 0.25 && Math.abs(dot(unit(d), axisOf(p))) > 0.8
    })
    const fanned = radial.find((p) => Math.abs(dot(axisOf(p), axisOf(radial[0]))) < 0.9)
    if (fanned) {
      const rest = round.filter((p) => !radial.includes(p))
      if (rest.length === 0) return { axis: unit(cross(axisOf(radial[0]), axisOf(fanned))), pos: mid, id: '' }
      const top = Math.min(...rest.map(rank))
      candidates = rest.filter((p) => rank(p) === top)
    }
  }
  // Among equals, the one the others line up with (a crankshaft's journals, not one of its pins).
  const lined = (a: Prim): number =>
    candidates
      .filter((b) => Math.abs(dot(axisOf(a), axisOf(b))) > 0.99 && offLine(posOf(b), posOf(a), axisOf(a)) <= primExtent(a) * 0.05 + 0.02)
      .reduce((sum, b) => sum + primExtent(b), 0)
  const main = [...candidates].sort((a, b) => lined(b) - lined(a) || primExtent(b) - primExtent(a))[0]
  return { axis: axisOf(main), pos: posOf(main), id: main.id }
}

/**
 * The spin to use for a part or subsystem: the given speed (and sense), about its axle (see
 * axleOf) as it is oriented. Without a round part the spin stays as written.
 */
export function axleSpin(parts: Prim[], given: Vec3, rotOf: RotOf, posOf?: PosOf): Vec3 {
  const speed = Math.hypot(given[0], given[1], given[2])
  const axle = speed === 0 ? null : axleOf(parts, rotOf, posOf)
  if (!axle) return given
  const sense = dot(axle.axis, given) < 0 ? -1 : 1
  const out = axle.axis.map((v) => Number((v * speed * sense).toFixed(4))) as Vec3
  return out.map((v) => (Object.is(v, -0) ? 0 : v)) as Vec3
}

/**
 * A plain cylinder turning about its own axis looks perfectly still (a shaft, a roller, a crank
 * drawn as a rod), so the renderer paints a stripe on it. True for exactly those parts.
 */
export function spinUnseen(p: DrawPrim): boolean {
  if (p.kind !== 'cylinder' || !p.spin || p.swing || Math.hypot(...p.spin) === 0) return false
  const axis = unit(rotateXYZ([0, 1, 0], p.rot ?? [0, 0, 0]))
  return Math.abs(dot(axis, unit(p.spin))) > 0.99 && offLine(p.pos, p.pivot ?? p.pos, axis) <= 0.05 * (p.size?.[0] ?? 0.5) + 0.01
}

interface Assembly {
  parts: Prim[]
  spin: Vec3
  pivot: Vec3
  /** id of the part whose axle it turns about ('' when it has none) */
  axle: string
}

/**
 * What a spin op turns: each connected body among the parts it names, about its own axle. A
 * hub with its blades is one body; four propellers named as one group are four bodies, each
 * turning in place. Loose pieces without an axle of their own (blades that don't quite touch the
 * hub) join the nearest body. Without any round part, everything turns about the shared centre.
 */
export function spinAssemblies(parts: Prim[], given: Vec3, rotOf: RotOf, posOf: PosOf = (p) => p.pos, tol = 0.05): Assembly[] {
  if (parts.length === 0) return []
  const kinds = AXLE_KINDS as readonly string[]
  const whole = (): Assembly[] => {
    const axle = axleOf(parts, rotOf, posOf)
    return [{ parts, spin: axleSpin(parts, given, rotOf, posOf), pivot: axle?.pos ?? centroid(parts.map((p) => ({ ...p, pos: posOf(p) }))), axle: axle?.id ?? '' }]
  }
  if (parts.length === 1 || !parts.some((p) => kinds.includes(p.kind))) return whole()
  const boxes = parts.map((p) => worldBox({ ...p, pos: posOf(p), rot: rotOf(p) }) ?? { min: posOf(p), max: posOf(p) })
  const root = parts.map((_, i) => i)
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])))
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) if (boxGap(boxes[i], boxes[j]) <= tol) root[find(i)] = find(j)
  const bodies = new Map<number, number[]>()
  parts.forEach((_, i) => bodies.set(find(i), [...(bodies.get(find(i)) ?? []), i]))
  if (bodies.size === 1) return whole()
  const axled = [...bodies.values()].filter((b) => b.some((i) => kinds.includes(parts[i].kind)))
  const loose = [...bodies.values()].filter((b) => !axled.includes(b))
  const gap = (a: number[], b: number[]): number => Math.min(...a.flatMap((i) => b.map((j) => boxGap(boxes[i], boxes[j]))))
  const joined = axled.map((b) => [...b])
  for (const l of loose) {
    const nearest = axled.map((b, k) => ({ k, d: gap(l, b) })).sort((x, y) => x.d - y.d)[0]
    joined[nearest.k].push(...l)
  }
  return joined.map((b) => {
    const body = b.sort((x, y) => x - y).map((i) => parts[i])
    const axle = axleOf(body, rotOf, posOf)
    return { parts: body, spin: axleSpin(body, given, rotOf, posOf), pivot: axle?.pos ?? posOf(body[0]), axle: axle?.id ?? body[0].id }
  })
}

/** Rotates by Euler angles in degrees, in three.js's default XYZ order. */
function rotateXYZ(v: Vec3, deg: Vec3): Vec3 {
  const [ax, ay, az] = deg.map((d) => (d * Math.PI) / 180)
  let [x, y, z] = v
  ;[x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)]
  ;[x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)]
  ;[y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)]
  return [x, y, z]
}

/** Axis-aligned box of a solid part in world coordinates, or null for non-solid parts. */
export function worldBox(p: Prim): Box3 | null {
  if (p.kind === 'tube' || (p.kind === 'blob' && p.points)) {
    const pts = p.points ?? []
    if (pts.length === 0) return null
    const r = p.kind === 'blob' ? Math.max(p.size?.[0] ?? 0.2, p.size?.[1] ?? 0) : (p.size?.[0] ?? 0.05)
    return {
      min: [0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k])) - r) as Vec3,
      max: [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k])) + r) as Vec3
    }
  }
  const b = localBox(p)
  if (!b) return null
  const rot = p.rot ?? [0, 0, 0]
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const cx of [b.min[0], b.max[0]])
    for (const cy of [b.min[1], b.max[1]])
      for (const cz of [b.min[2], b.max[2]]) {
        const w = rotateXYZ([cx, cy, cz], rot)
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], w[k] + p.pos[k])
          max[k] = Math.max(max[k], w[k] + p.pos[k])
        }
      }
  return { min, max }
}

/** Distance between two boxes (0 when they touch or overlap). */
function boxGap(a: Box3, b: Box3): number {
  const d = [0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k]))
  return Math.hypot(d[0], d[1], d[2])
}

/** Whether p lies inside the box around the points, grown by `margin` of its size (at least 0.5). */
function insideBox(p: Vec3, points: Vec3[], margin: number): boolean {
  return [0, 1, 2].every((k) => {
    const lo = Math.min(...points.map((q) => q[k]))
    const hi = Math.max(...points.map((q) => q[k]))
    const pad = Math.max(0.5, (hi - lo) * margin)
    return p[k] >= lo - pad && p[k] <= hi + pad
  })
}

function midpoint(points: Vec3[]): Vec3 {
  const n = points.length
  return [0, 1, 2].map((k) => Number((points.reduce((a, q) => a + q[k], 0) / n).toFixed(3))) as Vec3
}
