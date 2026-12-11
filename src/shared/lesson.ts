/**
 * The lesson format. The model never writes code: it fills a lenient object, and every step is
 * then validated strictly here before anything is drawn or spoken. Unknown action types are
 * dropped, numbers are range-checked and clamped to the image, strings are length-limited,
 * LaTeX, formulas and diagram source are screened, and a step without speech is skipped.
 */
import { MAX_SKETCH_ITEMS, SKETCH_OPS, SketchItemSchema, parseSketch } from './sketch'
import katex from 'katex'
import { z } from 'zod'
import { isSafeMermaid, MAX_MERMAID } from './diagram'
import { isSafeFormula } from './formula'
import {
  MAX_PRIMS,
  PrimSchema,
  SCENE_OPS,
  TEMPLATE_IDS,
  idSchema,
  targetSchema,
  moleculeNameSchema,
  parseParts,
  resolveParams,
  type Prim,
  type TemplateId
} from './scene'

export const MODES = ['annotate', 'whiteboard', 'diagram', 'sketch', 'graph', 'scene3d', 'molecule'] as const
export type Mode = (typeof MODES)[number]
export const LIMITS = { steps: 12, actionsPerStep: 6, sceneOpsPerStep: 30, say: 400, label: 60, title: 120, latex: 300, text: 160 }

/** The whiteboard is 100 units wide; y grows downward in the same units, up to this. */
export const BOARD_MAX_Y = 400

/**
 * KaTeX settings for model LaTeX, used both to validate and to render:
 * errors throw, no \href/\url/\html* (trust: false), and limits against macro bombs.
 */
export const KATEX_OPTIONS = {
  throwOnError: true,
  trust: false,
  strict: 'ignore',
  maxSize: 10,
  maxExpand: 200,
  output: 'html'
} as const

export function isValidLatex(latex: string): boolean {
  try {
    katex.renderToString(latex, KATEX_OPTIONS)
    return true
  } catch {
    return false
  }
}

// --- What the app accepts (strict) -------------------------------------------------
const coord = z.number().finite().min(-100000).max(100000)
const size = z.number().finite().positive().max(100000)
const label = z.string().trim().max(LIMITS.label)

const MarkAction = z
  .object({
    type: z.enum(['point', 'circle', 'underline']),
    x: coord,
    y: coord,
    w: size.optional(),
    h: size.optional(),
    label: label.optional()
  })
  .strict()

const ArrowAction = z
  .object({
    type: z.literal('arrow'),
    from: z.tuple([coord, coord]),
    to: z.tuple([coord, coord]),
    label: label.optional()
  })
  .strict()

const boardPoint = z.tuple([
  z.number().finite().min(0).max(100),
  z.number().finite().min(0).max(BOARD_MAX_Y)
])

const BoardWriteAction = z
  .object({
    type: z.literal('board_write'),
    latex: z.string().trim().min(1).max(LIMITS.latex).optional(),
    text: z.string().trim().min(1).max(LIMITS.text).optional(),
    at: boardPoint.optional()
  })
  .strict()
  .refine((a) => (a.latex === undefined) !== (a.text === undefined), 'exactly one of latex or text')

const BoardDrawAction = z
  .object({
    type: z.literal('board_draw'),
    shape: z.enum(['line', 'arrow', 'box', 'circle']),
    from: boardPoint,
    to: boardPoint,
    label: label.optional()
  })
  .strict()

const MermaidAction = z
  .object({ type: z.literal('mermaid'), code: z.string().max(MAX_MERMAID) })
  .strict()
  .refine((a) => isSafeMermaid(a.code), 'unsafe or empty mermaid')

const CropLabelAction = z
  .object({ type: z.literal('crop_label'), x: coord, y: coord, text: z.string().trim().min(1).max(LIMITS.label) })
  .strict()

const finite = z.number().finite().min(-1e6).max(1e6)
const Slider = z
  .object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,9}$/), min: finite, max: finite, value: finite })
  .strict()
  .refine((s) => s.min < s.max, 'min must be below max')
  .refine((s) => !['x', 'e', 'pi'].includes(s.name), 'reserved name')

const PlotAction = z
  .object({
    type: z.literal('plot'),
    fns: z
      .array(z.object({ expr: z.string().trim().min(1).max(160), label: label.optional() }).strict())
      .min(1)
      .max(4),
    domain: z.tuple([finite, finite]).refine(([a, b]) => a < b, 'empty domain'),
    sliders: z.array(Slider).max(4).optional()
  })
  .strict()

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])

const SceneAction = z
  .object({
    type: z.literal('scene'),
    spec: z
      .object({
        template: z.enum(['inclined_plane', 'projectile', 'vectors_3d', 'coordinate_axes']).optional(),
        params: z.record(z.string(), z.number().finite()).optional(),
        objects: z.array(PrimSchema).max(MAX_PRIMS).optional(),
        reveal: z.enum(['all', 'base']).optional()
      })
      .strict()
      .refine((s) => s.template !== undefined || (s.objects?.length ?? 0) > 0, 'needs a template or objects')
  })
  .strict()

const SceneOpAction = z
  .object({
    type: z.literal('scene_op'),
    op: z.enum(SCENE_OPS),
    target: targetSchema,
    to: vec3.optional(),
    period: z.number().finite().min(0.2).max(30).optional(),
    phase: z.number().finite().min(-360).max(360).optional(),
    with: idSchema.optional()
  })
  .strict()
  .refine((a) => (a.op === 'oscillate' || a.op === 'swing' ? a.to !== undefined : true), 'oscillate/swing need an amplitude')
  .refine((a) => (a.op === 'mesh' ? a.with !== undefined : true), 'mesh needs `with`')
  .refine((a) => (a.op === 'move' || a.op === 'rotate' || a.op === 'spin' ? a.to !== undefined : true), 'move/rotate/spin need tx, ty, tz')

const MoleculeAction = z.object({ type: z.literal('molecule'), name: moleculeNameSchema }).strict()

const SceneAddAction = z.object({ type: z.literal('scene_add'), objects: z.array(PrimSchema).min(1).max(MAX_PRIMS) }).strict()

/** Sketch mode: a hand-drawn illustration (items validated in shared/sketch.ts). */
const SketchAction = z.object({ type: z.literal('sketch'), items: z.array(SketchItemSchema).min(1).max(MAX_SKETCH_ITEMS) }).strict()
const SketchAddAction = z.object({ type: z.literal('sketch_add'), items: z.array(SketchItemSchema).min(1).max(MAX_SKETCH_ITEMS) }).strict()
const SketchOpAction = z.object({ type: z.literal('sketch_op'), op: z.enum(SKETCH_OPS), target: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/) }).strict()

export const ActionSchema = z.union([
  MarkAction,
  ArrowAction,
  BoardWriteAction,
  BoardDrawAction,
  MermaidAction,
  CropLabelAction,
  PlotAction,
  SceneAction,
  SceneOpAction,
  MoleculeAction,
  SceneAddAction,
  SketchAction,
  SketchAddAction,
  SketchOpAction
])
export type Action = z.infer<typeof ActionSchema>
export type ScreenAction = Extract<Action, { type: 'point' | 'circle' | 'underline' | 'arrow' }>
export type PlotSpec = Extract<Action, { type: 'plot' }>

export function isScreenAction(a: Action): a is ScreenAction {
  return a.type === 'point' || a.type === 'circle' || a.type === 'underline' || a.type === 'arrow'
}
export const StepSchema = z.object({
  id: z.string().trim().min(1).max(40),
  say: z.string().trim().min(1).max(LIMITS.say),
  actions: z.array(ActionSchema).max(LIMITS.actionsPerStep + LIMITS.sceneOpsPerStep)
})
export type Step = z.infer<typeof StepSchema>

export interface LessonMeta {
  title: string
  mode: Mode
  /** Why the model chose this visual (one line, written before the mode). */
  think: string
}

export interface Lesson extends LessonMeta {
  steps: Step[]
}

/** Image the coordinates refer to (image 1 = the selection crop), for clamping. */
export interface ImageSize {
  width: number
  height: number
}

/** Degrees per second for a spin the model gave no speed for. */
const DEFAULT_SPIN = 180

/** Type names models sometimes use for a 3D scene action (the mode's name, or a synonym). */
const SCENE_SLIPS = new Set(['scene3d', 'scene_3d', '3d', 'model', 'model3d', 'design'])

/** Converts one model action to the strict form, or null if it isn't valid. */
export function toAction(raw: unknown, img: ImageSize): Action | null {
  if (!raw || typeof raw !== 'object') return null
  const stored = fromStored(raw, img)
  if (stored) return stored
  const r = raw as Record<string, unknown>
  if (r.type === 'board_write' || r.type === 'board_draw') return toBoardAction(r)
  if (r.type === 'diagram' || r.type === 'flowchart') return toAction({ ...r, type: 'mermaid' }, img) // common slips
  if (SCENE_SLIPS.has(String(r.type))) return toAction({ ...r, type: 'scene' }, img) // the mode name used as a type
  if (r.type === 'mermaid') {
    const parsed = ActionSchema.safeParse({ type: 'mermaid', code: typeof r.code === 'string' ? r.code.trim() : r.code })
    return parsed.success ? parsed.data : null
  }
  if (r.type === 'crop_label') {
    const parsed = ActionSchema.safeParse(dropEmpty({ type: 'crop_label', x: r.x, y: r.y, text: r.text ?? r.label }))
    return parsed.success ? clampAction(parsed.data, img) : null
  }
  if (r.type === 'plot') return toPlotAction(r)
  if (r.type === 'scene') return toSceneAction(r)
  if (r.type === 'scene_add') {
    const objects = allParts(r)
    const parsed = ActionSchema.safeParse({ type: 'scene_add', objects })
    return parsed.success ? parsed.data : null
  }
  if (r.type === 'scene_op') {
    const xyz = [r.tx, r.ty, r.tz]
    const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
    // Models write only the axis they mean ("ty": 360). For a rate, an amplitude, an angle or a
    // direction the axes left out are 0; a move is a position, so it needs all three.
    const partial = r.op !== 'move' && xyz.some(num)
    let to = xyz.every(num) ? xyz : partial ? xyz.map((v) => (num(v) ? v : 0)) : undefined
    // A spin without any numbers still turns (the part's own axle decides the direction).
    if (r.op === 'spin' && (!to || to.every((v) => v === 0)) && !xyz.some(num)) to = [0, DEFAULT_SPIN, 0]
    const period = num(r.period) ? Math.min(30, Math.max(0.2, Math.abs(r.period))) : undefined
    const phase = num(r.phase) ? r.phase % 360 : undefined
    const parsed = ActionSchema.safeParse(
      dropEmpty({ type: 'scene_op', op: r.op, target: r.target, to, period, phase, with: r.with })
    )
    return parsed.success ? parsed.data : null
  }
  if (r.type === 'sketch' || r.type === 'sketch_add') {
    const parsed = ActionSchema.safeParse({ type: r.type, items: parseSketch(r.parts ?? r.code ?? r.text) })
    return parsed.success ? parsed.data : null
  }
  if (r.type === 'sketch_op') {
    const parsed = ActionSchema.safeParse({ type: 'sketch_op', op: r.op, target: r.target })
    return parsed.success ? parsed.data : null
  }
  if (r.type === 'molecule') {
    const parsed = ActionSchema.safeParse({ type: 'molecule', name: r.name ?? r.text })
    return parsed.success ? parsed.data : null
  }
  const candidate =
    r.type === 'arrow'
      ? { type: 'arrow', from: pair(r.from, r.x, r.y), to: pair(r.to, r.x2, r.y2), label: r.label }
      : { type: r.type, x: r.x, y: r.y, w: r.w, h: r.h, label: r.label }
  const parsed = ActionSchema.safeParse(dropEmpty(candidate))
  return parsed.success ? clampAction(parsed.data, img) : null
}

/** Board actions: coordinates are clamped onto the board; LaTeX must render with KaTeX. */
function toBoardAction(r: Record<string, unknown>): Action | null {
  const bx = (v: unknown): unknown => (typeof v === 'number' ? Math.min(Math.max(v, 0), 100) : v)
  const by = (v: unknown): unknown => (typeof v === 'number' ? Math.min(Math.max(v, 0), BOARD_MAX_Y) : v)
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
  const [x1, y1] = pair(r.type === 'board_write' ? r.at : r.from, r.x, r.y)
  const [x2, y2] = pair(r.to, r.x2, r.y2)
  let candidate: Record<string, unknown>
  if (r.type === 'board_write') {
    const latex = str(r.latex)?.replace(/^\s*\$+|\$+\s*$/g, '') // tolerate $...$ wrappers
    candidate = {
      type: 'board_write',
      latex: latex || undefined,
      text: latex ? undefined : str(r.text),
      at: typeof x1 === 'number' && typeof y1 === 'number' ? [bx(x1), by(y1)] : undefined
    }
  } else {
    candidate = {
      type: 'board_draw',
      shape: r.shape,
      from: [bx(x1), by(y1)],
      to: [bx(x2), by(y2)],
      label: str(r.label)
    }
  }
  const parsed = ActionSchema.safeParse(dropEmpty(candidate))
  if (!parsed.success) return null
  const a = parsed.data
  if (a.type === 'board_write' && a.latex !== undefined && !isValidLatex(a.latex)) return null
  return a
}

/** Scene: a known template (params clamped to its ranges) and/or validated primitives. */
function toSceneAction(r: Record<string, unknown>): Action | null {
  const template = TEMPLATE_IDS.includes(r.template as TemplateId) ? (r.template as TemplateId) : undefined
  const given = Object.fromEntries(
    (Array.isArray(r.params) ? r.params : [])
      .filter((p): p is { name: string; value: number } => !!p && typeof p.name === 'string' && typeof p.value === 'number')
      .map((p) => [p.name, p.value])
  )
  const objects = allParts(r)
  const parsed = ActionSchema.safeParse({
    type: 'scene',
    spec: dropEmpty({
      template,
      params: template ? resolveParams(template, given) : undefined,
      objects: objects.length > 0 ? objects : undefined,
      reveal: r.reveal === 'base' ? 'base' : undefined
    })
  })
  return parsed.success ? parsed.data : null
}

/** Parts from the compact `parts` text and/or the `objects` array; duplicate ids dropped. */
function allParts(r: Record<string, unknown>): Prim[] {
  const parts = [
    ...(typeof r.parts === 'string' ? parseParts(r.parts) : []),
    ...(Array.isArray(r.objects) ? r.objects.map(toPrim).filter((p): p is Prim => p !== null) : [])
  ]
  const seen = new Set<string>()
  return parts.filter((p) => !seen.has(p.id) && seen.add(p.id)).slice(0, MAX_PRIMS)
}

function toPrim(raw: unknown): Prim | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const n = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)
  const triple = (a: unknown, b: unknown, c: unknown): [number, number, number] | undefined =>
    [a, b, c].some((v) => typeof v === 'number') ? [n(a) ?? 0, n(b) ?? 0, n(c) ?? 0] : undefined
  const size = [o.sx, o.sy, o.sz].filter((v): v is number => typeof v === 'number')
  const pts = (Array.isArray(o.pts) ? o.pts : [])
    .filter((q): q is { x: number; y: number; z?: number } => !!q && typeof q.x === 'number' && typeof q.y === 'number')
    .slice(0, 64)
    .map((q) => [q.x, q.y, typeof q.z === 'number' ? q.z : 0] as [number, number, number])
  const parsed = PrimSchema.safeParse(
    dropEmpty({
      id: o.id,
      kind: o.kind,
      pos: triple(o.x, o.y, o.z) ?? [0, 0, 0],
      to: triple(o.x2, o.y2, o.z2),
      size: size.length > 0 ? size : undefined,
      rot: triple(o.rx, o.ry, o.rz),
      color: typeof o.color === 'string' ? o.color.toLowerCase() : undefined,
      text: o.text,
      points: pts.length > 0 ? pts : undefined,
      depth: o.depth,
      material: o.material,
      parent: o.parent
    })
  )
  return parsed.success ? (parsed.data as Prim) : null
}

/** Plot: sliders validated, then each formula checked with mathjs (invalid ones dropped). */
function toPlotAction(r: Record<string, unknown>): Action | null {
  const sliders = (Array.isArray(r.sliders) ? r.sliders : [])
    .map((s) => (s && typeof s === 'object' ? (s as Record<string, unknown>) : {}))
    .map((s) => ({ name: s.name, min: s.min, max: s.max, value: s.value }))
    .map((s) =>
      typeof s.value === 'number' && typeof s.min === 'number' && typeof s.max === 'number'
        ? { ...s, value: Math.min(Math.max(s.value, s.min), s.max) }
        : s
    )
  const lo = typeof r.xmin === 'number' ? r.xmin : -10
  const hi = typeof r.xmax === 'number' ? r.xmax : 10
  const parsed = ActionSchema.safeParse(
    dropEmpty({
      type: 'plot',
      fns: Array.isArray(r.fns) ? r.fns.map((f) => dropEmpty({ ...(f as object) })).slice(0, 4) : r.fns,
      domain: [lo, hi],
      sliders: sliders.length > 0 ? sliders : undefined
    })
  )
  if (!parsed.success || parsed.data.type !== 'plot') return null
  const plot = parsed.data
  const names = (plot.sliders ?? []).map((s) => s.name)
  const fns = plot.fns.filter((f) => isSafeFormula(f.expr, names))
  return fns.length > 0 ? { ...plot, fns } : null
}

function dropEmpty(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))
}

/** Validates one model step. Invalid actions are dropped; a step without speech is null. */
export function toStep(raw: unknown, index: number, img: ImageSize): Step | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const valid = (Array.isArray(r.actions) ? r.actions : [])
    .map((a) => toAction(a, img))
    .filter((a): a is Action => a !== null)
  // Motion and view ops are tiny and a mechanism needs many at once (four pistons, their rods,
  // the crank, the camera), so they have their own, larger budget.
  let ops = 0
  let others = 0
  const actions = valid.filter((a) => (a.type === 'scene_op' ? ops++ < LIMITS.sceneOpsPerStep : others++ < LIMITS.actionsPerStep))
  const id = typeof r.id === 'string' && r.id.trim() ? r.id : `s${index + 1}`
  const say = typeof r.say === 'string' ? cleanSpeech(r.say) : ''
  const parsed = StepSchema.safeParse({ id, say: say.slice(0, LIMITS.say), actions })
  return parsed.success ? parsed.data : null
}

/** Names models sometimes use for a mode. */
const MODE_SLIPS: Record<string, Mode> = { '3d': 'scene3d', scene_3d: 'scene3d', scene: 'scene3d', flowchart: 'diagram', plot: 'graph' }

export function toMeta(raw: unknown): LessonMeta {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, LIMITS.title) : ''
  const asked = String(r.mode ?? '')
  const mode = MODES.includes(asked as Mode) ? (asked as Mode) : (MODE_SLIPS[asked] ?? 'annotate')
  const think = typeof r.think === 'string' ? r.think.trim().slice(0, 300) : ''
  return { title: title || 'Untitled lesson', mode, think }
}

/**
 * Steps that arrive already validated (a saved or bundled lesson). Without this they would be
 * read as raw model output and their arrows, scenes, drawings and plots would be lost.
 */
function fromStored(raw: unknown, img: ImageSize): Action | null {
  const parsed = ActionSchema.safeParse(raw)
  if (!parsed.success) return null
  const a = parsed.data
  if (a.type === 'board_write' && a.latex !== undefined && !isValidLatex(a.latex)) return null
  if (a.type === 'plot') {
    const names = (a.sliders ?? []).map((s) => s.name)
    const fns = a.fns.filter((f) => isSafeFormula(f.expr, names))
    return fns.length > 0 ? { ...a, fns } : null
  }
  return clampAction(a, img)
}

/** Ends arrive as [x, y] pairs or as flat x, y: take either. */
function pair(point: unknown, x: unknown, y: unknown): [unknown, unknown] {
  return Array.isArray(point) ? [point[0], point[1]] : [x, y]
}

/** Speech must be plain words: strip markdown and any leftover pointing tags. */
export function cleanSpeech(text: string): string {
  return text
    .replace(/\[\s*POINT\b[^\]]*\]?/gi, '')
    .replace(/[*_#`>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function clampAction(a: Action, img: ImageSize): Action {
  if (!isScreenAction(a) && a.type !== 'crop_label') return a
  const cx = (v: number): number => Math.min(Math.max(v, 0), Math.max(0, img.width - 1))
  const cy = (v: number): number => Math.min(Math.max(v, 0), Math.max(0, img.height - 1))
  if (a.type === 'arrow') {
    return { ...a, from: [cx(a.from[0]), cy(a.from[1])], to: [cx(a.to[0]), cy(a.to[1])] }
  }
  if (a.type === 'crop_label') return { ...a, x: cx(a.x), y: cy(a.y) }
  return {
    ...a,
    x: cx(a.x),
    y: cy(a.y),
    ...(a.w !== undefined ? { w: Math.min(a.w, img.width) } : {}),
    ...(a.h !== undefined ? { h: Math.min(a.h, img.height) } : {})
  }
}


/** A whole lesson from raw JSON (a bundled example or a saved lesson): invalid parts dropped. */
export function parseLesson(raw: unknown, img: ImageSize): Lesson | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const steps = (Array.isArray(r.steps) ? r.steps : [])
    .slice(0, LIMITS.steps)
    .map((s, i) => toStep(s, i, img))
    .filter((s): s is Step => s !== null)
  return steps.length > 0 ? { ...toMeta(r), steps } : null
}
