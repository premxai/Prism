/**
 * The lesson format. The model never writes code: it fills a lenient object, and every step is
 * then validated strictly here before anything is drawn. Unknown action types are dropped,
 * numbers are range-checked and clamped to the image, strings are length-limited, LaTeX must
 * render with KaTeX, and a step without speech is skipped.
 */
import katex from 'katex'
import { z } from 'zod'
import { MODES, type Mode } from './model'

export type { Mode }
export { MODES }

export const LIMITS = { steps: 12, actionsPerStep: 6, say: 400, label: 60, title: 120, latex: 300, text: 160 }

/** The whiteboard is 100 units wide; y grows downward in the same units, up to this. */
export const BOARD_MAX_Y = 400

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

const CropLabelAction = z
  .object({ type: z.literal('crop_label'), x: coord, y: coord, text: z.string().trim().min(1).max(LIMITS.label) })
  .strict()

export const ActionSchema = z.union([MarkAction, ArrowAction, BoardWriteAction, BoardDrawAction, CropLabelAction])
export type Action = z.infer<typeof ActionSchema>

export const StepSchema = z
  .object({ id: z.string(), say: z.string().min(1).max(LIMITS.say), actions: z.array(ActionSchema) })
  .strict()
export type Step = z.infer<typeof StepSchema>

export interface ImageSize {
  width: number
  height: number
}

export interface LessonMeta {
  title: string
  mode: Mode
  think: string
}

export interface Lesson extends LessonMeta {
  steps: Step[]
}

function dropEmpty(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))
}

function clampAction(a: Action, img: ImageSize): Action {
  const screen = a.type === 'point' || a.type === 'circle' || a.type === 'underline' || a.type === 'arrow'
  if (!screen && a.type !== 'crop_label') return a
  const cx = (v: number): number => Math.min(Math.max(v, 0), Math.max(0, img.width - 1))
  const cy = (v: number): number => Math.min(Math.max(v, 0), Math.max(0, img.height - 1))
  if (a.type === 'arrow') return { ...a, from: [cx(a.from[0]), cy(a.from[1])], to: [cx(a.to[0]), cy(a.to[1])] }
  if (a.type === 'crop_label') return { ...a, x: cx(a.x), y: cy(a.y) }
  return {
    ...a,
    x: cx(a.x),
    y: cy(a.y),
    ...(a.w !== undefined ? { w: Math.min(a.w, img.width) } : {}),
    ...(a.h !== undefined ? { h: Math.min(a.h, img.height) } : {})
  }
}

/** Validates one model action. Returns null for anything the app can't draw safely. */
export function toAction(raw: unknown, img: ImageSize): Action | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const type = String(r.type ?? '').trim()
  // Ends arrive as from/to pairs (what the model is asked for, and what a validated, saved step
  // holds) or as flat x, y, x2, y2. Accept both, or arrows and drawings vanish.
  const pair = (point: unknown, x: unknown, y: unknown): [unknown, unknown] =>
    Array.isArray(point) ? [point[0], point[1]] : [x, y]
  if (type === 'arrow') {
    const parsed = ActionSchema.safeParse(
      dropEmpty({ type: 'arrow', from: pair(r.from, r.x, r.y), to: pair(r.to, r.x2, r.y2), label: r.label })
    )
    return parsed.success ? clampAction(parsed.data, img) : null
  }
  if (type === 'crop_label') {
    const parsed = ActionSchema.safeParse({ type: 'crop_label', x: r.x, y: r.y, text: r.text ?? r.label })
    return parsed.success ? clampAction(parsed.data, img) : null
  }
  if (type === 'board_write') {
    const latex = typeof r.latex === 'string' ? r.latex.trim().replace(/^\s*\$+|\$+\s*$/g, '') : undefined
    const bx = (v: unknown): unknown => (typeof v === 'number' ? Math.min(Math.max(v, 0), 100) : v)
    const by = (v: unknown): unknown => (typeof v === 'number' ? Math.min(Math.max(v, 0), BOARD_MAX_Y) : v)
    const [x, y] = pair(r.at, r.x, r.y)
    const parsed = ActionSchema.safeParse(
      dropEmpty({
        type: 'board_write',
        latex: latex || undefined,
        text: latex ? undefined : r.text,
        at: typeof x === 'number' && typeof y === 'number' ? [bx(x), by(y)] : undefined
      })
    )
    if (!parsed.success || parsed.data.type !== 'board_write') return null
    if (parsed.data.latex !== undefined && !isValidLatex(parsed.data.latex)) return null
    return parsed.data
  }
  if (type === 'board_draw') {
    const bx = (v: unknown): unknown => (typeof v === 'number' ? Math.min(Math.max(v, 0), 100) : v)
    const by = (v: unknown): unknown => (typeof v === 'number' ? Math.min(Math.max(v, 0), BOARD_MAX_Y) : v)
    const [x1, y1] = pair(r.from, r.x, r.y)
    const [x2, y2] = pair(r.to, r.x2, r.y2)
    const parsed = ActionSchema.safeParse(
      dropEmpty({ type: 'board_draw', shape: r.shape, from: [bx(x1), by(y1)], to: [bx(x2), by(y2)], label: r.label })
    )
    return parsed.success ? parsed.data : null
  }
  const parsed = ActionSchema.safeParse(dropEmpty({ type, x: r.x, y: r.y, w: r.w, h: r.h, label: r.label }))
  return parsed.success ? clampAction(parsed.data, img) : null
}

export function cleanSpeech(text: string): string {
  return text
    .replace(/\[\s*POINT\b[^\]]*\]?/gi, '')
    .replace(/[*_#`>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Validates one model step. Invalid actions are dropped; a step without speech is null. */
export function toStep(raw: unknown, index: number, img: ImageSize): Step | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const valid = (Array.isArray(r.actions) ? r.actions : [])
    .map((a) => toAction(a, img))
    .filter((a): a is Action => a !== null)
  let count = 0
  const actions = valid.filter(() => count++ < LIMITS.actionsPerStep)
  const id = typeof r.id === 'string' && r.id.trim() ? r.id : `s${index + 1}`
  const say = typeof r.say === 'string' ? cleanSpeech(r.say) : ''
  const parsed = StepSchema.safeParse({ id, say: say.slice(0, LIMITS.say), actions })
  return parsed.success ? parsed.data : null
}

export function toMeta(raw: unknown): LessonMeta {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, LIMITS.title) : ''
  const mode = MODES.includes(r.mode as Mode) ? (r.mode as Mode) : 'annotate'
  const think = typeof r.think === 'string' ? r.think.trim().slice(0, 300) : ''
  return { title: title || 'Untitled lesson', mode, think }
}

/** A whole lesson from raw JSON (demo fixtures, a saved lesson): invalid parts dropped. */
export function parseLesson(raw: unknown, img: ImageSize): Lesson | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const steps = (Array.isArray(r.steps) ? r.steps : [])
    .slice(0, LIMITS.steps)
    .map((s, i) => toStep(s, i, img))
    .filter((s): s is Step => s !== null)
  return steps.length > 0 ? { ...toMeta(r), steps } : null
}
