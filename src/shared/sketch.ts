/**
 * Sketch mode: hand-drawn 2D illustrations built live, step by step: the water cycle,
 * a circuit, forces on a block, light through a lens, a labelled cell, an exact triangle.
 *
 * The model writes items in a compact text format (one per line, like the 3D parts):
 *   sea water pos=30,60 size=50,10
 *   evap arrow pts=35,52 40,35 46,24 color=#3b82c4 flow=1 text="evaporation"
 * Every item is validated with zod; the renderer only draws shapes and ready-made symbols.
 * Canvas: x 0..100 left to right, y 0..70 top to bottom. Pure: no DOM, for tests.
 */
import { z } from 'zod'
import { colorSchema } from './scene'
import doodleNames from './doodleNames.json'

export const SKETCH_W = 100
export const SKETCH_H = 70

export const SKETCH_SHAPES = ['rect', 'circle', 'ellipse', 'line', 'arrow', 'curve', 'poly', 'text', 'label', 'triangle', 'angle', 'icon'] as const
export const DOODLE_NAMES: readonly string[] = Object.values(doodleNames).flat()
const doodleSet = new Set(DOODLE_NAMES)
export const SKETCH_SYMBOLS = [
  // nature
  'sun', 'cloud', 'raindrop', 'snowflake', 'tree', 'plant', 'leaf', 'flower', 'mountain', 'water', 'flame',
  'fish', 'bird',
  // people and places
  'person', 'person_lying', 'house', 'factory', 'car', 'ambulance',
  // tech
  'laptop', 'phone', 'server', 'router', 'tower', 'satellite', 'globe', 'wifi',
  // everyday
  'envelope', 'lock', 'clock', 'book', 'page', 'coin', 'gear', 'heart', 'brain', 'lightning', 'magnifier', 'speech',
  // circuits and physics
  'battery', 'resistor', 'bulb', 'switch', 'capacitor', 'ground', 'meter', 'magnet', 'lens', 'prism',
  // lab and biology
  'beaker', 'flask', 'testtube', 'thermometer', 'cell', 'atom', 'eye'
] as const
export const SKETCH_KINDS = [...SKETCH_SHAPES, ...SKETCH_SYMBOLS] as const
export type SketchKind = (typeof SKETCH_KINDS)[number]

const coord = z.number().finite().min(-50).max(150)
const pt = z.tuple([coord, coord])
const sketchId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/)
/** A named point on another item, e.g. `patient.chest` (see ANCHORS). */
const REF = /^([a-zA-Z][a-zA-Z0-9_-]{0,31})(?:\.([a-z_]{1,16}))?$/ // a bare id means its center
const refSchema = z.string().regex(REF)

export const SketchItemSchema = z
  .object({
    id: sketchId,
    kind: z.enum(SKETCH_KINDS),
    pos: pt.optional(),
    size: z.array(z.number().finite().positive().max(200)).max(2).optional(),
    pts: z.array(pt).max(64).optional(),
    to: pt.optional(),
    text: z.string().trim().min(1).max(60).optional(),
    color: colorSchema.optional(),
    fill: colorSchema.optional(),
    rot: z.number().finite().min(-360).max(360).optional(),
    dashed: z.boolean().optional(),
    flow: z.boolean().optional(),
    angles: z.boolean().optional(),
    sides: z.tuple([z.number().positive().max(10000), z.number().positive().max(10000), z.number().positive().max(10000)]).optional(),
    parent: sketchId.optional(),
    name: z.string().max(40).optional(),
    /** Points given as anchors of other items instead of numbers (resolved when drawn). */
    refs: z
      .object({ pos: refSchema.optional(), to: refSchema.optional(), pts: z.array(refSchema.nullable()).max(64).optional() })
      .strict()
      .optional()
  })
  .strict()
  .refine((s) => (s.kind === 'icon' ? s.name !== undefined && doodleSet.has(s.name) : s.name === undefined), 'icon needs a known name')
  .refine((s) => (['line', 'arrow', 'curve'].includes(s.kind) ? (s.pts?.length ?? 0) >= 2 : true), 'lines need 2+ points')
  .refine((s) => (s.kind === 'poly' ? (s.pts?.length ?? 0) >= 3 : true), 'poly needs 3+ points')
  .refine((s) => (s.kind === 'angle' ? s.pts?.length === 3 : true), 'angle needs 3 points (the middle is the corner)')
  .refine((s) => (s.kind === 'text' || s.kind === 'label' ? s.text !== undefined : true), 'text needs text')
  .refine((s) => (s.kind === 'label' ? s.pos !== undefined : true), 'label needs pos')
  .refine((s) => (s.kind === 'triangle' ? s.sides !== undefined && isTriangle(s.sides) : true), 'triangle needs valid sides')
  .refine(
    (s) => (['line', 'arrow', 'curve', 'poly', 'angle'].includes(s.kind) ? true : s.pos !== undefined),
    'needs pos'
  )
export type SketchItem = z.infer<typeof SketchItemSchema>

export const MAX_SKETCH_ITEMS = 60
export const MAX_SKETCH_TOTAL = 160

function isTriangle([a, b, c]: [number, number, number]): boolean {
  return a + b > c && a + c > b && b + c > a
}

/** Parses the compact item lines; malformed or unknown items are dropped. */
export function parseSketch(text: unknown, max = MAX_SKETCH_ITEMS): SketchItem[] {
  if (typeof text !== 'string') return []
  const out: SketchItem[] = []
  for (const raw of text.split(/\r?\n|;/)) {
    if (out.length >= max) break
    const line = raw.trim()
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
    const point = (k: string): [number, number] | undefined => {
      const n = nums(k)
      return n && n.length >= 2 ? [n[0], n[1]] : undefined
    }
    const flag = (k: string): boolean | undefined =>
      fields[k] === undefined ? undefined : !/^(0|false|no)$/i.test(fields[k].join(''))
    const str = (k: string): string | undefined => {
      const v = fields[k]?.join(' ')
      return v === undefined ? undefined : v.replace(/^"|"$/g, '')
    }
    // pos=patient.chest, to=..., and pts entries can name a point on another item.
    const refOf = (k: string): string | undefined => {
      const v = fields[k]?.join('')
      return v !== undefined && REF.test(v) ? v : undefined
    }
    const ptRefs: (string | null)[] = []
    const pts = fields.pts
      ?.flatMap((p): [number, number][] => {
        if (REF.test(p)) {
          ptRefs.push(p)
          return [[0, 0]]
        }
        const n = p.split(',').map(Number)
        if (n.length < 2 || !n.every(Number.isFinite)) return []
        ptRefs.push(null)
        return [[n[0], n[1]]]
      })
      .slice(0, 64)
    const refs: { pos?: string; to?: string; pts?: (string | null)[] } = {}
    if (refOf('pos')) refs.pos = refOf('pos')
    if (refOf('to')) refs.to = refOf('to')
    if (ptRefs.some((r) => r !== null)) refs.pts = ptRefs.slice(0, 64)
    // A key that is present but garbled drops the item rather than guessing.
    if ((['pos', 'to'] as const).some((k) => fields[k] !== undefined && point(k) === undefined && !refOf(k))) continue
    if ((['size', 'rot', 'sides'] as const).some((k) => fields[k] !== undefined && nums(k) === undefined)) continue
    const sides = nums('sides')
    const candidate: Record<string, unknown> = {
      id,
      kind: kind.toLowerCase(),
      pos: refs.pos ? [0, 0] : point('pos'),
      size: nums('size'),
      pts: pts && pts.length > 0 ? pts : undefined,
      to: refs.to ? [0, 0] : point('to'),
      text: str('text'),
      color: str('color')?.toLowerCase(),
      fill: str('fill')?.toLowerCase(),
      rot: nums('rot')?.[0],
      dashed: flag('dashed'),
      flow: flag('flow'),
      angles: flag('angles'),
      sides: sides && sides.length === 3 ? sides : sides ? [] : undefined,
      parent: str('parent'),
      name: str('name')?.toLowerCase(),
      refs: Object.keys(refs).length > 0 ? refs : undefined
    }
    for (const k of Object.keys(candidate)) if (candidate[k] === undefined) delete candidate[k]
    const parsed = SketchItemSchema.safeParse(candidate)
    if (parsed.success) out.push(parsed.data)
  }
  return out
}

export interface TriangleGeometry {
  /** Vertices A, B, C (canvas units, y down): side a = BC, b = CA, c = AB. */
  points: [[number, number], [number, number], [number, number]]
  /** Interior angles at A, B, C in degrees. */
  angles: [number, number, number]
}

/**
 * A triangle drawn to its true shape: AB along the bottom, C above it, scaled so the longest
 * side is `size` canvas units and centred on `pos`.
 */
export function triangleGeometry(sides: [number, number, number], pos: [number, number], size = 40): TriangleGeometry {
  const [a, b, c] = sides
  const cx = (b * b + c * c - a * a) / (2 * c)
  const cy = -Math.sqrt(Math.max(0, b * b - cx * cx))
  const raw: [number, number][] = [
    [0, 0],
    [c, 0],
    [cx, cy]
  ]
  const k = size / Math.max(a, b, c)
  const xs = raw.map((p) => p[0] * k)
  const ys = raw.map((p) => p[1] * k)
  const ox = pos[0] - (Math.min(...xs) + Math.max(...xs)) / 2
  const oy = pos[1] - (Math.min(...ys) + Math.max(...ys)) / 2
  const points = raw.map((_, i) => [xs[i] + ox, ys[i] + oy]) as TriangleGeometry['points']
  const deg = (x: number): number => (Math.acos(Math.min(1, Math.max(-1, x))) * 180) / Math.PI
  const A = deg((b * b + c * c - a * a) / (2 * b * c))
  const B = deg((a * a + c * c - b * b) / (2 * a * c))
  return { points, angles: [A, B, 180 - A - B] }
}

// --- The sketch so far ----------------------------------------------------------------------

export const SKETCH_OPS = ['highlight', 'hide', 'show', 'flow', 'stop'] as const
export type SketchOp = (typeof SKETCH_OPS)[number]

export interface SketchState {
  /** Every item drawn so far, with the step that added it. */
  items: (SketchItem & { addedAt: number })[]
  /** Step that started the sketch (changes => a new sketch). */
  step: number
  /** The step being shown. */
  current: number
  ops: { op: SketchOp; target: string }[]
  /** Ids highlighted in the current step (its new items, plus highlight ops). */
  highlight: string[]
}

export type DrawItem = SketchItem & { visible: boolean; highlighted: boolean; fresh: boolean; flowing: boolean }

/** The latest sketch up to `upTo`, built from sketch / sketch_add / sketch_op actions in order. */
export function sketchFor(steps: { actions: readonly unknown[] }[], upTo: number, base: SketchState | null = null): SketchState | null {
  let state: SketchState | null = base ? { ...base, items: [...base.items], ops: [...base.ops], highlight: [], current: -1, step: -1 } : null
  steps.slice(0, upTo + 1).forEach((s, step) => {
    for (const raw of s.actions) {
      const a = raw as { type?: string; items?: SketchItem[]; op?: SketchOp; target?: string }
      if (a.type === 'sketch' && a.items) {
        state = { items: a.items.map((i) => ({ ...i, addedAt: step })), step, current: step, ops: [], highlight: [] }
        if (step === upTo) state.highlight.push(...a.items.map((i) => i.id))
      } else if (a.type === 'sketch_add' && a.items && state) {
        const taken = new Set(state.items.map((i) => i.id))
        const fresh = a.items.filter((i) => !taken.has(i.id) && (taken.add(i.id), true)).slice(0, Math.max(0, MAX_SKETCH_TOTAL - state.items.length))
        state.items.push(...fresh.map((i) => ({ ...i, addedAt: step })))
        if (step === upTo) state.highlight.push(...fresh.map((i) => i.id))
      } else if (a.type === 'sketch_op' && a.op && a.target && state) {
        state.ops.push({ op: a.op, target: a.target })
        if (a.op === 'highlight' && step === upTo) state.highlight.push(a.target)
      }
    }
  })
  const done = state as SketchState | null
  if (done) done.current = upTo
  return done
}

// --- Anchors: named points on items -------------------------------------------------------
// In each item's own units: x, y from -1 to 1 across its box (y down), before rotation.

const BOX: Record<string, [number, number]> = {
  center: [0, 0], top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0],
  top_left: [-1, -1], top_right: [1, -1], bottom_left: [-1, 1], bottom_right: [1, 1]
}
const BODY: Record<string, [number, number]> = {
  head: [0, -0.72], face: [0, -0.72], mouth: [0, -0.6], neck: [0, -0.48], chest: [0, -0.22], belly: [0, 0.08],
  hand: [0.5, 0.17], left_hand: [-0.5, 0.17], right_hand: [0.5, 0.17], legs: [0, 0.55], feet: [0, 0.92]
}
const ENDS: Record<string, [number, number]> = { start: [-1, 0], end: [1, 0] }
/** Named points of the ready-made symbols (besides the box points every item has). */
export const ANCHORS: Partial<Record<SketchKind, Record<string, [number, number]>>> = {
  person: BODY,
  person_lying: BODY,
  car: { front: [1, 0.1], back: [-1, 0.1], wheel: [-0.55, 0.4], roof: [0, -0.55] },
  ambulance: { front: [1, 0.1], back: [-1, 0], cross: [-0.35, -0.17], wheel: [-0.55, 0.45], roof: [-0.3, -0.6] },
  house: { door: [0, 0.65], roof: [0, -0.5], wall: [-0.4, 0.3] },
  factory: { chimney: [0.58, -0.85], smoke: [0.8, -1.2], roof: [-0.3, -0.3] },
  tree: { trunk: [0, 0.6], leaves: [0, -0.35] },
  plant: { roots: [0, 0.9], leaves: [0, -0.1], stem: [0, 0.4] },
  flower: { petals: [0, -0.2], stem: [0, 0.6] },
  laptop: { screen: [0, -0.25], keyboard: [0, 0.42] },
  phone: { screen: [0, 0] },
  bulb: { glass: [0, -0.2], base: [0, 0.9] },
  beaker: { liquid: [0, 0.5], mouth: [0, -0.85] },
  flask: { liquid: [0, 0.6], mouth: [0, -0.9] },
  testtube: { liquid: [0, 0.5], mouth: [0, -0.95] },
  thermometer: { bulb: [0, 0.72] },
  cell: { nucleus: [0.15, -0.05] },
  atom: { nucleus: [0, 0] },
  eye: { pupil: [0, 0], lens: [0, 0] },
  battery: ENDS, resistor: ENDS, switch: ENDS, capacitor: ENDS, meter: ENDS,
  ground: { start: [0, -1] },
  magnet: { north: [-0.5, 0], south: [0.5, 0] },
  satellite: { dish: [0, 0.45], panel: [-0.7, 0] },
  tower: { top: [0, -0.68] },
  server: { top: [0, -0.92] }
}
const SHAPE_HALF: Partial<Record<SketchKind, (s: number[] | undefined) => [number, number]>> = {
  rect: (s) => [(s?.[0] ?? 20) / 2, (s?.[1] ?? (s?.[0] ?? 20) * 0.6) / 2],
  circle: (s) => [(s?.[0] ?? 10) / 2, (s?.[0] ?? 10) / 2],
  ellipse: (s) => [(s?.[0] ?? 16) / 2, (s?.[1] ?? 10) / 2],
  text: () => [0, 0],
  label: () => [0, 0]
}

/** Where a named point of an item is on the canvas (null if it has no such point). */
export function anchorPoint(item: SketchItem, part: string): [number, number] | null {
  if (item.kind === 'line' || item.kind === 'arrow' || item.kind === 'curve') {
    const p = item.pts ?? []
    if (p.length === 0) return null
    const at = part === 'start' ? p[0] : part === 'end' ? p[p.length - 1] : part === 'middle' || part === 'center' ? p[Math.floor((p.length - 1) / 2)] : null
    return at ? [at[0], at[1]] : null
  }
  if (item.kind === 'poly' && item.pts && part === 'center') {
    return [item.pts.reduce((a, q) => a + q[0], 0) / item.pts.length, item.pts.reduce((a, q) => a + q[1], 0) / item.pts.length]
  }
  if (!item.pos) return null
  // People are much narrower than tall: their box points sit on the figure itself (about 0.55 of
  // the half height to each side), on screen (a lying person's top is its upper side, not its head).
  if (PEOPLE.includes(item.kind) && BOX[part] && !ANCHORS[item.kind]?.[part]) {
    const h = (item.kind === 'person' ? (item.size?.[1] ?? item.size?.[0] ?? 12) : (item.size?.[0] ?? 12)) / 2
    const [bx, by] = BOX[part]
    return item.kind === 'person' ? [item.pos[0] + bx * 0.55 * h, item.pos[1] + by * h] : [item.pos[0] + bx * h, item.pos[1] + by * 0.55 * h]
  }
  const local = ANCHORS[item.kind]?.[part] ?? BOX[part]
  if (!local) return null
  const half = SHAPE_HALF[item.kind]?.(item.size) ?? [(item.size?.[0] ?? 12) / 2, (item.size?.[1] ?? item.size?.[0] ?? 12) / 2]
  // A lying person is drawn turned head-left at its true shape (size w is its length).
  const lying = item.kind === 'person_lying'
  // A standing person keeps its shape too (size h is its height).
  const [hx, hy] = lying ? [half[0], half[0]] : item.kind === 'person' ? [half[1], half[1]] : half
  const a = (((item.rot ?? 0) - (lying ? 90 : 0)) * Math.PI) / 180
  const x = local[0] * hx
  const y = local[1] * hy
  return [item.pos[0] + x * Math.cos(a) - y * Math.sin(a), item.pos[1] + x * Math.sin(a) + y * Math.cos(a)]
}

const PEOPLE: readonly string[] = ['person', 'person_lying']

/**
 * The item an anchor names, among the items already placed. Models slip on ids, so when no
 * item has that id it also accepts: an item of that kind or icon name (`lungs` for an icon
 * named lungs, `water` for a water item), an id that starts with it or that it starts with
 * (`pat` / `patient`), and the only person when the part is a body part.
 */
function anchorTarget(id: string, part: string | undefined, placed: Map<string, SketchItem>): SketchItem | undefined {
  const exact = placed.get(id)
  if (exact) return exact
  const all = [...placed.values()]
  const one = (xs: SketchItem[]): SketchItem | undefined => (xs.length === 1 ? xs[0] : undefined)
  const low = id.toLowerCase()
  return (
    one(all.filter((i) => i.kind === low || i.name === low)) ??
    one(all.filter((i) => low.length >= 3 && (i.id.toLowerCase().startsWith(low) || (i.id.length >= 3 && low.startsWith(i.id.toLowerCase()))))) ??
    (part && part in BODY ? one(all.filter((i) => PEOPLE.includes(i.kind))) : undefined)
  )
}

/**
 * Turns anchors (`pos=patient.chest`) into canvas points, using the other items of the same
 * drawing. An item can only be anchored to items that are themselves placed (so nothing
 * follows a lost item to a corner); items whose anchor can't be found are left out until it can.
 * An unknown part falls back to the item's center.
 */
export function placeAnchors<T extends SketchItem>(items: T[]): T[] {
  const ids = new Set(items.map((i) => i.id))
  const placed = new Map<string, SketchItem>()
  for (const i of items) if (!i.refs) placed.set(i.id, i)
  const find = (ref: string): [number, number] | null | 'wait' => {
    const m = REF.exec(ref)
    if (!m) return null
    const target = anchorTarget(m[1], m[2], placed)
    if (!target) return ids.has(m[1]) ? 'wait' : null // exists but not placed yet
    return anchorPoint(target, m[2] ?? 'center') ?? anchorPoint(target, 'center')
  }
  const place = (i: T): T | null => {
    const out = { ...i }
    const one = (ref: string | undefined): [number, number] | undefined | null => {
      if (!ref) return undefined
      const p = find(ref)
      return p === 'wait' ? null : p
    }
    const pos = one(i.refs!.pos)
    const to = one(i.refs!.to)
    if (pos === null || to === null) return null
    if (pos) out.pos = pos
    if (to) out.to = to
    if (i.refs!.pts && i.pts) {
      const pts = i.pts.map((q, n) => (i.refs!.pts![n] ? one(i.refs!.pts![n]!) : q))
      if (pts.some((q) => q === null || q === undefined)) return null
      out.pts = pts as [number, number][]
    }
    return out
  }
  // Keep placing until nothing changes (anchors on anchored items work in any order).
  for (let changed = true; changed; ) {
    changed = false
    for (const i of items) {
      if (placed.has(i.id)) continue
      const p = place(i)
      if (p) {
        placed.set(i.id, p)
        changed = true
      }
    }
  }
  return items.filter((i) => placed.has(i.id)).map((i) => placed.get(i.id) as T)
}

/** What to draw: visibility and motion after every op, and which items are new or highlighted. */
export function resolveSketch(state: SketchState): DrawItem[] {
  const hit = (i: SketchItem, t: string): boolean => t === 'all' || i.id === t || i.parent === t
  const hidden = new Set<string>()
  const flowing = new Set(state.items.filter((i) => i.flow).map((i) => i.id))
  for (const { op, target } of state.ops) {
    for (const i of state.items) {
      if (!hit(i, target)) continue
      if (op === 'hide') hidden.add(i.id)
      else if (op === 'show' || op === 'highlight') hidden.delete(i.id)
      else if (op === 'flow') flowing.add(i.id)
      else if (op === 'stop') flowing.delete(i.id)
    }
  }
  const lit = (i: SketchItem): boolean => state.highlight.some((t) => hit(i, t))
  // A new picture's first step highlights everything: then nothing should stand out.
  const allLit = state.items.every(lit)
  return placeAnchors(state.items).map((i) => ({
    ...i,
    visible: !hidden.has(i.id),
    highlighted: !allLit && lit(i),
    fresh: i.addedAt === state.current,
    flowing: flowing.has(i.id)
  }))
}

/** A readable name for an item: its text, else its id in words. */
export function sketchItemName(i: SketchItem): string {
  return (i.text ?? i.name ?? i.id.replace(/[_-]?\d+$/, '')).replace(/[_-]+/g, ' ').trim() || i.id
}
