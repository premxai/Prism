/** Selection geometry. Pure: drags, bounds, clamping and image scaling, no DOM. */

export interface Vec {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const MIN_DRAG = 6 // smaller than this is a click, not a selection

export function boundsOf(points: Vec[]): Rect {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of points) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, width: 0, height: 0 }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

export function clampRect(r: Rect, to: Rect): Rect {
  const x = Math.max(r.x, to.x)
  const y = Math.max(r.y, to.y)
  const x1 = Math.min(r.x + r.width, to.x + to.width)
  const y1 = Math.min(r.y + r.height, to.y + to.height)
  return { x, y, width: Math.max(0, x1 - x), height: Math.max(0, y1 - y) }
}

/** Turns a drag between two points into a rect in image pixels, or null if it was just a click. */
export function dragToRect(a: Vec, b: Vec): Rect | null {
  const rect = boundsOf([a, b])
  if (rect.width < MIN_DRAG || rect.height < MIN_DRAG) return null
  return rect
}

/** Size to request so the longest side is at most `maxSide` (never upscales). */
export function fitSize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const s = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.round(width * s), height: Math.round(height * s) }
}
