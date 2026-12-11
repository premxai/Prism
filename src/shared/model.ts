/**
 * What the model fills in (lenient on purpose, so one small mistake doesn't lose the whole
 * answer). Everything that reaches the screen is re-checked in ./lesson.ts.
 */
import { z } from 'zod'

export const MODES = ['annotate', 'whiteboard'] as const
export type Mode = (typeof MODES)[number]

const num = z.number()

export const ModelAction = z.object({
  type: z.string().describe('point | circle | underline | arrow | crop_label | board_write | board_draw'),
  x: num.optional().describe('image 1 pixels (board units for board_*)'),
  y: num.optional(),
  w: num.optional().describe('width of the thing, image 1 pixels'),
  h: num.optional(),
  x2: num.optional().describe('arrow end x'),
  y2: num.optional(),
  label: z.string().optional().describe('one to three words'),
  latex: z.string().optional().describe('board_write: KaTeX math, no $ signs'),
  text: z.string().optional().describe('board_write: short plain words'),
  shape: z.string().optional().describe('board_draw: line | arrow | box | circle')
})

export const ModelLesson = z.object({
  title: z.string().describe('a few words'),
  think: z.string().describe('one short line: what a great teacher would show for this, and why'),
  mode: z.string().describe('annotate | whiteboard'),
  steps: z.array(
    z.object({
      id: z.string().optional(),
      say: z.string().describe('one or two short spoken sentences'),
      actions: z.array(ModelAction)
    })
  )
})

export type ModelLessonT = z.infer<typeof ModelLesson>
