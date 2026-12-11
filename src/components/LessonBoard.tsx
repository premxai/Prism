/**
 * The whiteboard: math lines written with KaTeX and hand-drawn shapes, appearing one step at a
 * time. The "writing" pacing is driven by the step index, so the board fills as the lesson plays.
 */
import katex from 'katex'
import rough from 'roughjs'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { boardBottom, FONT_UNITS, layoutBoard, type BoardItem } from '../shared/board'
import { KATEX_OPTIONS, type Step } from '../shared/lesson'

const BRUSH = '#1f2d4d'
const MARKER = '#d1453b'
const MAX_UNIT = 8

export function Board({ steps, step }: { steps: Step[]; step: number }): React.JSX.Element {
  const wrap = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState(560)

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setAvail(el.clientWidth || 560))
    ro.observe(el)
    setAvail(el.clientWidth || 560)
    return () => ro.disconnect()
  }, [])

  const items = layoutBoard(steps, step)
  const u = Math.min(avail / 100, MAX_UNIT)
  const width = 100 * u
  const height = Math.max(boardBottom(items) * u + 28, 220)

  return (
    <div className="board-wrap" ref={wrap}>
      <div className="board" style={{ width, height }}>
        <svg className="board-svg" width={width} height={height}>
          {items.map((it, i) => (it.kind === 'draw' ? <Shape key={`d${i}`} item={it} u={u} step={step} /> : null))}
        </svg>
        {items.map((it, i) => (it.kind === 'write' ? <MathLine key={`w${i}`} item={it} u={u} step={step} /> : null))}
      </div>
    </div>
  )
}

function MathLine({ item, u, step }: { item: Extract<BoardItem, { kind: 'write' }>; u: number; step: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const fresh = item.step === step
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.replaceChildren()
    if (item.latex !== undefined) {
      try {
        // KaTeX parses the string and refuses anything unsafe (trust: false). It never
        // receives raw HTML, and this is the same call that validated the line.
        katex.render(item.latex, el, { ...KATEX_OPTIONS, displayMode: false })
      } catch {
        el.textContent = item.latex
      }
    } else {
      el.textContent = item.text ?? ''
    }
  }, [item.latex, item.text, u])
  return (
    <span
      ref={ref}
      className={fresh ? 'board-line write' : 'board-line'}
      style={{ left: item.x * u, top: item.y * u, minHeight: item.h * u, fontSize: FONT_UNITS * u }}
    />
  )
}

function Shape({ item, u, step }: { item: Extract<BoardItem, { kind: 'draw' }>; u: number; step: number }) {
  const ref = useRef<SVGGElement>(null)
  const fresh = item.step === step
  useEffect(() => {
    const g = ref.current
    if (!g) return
    g.replaceChildren()
    const rc = rough.svg(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    const opts = { stroke: MARKER, strokeWidth: 2, roughness: 1.1, bowing: 1.2, seed: 7 }
    const [x1, y1, x2, y2] = [item.x1 * u, item.y1 * u, item.x2 * u, item.y2 * u]
    let node: SVGElement | null = null
    if (item.shape === 'line') node = rc.line(x1, y1, x2, y2, opts)
    else if (item.shape === 'arrow') node = rc.line(x1, y1, x2, y2, { ...opts, fill: MARKER })
    else if (item.shape === 'box') node = rc.rectangle(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), opts)
    else node = rc.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1), Math.abs(y2 - y1), opts)
    if (node) {
      node.querySelectorAll('path').forEach((p) => p.setAttribute('pathLength', '1'))
      g.appendChild(node)
      if (item.shape === 'arrow') {
        const size = 10
        const angle = Math.atan2(y2 - y1, x2 - x1)
        const head = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        head.setAttribute(
          'd',
          `M ${x2 - size * Math.cos(angle - 0.4)} ${y2 - size * Math.sin(angle - 0.4)} L ${x2} ${y2} L ${x2 - size * Math.cos(angle + 0.4)} ${y2 - size * Math.sin(angle + 0.4)}`
        )
        head.setAttribute('stroke', MARKER)
        head.setAttribute('stroke-width', '2')
        head.setAttribute('fill', 'none')
        g.appendChild(head)
      }
    }
  }, [item.shape, item.x1, item.y1, item.x2, item.y2, u])
  const closed = item.shape === 'box' || item.shape === 'circle'
  const labelX = ((item.x1 + item.x2) / 2) * u
  const labelY = !closed
    ? Math.min(item.y1, item.y2) * u - 10
    : item.labelBelow
      ? Math.max(item.y1, item.y2) * u + 18
      : ((item.y1 + item.y2) / 2) * u
  return (
    <>
      <g ref={ref} className={fresh ? 'board-shape write' : 'board-shape'} />
      {item.label && (
        <text className="board-label" x={labelX} y={labelY} textAnchor="middle" dominantBaseline="middle">
          {item.label}
        </text>
      )}
    </>
  )
}
