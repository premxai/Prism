/**
 * Sketch mode: a hand-drawn illustration on paper, drawn live in time with the voice.
 * Shapes and ready-made symbols are drawn with roughjs from validated numbers only; text is
 * set as SVG text nodes (never HTML). New items draw themselves in, the ones the current step
 * talks about glow, arrows with flow show movement, and clicking an item asks about it.
 */
import rough from 'roughjs'
import type { RoughSVG } from 'roughjs/bin/svg'
import type { Options } from 'roughjs/bin/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import DOODLES from '../../shared/doodles.json'
import {
  SKETCH_H,
  SKETCH_W,
  resolveSketch,
  sketchItemName,
  triangleGeometry,
  type DrawItem,
  type SketchState
} from '../../shared/sketch'
import { useAskPart } from './askPart'

const INK = '#2b2f3a'
const SHADE = '#e6e8ec' // the light grey of explainer drawings
// Ink Free ships with Windows 10 and 11: a marker-pen hand, like whiteboard videos.
const FONT = '"Ink Free", "Segoe Print", "Comic Sans MS", cursive'
const NS = 'http://www.w3.org/2000/svg'
const ITEM_MS = 1000 // a new item without words takes about this long to draw
const STEP_MS = 6000 // a step's whole drawing takes at most this long
const LETTER_MS = 55 // handwriting speed

type Pt = [number, number]

export function Sketch({ state }: { state: SketchState }): React.JSX.Element {
  const items = useMemo(() => resolveSketch(state), [state])
  const ask = useAskPart()
  const svg = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<string | null>(null)
  const hovered = hover ? items.find((i) => i.id === hover) : undefined
  const timing = useMemo(() => drawTimes(items), [items])
  const pen = useRef<SVGGElement>(null)
  useEffect(() => followPen(svg.current, pen.current), [items])
  return (
    <div className={ask ? "sketch askable" : "sketch"}>
      {/* A new scene (a later "sketch" action) mounts a fresh page that slides in. */}
      <svg
        key={state.step}
        ref={svg}
        className="sketch-svg scene-in"
        viewBox={`0 0 ${SKETCH_W * K} ${SKETCH_H * K}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <filter id="sketch-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor="#ff8a1f" floodOpacity="0.95" />
          </filter>
        </defs>
        {items
          .filter((i) => i.visible)
          .map((i) => (
            <ItemView
              key={i.id}
              item={i}
              svg={svg}
              delay={timing.get(i.id)?.delay ?? -1}
              dur={timing.get(i.id)?.dur ?? ITEM_MS}
              onHover={setHover}
            />
          ))}
        <g ref={pen} className="sketch-pen" style={{ display: 'none' }}>
          <PenHand />
        </g>
      </svg>
      {hovered && <div className="scene-tip">{sketchItemName(hovered)}{ask ? " · click to ask" : ""}</div>}
      {ask && <p className="sketch-hint">Click a part to ask about it</p>}
    </div>
  )
}

function ItemView({
  item,
  svg,
  delay,
  dur,
  onHover
}: {
  item: DrawItem
  svg: React.RefObject<SVGSVGElement | null>
  /** ms before it draws itself in; -1 = already there */
  delay: number
  /** ms the item takes to draw */
  dur: number
  onHover: (id: string | null) => void
}): React.JSX.Element {
  const ref = useRef<SVGGElement>(null)
  const shape = JSON.stringify([item.kind, item.pos, item.size, item.pts, item.to, item.text, item.color, item.fill, item.rot, item.dashed, item.sides, item.angles])
  useEffect(() => {
    const g = ref.current
    if (!g || !svg.current) return
    while (g.firstChild) g.removeChild(g.firstChild)
    draw(rough.svg(svg.current), g, item)
    const paths = [...g.querySelectorAll('path')]
    paths.forEach((p) => p.setAttribute('pathLength', '1'))
    if (delay >= 0) schedule(g, paths, delay, dur)
  }, [shape])
  const fresh = delay >= 0
  const ask = useAskPart()
  return (
    <g
      className={`sketch-item${fresh ? ' fresh' : ''}${item.flowing ? ' flowing' : ''}`}
      style={fresh ? ({ '--d': `${delay}ms` } as React.CSSProperties) : undefined}
      // Arrows and lines don't glow (flow dashes already show what moves); pictures and words do.
      filter={item.highlighted && !['arrow', 'line', 'curve'].includes(item.kind) ? 'url(#sketch-glow)' : undefined}
      onClick={() => ask?.(sketchItemName(item))}
      onPointerEnter={() => onHover(item.id)}
      onPointerLeave={() => onHover(null)}
    >
      <g ref={ref} />
      {item.flowing && flowPath(item) && <path className="sketch-flow" d={flowPath(item)!} />}
    </g>
  )
}

// --- the pen -------------------------------------------------------------------------------
// Like a whiteboard video: new items are drawn one at a time; an item's strokes one after another
// (each for a share of the item's time that matches its length), then its words are written
// letter by letter; a hand with a marker follows whatever is being drawn.

/** When each new item starts and how long it takes: words take longer, the step stays under STEP_MS. */
export function drawTimes(
  items: { id: string; fresh: boolean; visible: boolean; text?: string }[]
): Map<string, { delay: number; dur: number }> {
  const fresh = items.filter((i) => i.fresh && i.visible)
  const raw = fresh.map((i) => ITEM_MS * 0.7 + Math.min(1800, (i.text?.length ?? 0) * LETTER_MS))
  const k = Math.min(1, STEP_MS / Math.max(1, raw.reduce((a, b) => a + b, 0)))
  const out = new Map<string, { delay: number; dur: number }>()
  let at = 0
  fresh.forEach((i, n) => {
    out.set(i.id, { delay: at, dur: raw[n] * k * 0.95 })
    at += raw[n] * k
  })
  return out
}

/** A hand holding a marker; the marker's tip is at (0, 0). */
function PenHand(): React.JSX.Element {
  const skin = '#f6d5b8'
  return (
    <g transform="rotate(28)">
      <path d="M0 0 L-7 -20 L7 -20 Z" fill={INK} />
      <rect x={-10} y={-34} width={20} height={14} rx={2} fill="#3a3f4b" />
      <rect x={-12} y={-150} width={24} height={118} rx={5} fill="#f4f5f7" stroke={INK} strokeWidth={3} />
      <rect x={-12} y={-164} width={24} height={20} rx={5} fill="#e03131" stroke={INK} strokeWidth={3} />
      {/* sleeve, palm, then the fingers wrapped round the marker */}
      <path d="M38 -150 L96 -190 L118 -128 L66 -96 Z" fill="#5b7fc7" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <path
        d="M-14 -70 Q-30 -96 -4 -112 Q30 -140 60 -132 Q86 -120 78 -90 Q70 -60 40 -52 Q14 -44 -14 -70 Z"
        fill={skin}
        stroke={INK}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <path d="M-16 -66 Q-26 -50 -12 -44 Q2 -42 8 -56" fill={skin} stroke={INK} strokeWidth={3} strokeLinecap="round" />
      <path d="M14 -60 Q20 -78 6 -84" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
      <path d="M30 -62 Q38 -80 26 -88" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
    </g>
  )
}

/** Gives each stroke and word of a new item its own start and duration, and remembers them for the pen. */
function schedule(g: SVGGElement, paths: SVGPathElement[], delay: number, dur: number): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const now = performance.now()
  const texts = [...g.querySelectorAll('text')].filter((t) => (t.textContent ?? '').trim().length > 0)
  const letters = texts.reduce((n, t) => n + (t.textContent ?? '').length, 0)
  const strokes: { p: SVGPathElement; len: number }[] = []
  const fills: SVGPathElement[] = []
  for (const p of paths) {
    // roughjs's solid fills are shapes without a stroke: they fade in once the outline is done.
    if (p.getAttribute('stroke') === 'none') {
      fills.push(p)
      continue
    }
    let len = 0
    try {
      len = p.getTotalLength()
    } catch {
      len = 0
    }
    strokes.push({ p, len: Math.max(1, len) })
  }
  // Words get time for their letters (all of it for a text item), the strokes the rest.
  const wordMs = strokes.length === 0 ? dur : Math.min(dur * 0.55, letters * LETTER_MS)
  const lineMs = dur - wordMs
  for (const p of fills) p.style.animation = `sketch-fill 350ms ease-out ${delay + lineMs * 0.75}ms both`
  const total = strokes.reduce((s, x) => s + x.len, 0)
  let at = delay
  for (const { p, len } of strokes) {
    const ms = (lineMs * len) / total
    p.style.animationDelay = `${at}ms`
    p.style.animationDuration = `${ms}ms`
    p.style.animationTimingFunction = 'linear'
    p.dataset.t0 = String(now + at)
    p.dataset.t1 = String(now + at + ms)
    at += ms
  }
  for (const t of texts) {
    const ms = (wordMs * (t.textContent ?? '').length) / Math.max(1, letters)
    // Written left to right: the clip opens as the pen moves along the line.
    t.style.opacity = '1'
    t.style.animation = `sketch-write ${ms}ms linear ${at}ms both`
    t.dataset.t0 = String(now + at)
    t.dataset.t1 = String(now + at + ms)
    at += ms
  }
}

/** Moves the marker along whichever stroke is being drawn; hides it when the drawing is done. */
function followPen(svg: SVGSVGElement | null, pen: SVGGElement | null): (() => void) | undefined {
  if (!svg || !pen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
  const strokes = [...svg.querySelectorAll<SVGGraphicsElement>('path[data-t1], text[data-t1]')]
    .map((p) => ({ p, t0: Number(p.dataset.t0), t1: Number(p.dataset.t1) }))
    .filter((s) => s.t1 > performance.now())
    .sort((a, b) => a.t0 - b.t0)
  if (strokes.length === 0) {
    pen.style.display = 'none'
    return undefined
  }
  const end = Math.max(...strokes.map((s) => s.t1))
  const toSvg = (el: SVGGraphicsElement, at: number): DOMPoint | null => {
    const a = el.getScreenCTM()
    const b = svg.getScreenCTM()
    if (!a || !b) return null
    let pt: DOMPoint
    if (el instanceof SVGPathElement) {
      pt = el.getPointAtLength(el.getTotalLength() * at)
    } else {
      // Along the words' baseline, from left to right.
      const box = el.getBBox()
      pt = new DOMPoint(box.x + box.width * at, box.y + box.height * 0.8)
    }
    return pt.matrixTransform(b.inverse().multiply(a))
  }
  let raf = 0
  const tick = (): void => {
    const now = performance.now()
    if (now > end + 250) {
      pen.style.display = 'none'
      return
    }
    // The latest stroke that has started (strokes of items drawn at the same time overlap).
    let cur: (typeof strokes)[number] | undefined
    for (const s of strokes) if (s.t0 <= now) cur = s
    if (cur) {
      const pt = toSvg(cur.p, Math.min(1, (now - cur.t0) / Math.max(1, cur.t1 - cur.t0)))
      if (pt) {
        pen.style.display = ''
        pen.setAttribute('transform', `translate(${pt.x} ${pt.y})`)
      }
    }
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}

// --- drawing helpers ---------------------------------------------------------------------
// roughjs adds its wobble in absolute units (about one unit), so everything is drawn at
// K x the canvas size (1000 x 700), and symbols in local units of U (-U..U).

export const K = 10
const U = 50

function seedOf(id: string): number {
  let h = 7
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 2147483647
  return h || 1
}

/** Rough options; `scale` = screen units per drawing unit (symbols are drawn smaller and scaled up). */
function opts(item: DrawItem, scale = 1, extra: Options = {}): Options {
  return {
    stroke: item.color ?? INK,
    strokeWidth: 3.6 / scale,
    roughness: 0.9,
    bowing: 0.8,
    maxRandomnessOffset: 1.6 / scale,
    seed: seedOf(item.id),
    hachureGap: 9 / scale,
    fillWeight: 1.8 / scale,
    strokeLineDash: item.dashed ? [12 / scale, 9 / scale] : undefined,
    ...extra
  }
}

function text(g: SVGGElement, x: number, y: number, str: string, size = 30, anchor = 'middle', color = INK, weight = 400): void {
  const t = document.createElementNS(NS, 'text')
  t.setAttribute('x', String(x))
  t.setAttribute('y', String(y))
  t.setAttribute('font-size', String(size))
  t.setAttribute('font-family', FONT)
  t.setAttribute('font-weight', String(weight))
  t.setAttribute('text-anchor', anchor)
  t.setAttribute('dominant-baseline', 'middle')
  t.setAttribute('fill', color)
  t.textContent = str // plain text, never markup
  g.appendChild(t)
}

function head(rc: RoughSVG, g: SVGGElement, from: Pt, tip: Pt, o: Options, len = 24): void {
  const a = Math.atan2(tip[1] - from[1], tip[0] - from[0])
  for (const da of [Math.PI - 0.45, Math.PI + 0.45]) {
    g.appendChild(rc.line(tip[0], tip[1], tip[0] + len * Math.cos(a + da), tip[1] + len * Math.sin(a + da), o))
  }
}

/** A smooth curve through points (Catmull-Rom as cubic Béziers), as an SVG path. */
export function smoothPath(pts: Pt[]): string {
  if (pts.length < 3) return `M${pts.map((p) => p.join(',')).join(' L')}`
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] ?? p2
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1.join(',')} ${c2.join(',')} ${p2.join(',')}`
  }
  return d
}

const scalePts = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [x * K, y * K])

function flowPath(item: DrawItem): string | null {
  if (!item.pts || !['line', 'arrow', 'curve'].includes(item.kind)) return null
  const pts = scalePts(item.pts)
  return item.kind === 'line' ? `M${pts.map((p) => p.join(',')).join(' L')}` : smoothPath(pts)
}

/**
 * Scales an SVG path written in symbol units (-1..1) to U, leaving arc flags and rotation
 * alone. Only our own constant paths go through here.
 */
function pathU(d: string): string {
  const out: string[] = []
  let cmd = ''
  let i = 0
  for (const tok of d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? []) {
    if (/[A-Za-z]/.test(tok)) {
      cmd = tok.toUpperCase()
      i = 0
      out.push(tok)
      continue
    }
    const n = Number(tok)
    // A rx ry rotation large-arc sweep x y: don't scale rotation or the two flags.
    const keep = cmd === 'A' && [2, 3, 4].includes(i % 7)
    out.push(String(keep ? n : n * U))
    i++
  }
  return out.join(' ')
}

export function draw(rc: RoughSVG, g: SVGGElement, item: DrawItem): void {
  const o = opts(item)
  const fill = item.fill ? { fill: item.fill, fillStyle: 'hachure' } : {}
  const [x, y] = (item.pos ?? [50, 35]).map((v) => v * K)
  const w = item.size?.[0] !== undefined ? item.size[0] * K : undefined
  const h = item.size?.[1] !== undefined ? item.size[1] * K : w
  switch (item.kind) {
    case 'rect': {
      const W = w ?? 200
      const H = item.size?.[1] !== undefined ? item.size[1] * K : W * 0.6
      g.appendChild(rc.rectangle(x - W / 2, y - H / 2, W, H, { ...o, ...fill }))
      if (item.text) text(g, x, y, item.text, fitText(item.text, W, 28))
      return
    }
    case 'circle':
      g.appendChild(rc.circle(x, y, w ?? 100, { ...o, ...fill }))
      if (item.text) text(g, x, y, item.text, fitText(item.text, (w ?? 100) * 0.85, 28))
      return
    case 'ellipse':
      g.appendChild(rc.ellipse(x, y, w ?? 160, h ?? 100, { ...o, ...fill }))
      if (item.text) text(g, x, y, item.text, fitText(item.text, (w ?? 160) * 0.85, 28))
      return
    case 'poly':
      g.appendChild(rc.polygon(scalePts(item.pts!), { ...o, ...fill }))
      return
    case 'line': {
      const pts = scalePts(item.pts!)
      g.appendChild(rc.linearPath(pts, o))
      if (item.text) midText(g, pts, item.text)
      return
    }
    case 'curve':
    case 'arrow': {
      const pts = scalePts(item.pts!)
      g.appendChild(pts.length > 2 || item.kind === 'curve' ? rc.curve(pts, o) : rc.line(pts[0][0], pts[0][1], pts[1][0], pts[1][1], o))
      if (item.kind === 'arrow') head(rc, g, pts[pts.length - 2], pts[pts.length - 1], o)
      if (item.text) midText(g, pts, item.text)
      return
    }
    case 'text':
      // Big text is a scene heading: bold marker letters.
      text(g, x, y, item.text!, (item.size?.[0] ?? 3) * K, 'middle', item.color ?? INK, (item.size?.[0] ?? 3) >= 4 ? 700 : 400)
      return
    case 'label': {
      // Without to= it is just words (the model sometimes uses a label as a caption).
      if (!item.to) {
        text(g, x, y, item.text!, 26, 'middle', item.color ?? INK)
        return
      }
      const [tx, ty] = item.to!.map((v) => v * K)
      // Leader from the edge of the words toward the thing it names, with a dot at the end.
      const right = tx > x
      const est = item.text!.length * 12.5
      // A target under or over the words gets a leader from their middle; otherwise from their side.
      const start: Pt =
        Math.abs(tx - x) < est / 2 + 10
          ? [x, y + (ty > y ? 20 : -20)]
          : [x + (right ? est / 2 + 6 : -est / 2 - 6), y]
      g.appendChild(rc.line(start[0], start[1], tx, ty, opts(item, 1, { strokeWidth: 2.4, roughness: 0.5 })))
      g.appendChild(rc.circle(tx, ty, 9, opts(item, 1, { fill: item.color ?? INK, fillStyle: 'solid', roughness: 0.3 })))
      text(g, x, y, item.text!, 26, 'middle', item.color ?? INK)
      return
    }
    case 'triangle':
      return drawTriangle(rc, g, item, o)
    case 'icon':
      return drawIcon(g, item)
    case 'angle': {
      const [a, b, c] = scalePts(item.pts!)
      const a1 = Math.atan2(a[1] - b[1], a[0] - b[0])
      let a2 = Math.atan2(c[1] - b[1], c[0] - b[0])
      if (a2 < a1) a2 += Math.PI * 2
      const [start, stop] = a2 - a1 > Math.PI ? [a2, a1 + Math.PI * 2] : [a1, a2]
      g.appendChild(rc.arc(b[0], b[1], 80, 80, start, stop, false, o))
      if (item.text) {
        const mid = (start + stop) / 2
        text(g, b[0] + 65 * Math.cos(mid), b[1] + 65 * Math.sin(mid), item.text, 24)
      }
      return
    }
    default:
      return drawSymbol(rc, g, item)
  }
}

/** A font size at which text fits a width (the handwriting font is about 0.55 em per letter). */
function fitText(str: string, width: number, max: number): number {
  return Math.max(14, Math.min(max, (width * 0.92) / (Math.max(1, str.length) * 0.55)))
}

function midText(g: SVGGElement, pts: Pt[], str: string): void {
  const m = pts[Math.floor((pts.length - 1) / 2)]
  const n = pts[Math.min(pts.length - 1, Math.floor((pts.length - 1) / 2) + 1)]
  text(g, (m[0] + n[0]) / 2, (m[1] + n[1]) / 2 - 22, str, 24)
}

function drawTriangle(rc: RoughSVG, g: SVGGElement, item: DrawItem, o: Options): void {
  const sides = item.sides!
  const geo = triangleGeometry(sides, item.pos ?? [50, 38], item.size?.[0] ?? 40)
  const points = scalePts(geo.points)
  g.appendChild(rc.polygon(points, { ...o, ...(item.fill ? { fill: item.fill, fillStyle: 'hachure' } : {}) }))
  const cx = (points[0][0] + points[1][0] + points[2][0]) / 3
  const cy = (points[0][1] + points[1][1] + points[2][1]) / 3
  const names = (item.text ?? 'A,B,C').split(/[,\s]+/).filter(Boolean)
  const out = (p: Pt, d: number): Pt => {
    const len = Math.hypot(p[0] - cx, p[1] - cy) || 1
    return [p[0] + ((p[0] - cx) / len) * d, p[1] + ((p[1] - cy) / len) * d]
  }
  points.forEach((p, i) => {
    if (names[i]) text(g, ...out(p, 26), names[i], 30, 'middle', INK, 600)
  })
  // Side lengths at the middle of each side (a = BC, b = CA, c = AB), pushed outward.
  const sideOf: [number, number, number][] = [
    [1, 2, sides[0]],
    [2, 0, sides[1]],
    [0, 1, sides[2]]
  ]
  for (const [i, j, len] of sideOf) {
    const m: Pt = [(points[i][0] + points[j][0]) / 2, (points[i][1] + points[j][1]) / 2]
    text(g, ...out(m, 30), String(Number(len.toFixed(2))), 25, 'middle', '#3b5b9a')
  }
  if (item.angles) {
    points.forEach((p, i) => {
      const prev = points[(i + 2) % 3]
      const next = points[(i + 1) % 3]
      let a1 = Math.atan2(prev[1] - p[1], prev[0] - p[0])
      let a2 = Math.atan2(next[1] - p[1], next[0] - p[0])
      if (a2 < a1) [a1, a2] = [a2, a1]
      const [s, e] = a2 - a1 > Math.PI ? [a2, a1 + Math.PI * 2] : [a1, a2]
      g.appendChild(rc.arc(p[0], p[1], 70, 70, s, e, false, opts(item, 1, { stroke: '#c0504d', strokeWidth: 3 })))
      const mid = (s + e) / 2
      text(g, p[0] + 62 * Math.cos(mid), p[1] + 62 * Math.sin(mid), `${Math.round(geo.angles[i])}°`, 22, 'middle', '#c0504d')
    })
  }
}

/**
 * A hand-drawn doodle (Doodle Icons by Khushmeen Sidhu, CC0). Each doodle is filled shapes, so the
 * pen traces their outline first and the ink fills in after (like a whiteboard video).
 */
function drawIcon(g: SVGGElement, item: DrawItem): void {
  const doodle = (DOODLES as Record<string, { vb: number[]; d: string[] }>)[item.name ?? '']
  if (!doodle) return
  const [x, y] = (item.pos ?? [50, 35]).map((v) => v * K)
  const w = (item.size?.[0] ?? 12) * K
  const h = (item.size?.[1] ?? item.size?.[0] ?? 12) * K
  const [vw, vh] = doodle.vb
  const k = Math.min(w / vw, h / vh)
  const ink = item.color ?? INK
  const inner = document.createElementNS(NS, 'g')
  inner.setAttribute('transform', `translate(${x} ${y}) rotate(${item.rot ?? 0}) scale(${k}) translate(${-vw / 2} ${-vh / 2})`)
  g.appendChild(inner)
  for (const d of doodle.d) {
    const fill = document.createElementNS(NS, 'path')
    fill.setAttribute('d', d) // our own constant data, never model text
    fill.setAttribute('fill', ink)
    fill.setAttribute('stroke', 'none')
    inner.appendChild(fill)
    const outline = document.createElementNS(NS, 'path')
    outline.setAttribute('d', d)
    outline.setAttribute('fill', 'none')
    outline.setAttribute('stroke', ink)
    outline.setAttribute('stroke-width', String(1.4 / k))
    outline.setAttribute('stroke-linejoin', 'round')
    inner.appendChild(outline)
  }
  if (item.text) text(g, x, y + (vh * k) / 2 + 28, item.text, 28, 'middle', INK, 600)
}

// --- ready-made symbols --------------------------------------------------------------------
// Written in symbol units (-1..1, y down), multiplied by U, placed at pos, scaled to size, rotated.

function drawSymbol(rc: RoughSVG, g: SVGGElement, item: DrawItem): void {
  const [x, y] = (item.pos ?? [50, 35]).map((v) => v * K)
  const sx = ((item.size?.[0] ?? 12) * K) / 2
  const sy = ((item.size?.[1] ?? item.size?.[0] ?? 12) * K) / 2
  const inner = document.createElementNS(NS, 'g')
  // A lying person is a standing one turned head-left, at its true shape: size w is its length.
  const lying = item.kind === 'person_lying'
  inner.setAttribute(
    'transform',
    lying
      ? `translate(${x} ${y}) rotate(${(item.rot ?? 0) - 90}) scale(${sx / U})`
      : item.kind === 'person' // a standing person keeps its shape: size h is its height
        ? `translate(${x} ${y}) rotate(${item.rot ?? 0}) scale(${sy / U})`
        : `translate(${x} ${y}) rotate(${item.rot ?? 0}) scale(${sx / U} ${sy / U})`
  )
  g.appendChild(inner)
  const scale = Math.max(sx, sy) / U
  const o = (extra: Options = {}): Options => opts(item, scale, extra)
  const solid = (color: string, extra: Options = {}): Options => o({ fill: item.fill ?? color, fillStyle: 'solid', ...extra })
  const P = (p: Pt): Pt => [p[0] * U, p[1] * U]
  const add = (n: SVGElement): void => {
    inner.appendChild(n)
  }
  const line = (a: Pt, b: Pt, extra: Options = {}): void => add(rc.line(a[0] * U, a[1] * U, b[0] * U, b[1] * U, o(extra)))
  const circle = (cx: number, cy: number, d: number, op: Options): void => add(rc.circle(cx * U, cy * U, d * U, op))
  const ellipse = (cx: number, cy: number, ew: number, eh: number, op: Options): void => add(rc.ellipse(cx * U, cy * U, ew * U, eh * U, op))
  const rect = (rx: number, ry: number, rw: number, rh: number, op: Options): void => add(rc.rectangle(rx * U, ry * U, rw * U, rh * U, op))
  const poly = (pts: Pt[], op: Options): void => add(rc.polygon(pts.map(P), op))
  const path = (d: string, op: Options): void => add(rc.path(pathU(d), op))
  const label = (lx: number, ly: number, str: string, size = 0.6, color = INK): void => {
    const t = document.createElementNS(NS, 'text')
    t.setAttribute('x', String(lx * U))
    t.setAttribute('y', String(ly * U))
    t.setAttribute('font-size', String(size * U))
    t.setAttribute('font-family', FONT)
    t.setAttribute('font-weight', '700')
    t.setAttribute('text-anchor', 'middle')
    t.setAttribute('dominant-baseline', 'middle')
    t.setAttribute('fill', color)
    // Letters stay upright when the symbol is turned (a battery drawn along a vertical wire).
    if (item.rot) t.setAttribute('transform', `rotate(${-item.rot} ${lx * U} ${ly * U})`)
    t.textContent = str
    inner.appendChild(t)
  }
  switch (item.kind) {
    case 'sun':
      circle(0, 0, 1.05, solid('#ffd23f', { stroke: item.color ?? '#e0a800' }))
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        line([0.68 * Math.cos(a), 0.68 * Math.sin(a)], [0.98 * Math.cos(a), 0.98 * Math.sin(a)], { stroke: item.color ?? '#e0a800' })
      }
      break
    case 'cloud':
      path('M-0.85,0.35 A0.32,0.32 0 0 1 -0.55,-0.08 A0.42,0.42 0 0 1 0.15,-0.38 A0.38,0.38 0 0 1 0.75,-0.05 A0.3,0.3 0 0 1 0.85,0.35 Z', solid('#f7f9fc', { stroke: item.color ?? '#8a94a6' }))
      break
    case 'raindrop':
      path('M0,-0.95 C0.35,-0.35 0.55,0 0.55,0.3 A0.55,0.55 0 0 1 -0.55,0.3 C-0.55,0 -0.35,-0.35 0,-0.95 Z', solid('#6fb3e8', { stroke: item.color ?? '#2f6fd1' }))
      break
    case 'snowflake':
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3
        const [c, sn] = [Math.cos(a), Math.sin(a)]
        line([-c, -sn], [c, sn], { stroke: item.color ?? '#5b8bd1' })
        for (const k of [-0.6, 0.6]) {
          const p: Pt = [c * k, sn * k]
          for (const da of [0.6, -0.6]) {
            const b = a + (k > 0 ? Math.PI : 0) + da
            line(p, [p[0] + 0.3 * Math.cos(b), p[1] + 0.3 * Math.sin(b)], { stroke: item.color ?? '#5b8bd1' })
          }
        }
      }
      break
    case 'tree':
      rect(-0.13, 0.2, 0.26, 0.8, solid('#8b5a2b'))
      circle(-0.38, 0, 0.8, solid('#4caf50', { stroke: '#2e7d32' }))
      circle(0.38, 0, 0.8, solid('#4caf50', { stroke: '#2e7d32' }))
      circle(0, -0.35, 1.05, solid('#5cbf60', { stroke: '#2e7d32' }))
      break
    case 'plant':
      line([-0.8, 0.75], [0.8, 0.75], { stroke: '#8b5a2b' })
      for (const b of [[-0.35, 1], [0.3, 1], [0.05, 1]] as Pt[]) line([0, 0.75], b, { stroke: '#8b5a2b' })
      add(rc.curve([P([0, 0.75]), P([0.06, 0.2]), P([0, -0.7])], o({ stroke: '#2e8b57' })))
      path('M0.02,0.15 Q-0.55,-0.15 -0.7,0.2 Q-0.35,0.42 0.02,0.15 Z', solid('#66bb6a', { stroke: '#2e7d32' }))
      path('M0.03,-0.3 Q0.6,-0.6 0.72,-0.25 Q0.38,-0.02 0.03,-0.3 Z', solid('#66bb6a', { stroke: '#2e7d32' }))
      break
    case 'leaf':
      path('M-0.95,0 Q0,-0.75 0.95,0 Q0,0.75 -0.95,0 Z', solid('#66bb6a', { stroke: item.color ?? '#2e7d32' }))
      line([-0.95, 0], [0.9, 0], { stroke: '#2e7d32' })
      for (const t of [-0.45, 0, 0.45]) {
        line([t, 0], [t + 0.25, -0.3], { stroke: '#2e7d32' })
        line([t, 0], [t + 0.25, 0.3], { stroke: '#2e7d32' })
      }
      break
    case 'flower':
      line([0, 0.2], [0, 1], { stroke: '#2e8b57' })
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5 - Math.PI / 2
        circle(0.36 * Math.cos(a), -0.2 + 0.36 * Math.sin(a), 0.5, solid('#f48fb1', { stroke: '#c2185b' }))
      }
      circle(0, -0.2, 0.36, solid('#ffd23f', { stroke: '#e0a800' }))
      break
    case 'mountain':
      poly([[-1, 0.85], [-0.2, -0.75], [0.45, 0.85]], solid('#9aa5b1', { stroke: '#5f6b78' }))
      poly([[0, 0.85], [0.5, -0.3], [1, 0.85]], solid('#b8c1cc', { stroke: '#5f6b78' }))
      poly([[-0.2, -0.75], [-0.4, -0.35], [0, -0.35]], solid('#ffffff', { stroke: '#5f6b78' }))
      break
    case 'water':
      path('M-1,-0.4 Q-0.75,-0.65 -0.5,-0.4 T0,-0.4 T0.5,-0.4 T1,-0.4 L1,1 L-1,1 Z', solid('#a8d4f5', { stroke: item.color ?? '#3b82c4' }))
      path('M-0.8,0.15 Q-0.6,-0.05 -0.4,0.15 T0,0.15', o({ stroke: '#3b82c4' }))
      path('M0.1,0.55 Q0.3,0.35 0.5,0.55 T0.9,0.55', o({ stroke: '#3b82c4' }))
      break
    case 'flame':
      path('M0,-1 C0.55,-0.35 0.6,0.15 0.45,0.55 A0.47,0.47 0 0 1 -0.45,0.55 C-0.6,0.15 -0.2,-0.2 0,-1 Z', solid('#ff8a1f', { stroke: '#d9480f' }))
      path('M0,-0.3 C0.25,0 0.28,0.3 0.2,0.55 A0.22,0.22 0 0 1 -0.2,0.55 C-0.28,0.3 -0.1,0.05 0,-0.3 Z', solid('#ffd23f', { stroke: '#e0a800' }))
      break
    case 'fish':
      poly([[0.5, 0], [1, -0.45], [1, 0.45]], solid('#ff9f43', { stroke: '#d9480f' }))
      ellipse(-0.1, 0, 1.4, 0.8, solid('#ffa94d', { stroke: '#d9480f' }))
      circle(-0.45, -0.1, 0.14, solid(INK))
      break
    case 'bird':
      path('M-0.9,0.1 Q-0.45,-0.45 0,0.1 Q0.45,-0.45 0.9,0.1', o())
      break
    case 'person':
    case 'person_lying': {
      // A cartoon person: limbs are a dark stroke with a coloured stroke on top (an outlined
      // limb), the shirt takes fill=, and a lying person has closed eyes.
      const skin = '#f6d5b8'
      const shirt = item.fill ?? '#8fa8e0'
      const limb = (a: Pt, b: Pt, color: string, w = 0.2): void => {
        const steady = { roughness: 0.4, disableMultiStroke: true }
        line(a, b, { stroke: INK, strokeWidth: (w * U + 5) / scale, ...steady })
        line(a, b, { stroke: color, strokeWidth: (w * U - 1) / scale, ...steady })
      }
      limb([-0.14, 0.22], [-0.18, 0.88], '#a0784e', 0.25)
      limb([0.14, 0.22], [0.18, 0.88], '#a0784e', 0.25)
      ellipse(-0.22, 0.92, 0.3, 0.14, o({ fill: '#4a4f5c', fillStyle: 'solid' }))
      ellipse(0.22, 0.92, 0.3, 0.14, o({ fill: '#4a4f5c', fillStyle: 'solid' }))
      limb([-0.3, -0.35], [-0.48, 0.12], shirt, 0.2)
      limb([0.3, -0.35], [0.48, 0.12], shirt, 0.2)
      circle(-0.5, 0.17, 0.15, o({ fill: skin, fillStyle: 'solid' }))
      circle(0.5, 0.17, 0.15, o({ fill: skin, fillStyle: 'solid' }))
      path('M-0.3,-0.46 L0.3,-0.46 Q0.38,-0.44 0.37,-0.32 L0.33,0.25 L-0.33,0.25 L-0.37,-0.32 Q-0.38,-0.44 -0.3,-0.46 Z', o({ fill: shirt, fillStyle: 'solid' }))
      circle(0, -0.72, 0.44, o({ fill: skin, fillStyle: 'solid' }))
      path('M-0.22,-0.76 Q-0.24,-0.98 0,-0.97 Q0.24,-0.98 0.22,-0.76 Q0.08,-0.88 -0.22,-0.76 Z', o({ fill: '#6b4a2b', fillStyle: 'solid', stroke: '#4a3220' }))
      if (item.kind === 'person_lying') {
        line([-0.12, -0.72], [-0.05, -0.72], { strokeWidth: 2.5 / scale })
        line([0.05, -0.72], [0.12, -0.72], { strokeWidth: 2.5 / scale })
      } else {
        circle(-0.08, -0.73, 0.05, o({ fill: INK, fillStyle: 'solid' }))
        circle(0.08, -0.73, 0.05, o({ fill: INK, fillStyle: 'solid' }))
        path('M-0.09,-0.6 Q0,-0.54 0.09,-0.6', o({ strokeWidth: 2.5 / scale }))
      }
      break
    }
    case 'house':
      rect(-0.7, -0.1, 1.4, 1, solid('#f2d7b6', { stroke: '#8b5a2b' }))
      poly([[-0.88, -0.1], [0, -0.88], [0.88, -0.1]], solid('#c0504d', { stroke: '#7a2e2b' }))
      rect(-0.15, 0.4, 0.3, 0.5, solid('#8b5a2b'))
      break
    case 'factory':
      rect(-0.9, -0.1, 1.8, 1, solid('#c9ccd3', { stroke: '#5f6b78' }))
      poly([[-0.9, -0.1], [-0.6, -0.45], [-0.3, -0.1], [0, -0.45], [0.3, -0.1]], solid('#a7adb8', { stroke: '#5f6b78' }))
      rect(0.45, -0.85, 0.25, 0.75, solid('#8a8f9c', { stroke: '#5f6b78' }))
      for (const [cx, cy, d] of [[0.62, -1, 0.3], [0.8, -1.2, 0.36], [1.0, -1.4, 0.42]]) circle(cx, cy, d, solid('#d6d9df', { stroke: '#9aa0ad' }))
      break
    case 'battery':
      line([-1, 0], [-0.15, 0])
      line([0.15, 0], [1, 0])
      line([-0.15, -0.55], [-0.15, 0.55])
      line([0.15, -0.3], [0.15, 0.3], { strokeWidth: 9 / scale })
      label(-0.42, -0.62, '+', 0.55)
      label(0.42, -0.62, '−', 0.55)
      break
    case 'resistor':
      add(rc.linearPath(([[-1, 0], [-0.6, 0], [-0.5, -0.3], [-0.3, 0.3], [-0.1, -0.3], [0.1, 0.3], [0.3, -0.3], [0.5, 0.3], [0.6, 0], [1, 0]] as Pt[]).map(P), o()))
      break
    case 'bulb':
      circle(0, -0.2, 1.1, solid('#fff6c2', { stroke: item.color ?? INK }))
      path('M-0.18,0.25 L-0.18,-0.15 Q-0.1,-0.4 0,-0.15 Q0.1,-0.4 0.18,-0.15 L0.18,0.25', o({ stroke: '#d9480f' }))
      rect(-0.25, 0.35, 0.5, 0.35, solid('#a7adb8'))
      line([-0.12, 0.7], [-0.12, 1])
      line([0.12, 0.7], [0.12, 1])
      break
    case 'switch':
      line([-1, 0], [-0.45, 0])
      line([0.45, 0], [1, 0])
      circle(-0.45, 0, 0.14, solid(INK))
      circle(0.45, 0, 0.14, solid(INK))
      line([-0.45, 0], [0.38, -0.45])
      break
    case 'capacitor':
      line([-1, 0], [-0.12, 0])
      line([0.12, 0], [1, 0])
      line([-0.12, -0.5], [-0.12, 0.5])
      line([0.12, -0.5], [0.12, 0.5])
      break
    case 'ground':
      line([0, -1], [0, 0])
      line([-0.6, 0], [0.6, 0])
      line([-0.4, 0.25], [0.4, 0.25])
      line([-0.2, 0.5], [0.2, 0.5])
      break
    case 'meter':
      line([-1, 0], [-0.55, 0])
      line([0.55, 0], [1, 0])
      circle(0, 0, 1.1, solid('#ffffff', { stroke: item.color ?? INK }))
      label(0, 0.03, (item.text ?? 'A').slice(0, 2), 0.6)
      return // its text is the letter inside
    case 'magnet':
      rect(-1, -0.35, 1, 0.7, solid('#e05a4f', { stroke: '#7a2e2b' }))
      rect(0, -0.35, 1, 0.7, solid('#4f7cc4', { stroke: '#24386b' }))
      label(-0.5, 0.02, 'N', 0.5, '#ffffff')
      label(0.5, 0.02, 'S', 0.5, '#ffffff')
      break
    case 'lens':
      path('M0,-1 Q0.45,0 0,1 Q-0.45,0 0,-1 Z', solid('#cfe8ff', { stroke: item.color ?? '#3b82c4' }))
      break
    case 'prism':
      poly([[0, -0.9], [0.85, 0.7], [-0.85, 0.7]], solid('#e8f4ff', { stroke: item.color ?? '#3b82c4' }))
      break
    case 'beaker':
      rect(-0.58, 0.1, 1.16, 0.78, solid('#8fd3f4', { stroke: 'transparent' }))
      path('M-0.7,-0.85 L-0.6,-0.8 L-0.6,0.75 Q-0.6,0.9 -0.45,0.9 L0.45,0.9 Q0.6,0.9 0.6,0.75 L0.6,-0.8', o())
      for (const t of [-0.4, 0, 0.4]) line([0.4, t], [0.6, t], { strokeWidth: 2 / scale })
      break
    case 'flask':
      poly([[-0.48, 0.35], [0.48, 0.35], [0.72, 0.86], [-0.72, 0.86]], solid('#8fd3f4', { stroke: 'transparent' }))
      path('M-0.18,-0.9 L-0.18,-0.35 L-0.75,0.8 Q-0.78,0.9 -0.65,0.9 L0.65,0.9 Q0.78,0.9 0.75,0.8 L0.18,-0.35 L0.18,-0.9', o())
      break
    case 'testtube':
      path('M-0.18,0.2 L-0.18,0.7 A0.18,0.18 0 0 0 0.18,0.7 L0.18,0.2 Z', solid('#8fd3f4', { stroke: 'transparent' }))
      path('M-0.2,-0.95 L-0.2,0.7 A0.2,0.2 0 0 0 0.2,0.7 L0.2,-0.95', o())
      break
    case 'thermometer':
      path('M-0.12,0.5 L-0.12,-0.85 A0.12,0.12 0 0 1 0.12,-0.85 L0.12,0.5', o())
      circle(0, 0.72, 0.5, solid('#e05a4f', { stroke: '#7a2e2b' }))
      line([0, 0.5], [0, -0.3], { stroke: '#e05a4f', strokeWidth: 12 / scale })
      break
    case 'cell':
      ellipse(0, 0, 2, 1.5, solid('#fde2e4', { stroke: item.color ?? '#c2185b' }))
      circle(0.15, -0.05, 0.62, solid('#c39bd3', { stroke: '#6a1b9a' }))
      circle(0.2, -0.05, 0.18, solid('#6a1b9a'))
      ellipse(-0.5, 0.3, 0.38, 0.18, solid('#f6a96b', { stroke: '#d9480f' }))
      ellipse(0.6, 0.38, 0.34, 0.16, solid('#f6a96b', { stroke: '#d9480f' }))
      ellipse(-0.45, -0.35, 0.3, 0.14, solid('#f6a96b', { stroke: '#d9480f' }))
      break
    case 'atom':
      for (const a of [0, 60, 120]) {
        const orbit = document.createElementNS(NS, 'g')
        orbit.setAttribute('transform', `rotate(${a})`)
        orbit.appendChild(rc.ellipse(0, 0, 1.9 * U, 0.7 * U, o({ stroke: item.color ?? '#3b82c4' })))
        orbit.appendChild(rc.circle(0.95 * U, 0, 0.16 * U, solid('#3b82c4')))
        inner.appendChild(orbit)
      }
      circle(0, 0, 0.36, solid('#e05a4f', { stroke: '#7a2e2b' }))
      break
    case 'eye':
      path('M-1,0 Q0,-0.7 1,0 Q0,0.7 -1,0 Z', solid('#ffffff', { stroke: item.color ?? INK }))
      circle(0, 0, 0.7, solid('#5b8bd1', { stroke: '#24386b' }))
      circle(0, 0, 0.3, solid(INK))
      break
    // --- people and places ---
    case 'car':
      path('M-1,0.35 L-1,0 Q-0.95,-0.15 -0.7,-0.15 L-0.45,-0.55 L0.35,-0.55 L0.65,-0.15 Q0.95,-0.12 1,0.1 L1,0.35 Z', solid('#e05a4f', { stroke: item.color ?? INK }))
      poly([[-0.38, -0.45], [-0.05, -0.45], [-0.05, -0.2], [-0.56, -0.2]], o({ fill: '#dbeeff', fillStyle: 'solid' }))
      poly([[0.05, -0.45], [0.3, -0.45], [0.5, -0.2], [0.05, -0.2]], o({ fill: '#dbeeff', fillStyle: 'solid' }))
      for (const cx of [-0.55, 0.55]) {
        circle(cx, 0.38, 0.42, o({ fill: '#3a3f4b', fillStyle: 'solid' }))
        circle(cx, 0.38, 0.15, o({ fill: '#d6d9df', fillStyle: 'solid' }))
      }
      break
    case 'ambulance':
      rect(-1, -0.6, 1.32, 1, solid('#ffffff', { stroke: item.color ?? INK }))
      path('M0.32,-0.3 L0.68,-0.3 L1,0.05 L1,0.4 L0.32,0.4 Z', solid('#ffffff', { stroke: item.color ?? INK }))
      poly([[0.4, -0.22], [0.64, -0.22], [0.88, 0.04], [0.4, 0.04]], o({ fill: '#dbeeff', fillStyle: 'solid' }))
      rect(-0.43, -0.42, 0.16, 0.5, o({ fill: '#e03131', fillStyle: 'solid', stroke: '#e03131' }))
      rect(-0.6, -0.25, 0.5, 0.16, o({ fill: '#e03131', fillStyle: 'solid', stroke: '#e03131' }))
      line([-1, 0.18], [1, 0.18], { stroke: '#e03131' })
      rect(-0.25, -0.76, 0.3, 0.16, o({ fill: '#4f7cc4', fillStyle: 'solid' }))
      for (const cx of [-0.55, 0.6]) {
        circle(cx, 0.45, 0.36, o({ fill: '#3a3f4b', fillStyle: 'solid' }))
        circle(cx, 0.45, 0.13, o({ fill: '#d6d9df', fillStyle: 'solid' }))
      }
      break
    // --- tech ---
    case 'laptop':
      rect(-0.75, -0.75, 1.5, 1.0, solid('#ffffff', { stroke: item.color ?? INK }))
      rect(-0.63, -0.64, 1.26, 0.78, o({ fill: '#dbeeff', fillStyle: 'solid', stroke: '#5f6b78' }))
      poly([[-0.78, 0.25], [0.78, 0.25], [1, 0.58], [-1, 0.58]], solid(SHADE, { stroke: item.color ?? INK }))
      break
    case 'phone':
      rect(-0.42, -0.92, 0.84, 1.84, solid('#ffffff', { stroke: item.color ?? INK }))
      rect(-0.32, -0.7, 0.64, 1.26, o({ fill: '#dbeeff', fillStyle: 'solid', stroke: '#5f6b78' }))
      circle(0, 0.75, 0.13, o())
      line([-0.1, -0.81], [0.1, -0.81])
      break
    case 'server':
      for (const top of [-0.92, -0.3, 0.32]) {
        rect(-0.6, top, 1.2, 0.54, solid(SHADE, { stroke: item.color ?? INK }))
        line([-0.45, top + 0.27], [0.1, top + 0.27])
        circle(0.38, top + 0.27, 0.12, o({ fill: '#4caf50', fillStyle: 'solid', stroke: '#2e7d32' }))
      }
      break
    case 'router':
      line([-0.6, 0.05], [-0.78, -0.8])
      line([0.6, 0.05], [0.78, -0.8])
      rect(-0.95, 0.05, 1.9, 0.5, solid(SHADE, { stroke: item.color ?? INK }))
      for (const cx of [-0.55, -0.3, -0.05]) circle(cx, 0.3, 0.1, o({ fill: '#4caf50', fillStyle: 'solid', stroke: '#2e7d32' }))
      break
    case 'tower':
      line([-0.5, 1], [0, -0.65])
      line([0.5, 1], [0, -0.65])
      line([-0.35, 0.5], [0.35, 0.5])
      line([-0.2, 0], [0.2, 0])
      line([-0.35, 0.5], [0.2, 0])
      circle(0, -0.68, 0.16, o({ fill: '#e05a4f', fillStyle: 'solid' }))
      for (const s of [-1, 1]) {
        path(`M${0.24 * s},-0.92 Q${0.38 * s},-0.68 ${0.24 * s},-0.44`, o({ stroke: '#3b82c4' }))
        path(`M${0.42 * s},-1.05 Q${0.64 * s},-0.68 ${0.42 * s},-0.31`, o({ stroke: '#3b82c4' }))
      }
      break
    case 'satellite':
      line([-0.4, 0], [0.4, 0])
      rect(-1, -0.2, 0.6, 0.4, o({ fill: '#9cc3ea', fillStyle: 'solid', stroke: '#24386b' }))
      rect(0.4, -0.2, 0.6, 0.4, o({ fill: '#9cc3ea', fillStyle: 'solid', stroke: '#24386b' }))
      rect(-0.22, -0.25, 0.44, 0.5, solid(SHADE, { stroke: item.color ?? INK }))
      path('M-0.2,0.38 Q0,0.62 0.2,0.38 Z', solid('#ffffff', { stroke: item.color ?? INK }))
      line([0, 0.25], [0, 0.38])
      break
    case 'globe':
      circle(0, 0, 1.9, solid('#dbeeff', { stroke: item.color ?? '#3b82c4' }))
      path('M-0.6,-0.55 Q-0.25,-0.8 0.05,-0.55 Q0.1,-0.2 -0.25,-0.1 Q-0.45,0.2 -0.7,0 Q-0.85,-0.3 -0.6,-0.55 Z', o({ fill: '#8bc34a', fillStyle: 'solid', stroke: '#558b2f' }))
      path('M0.25,0.1 Q0.6,0 0.75,0.3 Q0.6,0.7 0.3,0.6 Q0.1,0.35 0.25,0.1 Z', o({ fill: '#8bc34a', fillStyle: 'solid', stroke: '#558b2f' }))
      ellipse(0, 0, 0.9, 1.9, o({ stroke: '#3b82c4', strokeWidth: 2 / scale }))
      line([-0.95, 0], [0.95, 0], { stroke: '#3b82c4', strokeWidth: 2 / scale })
      break
    case 'wifi': {
      const c = item.color ?? '#3b82c4'
      for (const r of [0.45, 0.9, 1.35]) {
        const d = (0.707 * r).toFixed(3)
        const yy = (0.65 - 0.707 * r).toFixed(3)
        path(`M-${d},${yy} A${r},${r} 0 0 1 ${d},${yy}`, o({ stroke: c, strokeWidth: 7 / scale }))
      }
      circle(0, 0.65, 0.24, o({ fill: c, fillStyle: 'solid', stroke: c }))
      break
    }
    // --- everyday ---
    case 'envelope':
      rect(-0.9, -0.6, 1.8, 1.2, solid('#ffffff', { stroke: item.color ?? INK }))
      add(rc.linearPath(([[-0.9, -0.6], [0, 0.1], [0.9, -0.6]] as Pt[]).map(P), o()))
      break
    case 'lock':
      path('M-0.4,-0.1 L-0.4,-0.45 A0.4,0.4 0 0 1 0.4,-0.45 L0.4,-0.1', o({ strokeWidth: 8 / scale }))
      rect(-0.65, -0.1, 1.3, 1.0, solid('#ffd23f', { stroke: item.color ?? '#a67c00' }))
      circle(0, 0.28, 0.24, o({ fill: INK, fillStyle: 'solid' }))
      line([0, 0.3], [0, 0.62], { strokeWidth: 7 / scale })
      break
    case 'clock':
      circle(0, 0, 1.85, solid('#ffffff', { stroke: item.color ?? INK }))
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6
        const r0 = i % 3 === 0 ? 0.68 : 0.78
        line([r0 * Math.cos(a), r0 * Math.sin(a)], [0.86 * Math.cos(a), 0.86 * Math.sin(a)])
      }
      line([0, 0], [0, -0.6], { strokeWidth: 6 / scale })
      line([0, 0], [0.42, 0.18], { strokeWidth: 6 / scale })
      circle(0, 0, 0.12, o({ fill: INK, fillStyle: 'solid' }))
      break
    case 'book':
      path('M0,-0.5 Q-0.45,-0.75 -0.95,-0.55 L-0.95,0.6 Q-0.45,0.4 0,0.65 Z', solid('#ffffff', { stroke: item.color ?? INK }))
      path('M0,-0.5 Q0.45,-0.75 0.95,-0.55 L0.95,0.6 Q0.45,0.4 0,0.65 Z', solid('#ffffff', { stroke: item.color ?? INK }))
      for (const t of [-0.25, 0, 0.25]) {
        line([-0.8, t - 0.05], [-0.15, t + 0.02], { stroke: '#9aa0ad', strokeWidth: 2 / scale })
        line([0.15, t + 0.02], [0.8, t - 0.05], { stroke: '#9aa0ad', strokeWidth: 2 / scale })
      }
      break
    case 'page':
      path('M-0.65,-0.95 L0.35,-0.95 L0.7,-0.6 L0.7,0.95 L-0.65,0.95 Z', solid('#ffffff', { stroke: item.color ?? INK }))
      add(rc.linearPath(([[0.35, -0.95], [0.35, -0.6], [0.7, -0.6]] as Pt[]).map(P), o()))
      for (const [t, end] of [[-0.4, 0.45], [-0.1, 0.45], [0.2, 0.45], [0.5, 0.1]]) {
        line([-0.45, t], [end, t], { stroke: '#9aa0ad', strokeWidth: 2 / scale })
      }
      break
    case 'coin':
      circle(0, 0, 1.85, solid('#ffd23f', { stroke: item.color ?? '#a67c00' }))
      circle(0, 0, 1.4, o({ stroke: '#a67c00' }))
      label(0, 0.04, '$', 0.95, '#a67c00')
      break
    case 'gear': {
      const pts: Pt[] = []
      for (let k = 0; k < 32; k++) {
        const a = (k * Math.PI * 2) / 32
        const r = Math.floor((k + 1) / 2) % 2 === 0 ? 0.95 : 0.74
        pts.push([r * Math.cos(a), r * Math.sin(a)])
      }
      poly(pts, solid(SHADE, { stroke: item.color ?? INK }))
      circle(0, 0, 0.5, o({ fill: '#ffffff', fillStyle: 'solid' }))
      break
    }
    case 'heart':
      path('M0,0.85 C-0.9,0.2 -1,-0.35 -0.65,-0.65 C-0.35,-0.9 -0.05,-0.7 0,-0.4 C0.05,-0.7 0.35,-0.9 0.65,-0.65 C1,-0.35 0.9,0.2 0,0.85 Z', solid('#e03131', { stroke: item.color ?? '#a51111' }))
      break
    case 'brain':
      path('M-0.2,-0.75 Q-0.6,-0.88 -0.75,-0.5 Q-1.05,-0.3 -0.85,0.05 Q-0.95,0.45 -0.55,0.55 Q-0.3,0.8 0,0.55 Q0.3,0.8 0.55,0.55 Q0.95,0.45 0.85,0.05 Q1.05,-0.3 0.75,-0.5 Q0.6,-0.88 0.2,-0.75 Q0,-0.9 -0.2,-0.75 Z', solid('#f8c8d8', { stroke: item.color ?? '#ad1457' }))
      path('M0,-0.8 Q0.1,-0.2 0,0.55', o({ stroke: '#ad1457' }))
      path('M-0.62,-0.3 Q-0.35,-0.15 -0.5,0.12', o({ stroke: '#ad1457' }))
      path('M0.62,-0.3 Q0.35,-0.15 0.5,0.12', o({ stroke: '#ad1457' }))
      path('M-0.4,0.32 Q-0.22,0.18 -0.08,0.34', o({ stroke: '#ad1457' }))
      path('M0.4,0.32 Q0.22,0.18 0.08,0.34', o({ stroke: '#ad1457' }))
      break
    case 'lightning':
      poly([[0.2, -1], [-0.5, 0.1], [-0.02, 0.1], [-0.25, 1], [0.55, -0.2], [0.05, -0.2], [0.35, -1]], solid('#ffd23f', { stroke: item.color ?? '#e0a800' }))
      break
    case 'magnifier':
      line([0.22, 0.22], [0.92, 0.92], { strokeWidth: 10 / scale })
      circle(-0.2, -0.2, 1.15, solid('#e8f4ff', { stroke: item.color ?? INK }))
      break
    case 'speech':
      path('M-0.9,-0.75 L0.9,-0.75 Q1,-0.75 1,-0.65 L1,0.3 Q1,0.4 0.9,0.4 L-0.2,0.4 L-0.55,0.85 L-0.48,0.4 L-0.9,0.4 Q-1,0.4 -1,0.3 L-1,-0.65 Q-1,-0.75 -0.9,-0.75 Z', solid('#ffffff', { stroke: item.color ?? INK }))
      // Its words go inside the bubble (outside the scaled group, so they keep their shape).
      if (item.text) text(g, x, y - 0.18 * sy, item.text, fitText(item.text, 1.8 * sx, 34))
      return
  }
  // A symbol's text is its caption, under it.
  if (item.text) text(g, x, y + (lying ? 0.55 * sx : sy) + 28, item.text, 28, 'middle', INK, 600)
}
