/**
 * Keeps 3D labels from piling on top of each other on screen. Labels are placed in a fixed
 * order (so they don't swap places as the camera turns); each one that would overlap a label
 * already placed is pushed straight up or down, whichever is closer, by just enough to clear it.
 * Pure: screen boxes in, new centre y values out.
 */
export interface LabelBox {
  /** centre, in pixels */
  x: number
  y: number
  w: number
  h: number
}

export function spreadLabels(boxes: LabelBox[], pad = 3, maxShift = 80): number[] {
  const placed: LabelBox[] = []
  return boxes.map((b) => {
    let y = b.y
    for (let tries = 0; tries < 12; tries++) {
      const hit = placed.find((p) => Math.abs(p.x - b.x) < (p.w + b.w) / 2 + pad && Math.abs(p.y - y) < (p.h + b.h) / 2 + pad)
      if (!hit) break
      const clear = (hit.h + b.h) / 2 + pad
      y = y >= hit.y ? hit.y + clear : hit.y - clear
    }
    if (Math.abs(y - b.y) > maxShift) y = b.y + Math.sign(y - b.y) * maxShift
    placed.push({ ...b, y })
    return y
  })
}
