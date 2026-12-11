/**
 * Whiteboard layout. Pure functions, so it can be tested without a browser. The board is 100
 * units wide; y grows downward in the same units. A board_write without a position goes on the
 * next free line.
 */
import type { Step } from './lesson'

export const LINE_HEIGHT = 10
export const FONT_UNITS = 3.8

export function lineHeightFor(latex: string | undefined): number {
  if (!latex) return LINE_HEIGHT
  const rows = /\\begin\{/.test(latex) ? latex.split('\\\\').length : 1
  const hasFrac = /\\[dt]?frac/.test(latex)
  const nested =
    /\\[dt]?frac\s*\{[^}]*\\[dt]?frac/.test(latex) || /\\[dt]?frac\s*\{[^}]*\}\s*\{[^}]*\\[dt]?frac/.test(latex)
  const tall = /\\(sum|prod|int|oint|lim|sqrt|binom|overbrace|underbrace)/.test(latex)
  const single = LINE_HEIGHT + (hasFrac ? (nested ? 8 : 4) : tall ? 3 : 0)
  return rows > 1 ? Math.max(single, 3 + rows * 7) : single
}

const TOP = 6
const LEFT = 6

export type BoardItem =
  | { step: number; kind: 'write'; latex?: string; text?: string; x: number; y: number; h: number }
  | {
      step: number
      kind: 'draw'
      shape: 'line' | 'arrow' | 'box' | 'circle'
      x1: number
      y1: number
      x2: number
      y2: number
      label?: string
      /** The shape already holds writing, so its label goes underneath. */
      labelBelow?: boolean
    }

export function layoutBoard(steps: Step[], upTo: number): BoardItem[] {
  const items: BoardItem[] = []
  let nextY = TOP
  steps.slice(0, upTo + 1).forEach((s, step) => {
    for (const a of s.actions) {
      if (a.type === 'board_write') {
        const h = lineHeightFor(a.latex)
        const [x, y] = a.at ?? [LEFT, nextY]
        items.push({ step, kind: 'write', latex: a.latex, text: a.text, x, y, h })
        nextY = Math.max(nextY, y + h)
      } else if (a.type === 'board_draw') {
        let [x1, y1] = a.from
        let [x2, y2] = a.to
        // Lines are placed automatically, so a model-placed box/circle often misses them. If it
        // encloses no written line, wrap the most recent line instead (e.g. "box the answer").
        const lastWrite = [...items].reverse().find((it) => it.kind === 'write')
        // A labelled shape is a node of a diagram: it stays where it was drawn.
        if (
          !a.label &&
          (a.shape === 'box' || a.shape === 'circle') &&
          lastWrite &&
          !items.some((it) => it.kind === 'write' && encloses(it, x1, y1, x2, y2))
        ) {
          const w = lastWrite.kind === 'write' ? estimateWidth(lastWrite) : 20
          ;[x1, y1, x2, y2] = [
            lastWrite.x - 2,
            lastWrite.y - 2.5,
            lastWrite.x + w + 2,
            lastWrite.y + (lastWrite.kind === 'write' ? lastWrite.h : LINE_HEIGHT) - 1.5
          ]
        }
        const labelBelow = items.some((it) => it.kind === 'write' && encloses(it, x1, y1, x2, y2))
        items.push({ step, kind: 'draw', shape: a.shape, x1, y1, x2, y2, label: a.label, labelBelow })
        nextY = Math.max(nextY, Math.max(y1, y2) + 4)
      }
    }
  })
  return items
}

export function boardBottom(items: BoardItem[]): number {
  return items.reduce((m, it) => Math.max(m, it.kind === 'write' ? it.y + it.h : Math.max(it.y1, it.y2) + 4), TOP)
}

function estimateWidth(it: Extract<BoardItem, { kind: 'write' }>): number {
  if (it.latex === undefined) return Math.min(90, Math.max(8, (it.text ?? '').length * FONT_UNITS * 0.55))
  // KaTeX ignores source spaces, sets math larger than text and puts space around operators.
  const visible = it.latex.replace(/\\[a-zA-Z]+|[{}^_\s]/g, '')
  const operators = visible.match(/[=+<>-]/g)?.length ?? 0
  return Math.min(90, Math.max(8, (visible.length + operators) * FONT_UNITS * 0.65))
}

function encloses(it: Extract<BoardItem, { kind: 'write' }>, x1: number, y1: number, x2: number, y2: number): boolean {
  const [lx, ly, rx, ry] = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]
  const w = estimateWidth(it)
  return lx < it.x + w && rx > it.x && ly < it.y + it.h && ry > it.y
}
