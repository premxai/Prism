/**
 * On-screen marks: the tutor pointing at, ringing and labelling things on the user's own
 * screen. Coordinates are image pixels; the SVG sits exactly over the image.
 */
import type { Action } from '../shared/lesson'

export interface PlacedAction {
  action: Action
  /** Order in the lesson, so the current step can be animated and the rest stay put. */
  step: number
  /** Number shown on a crop_label pin (1-based, in order of appearance). */
  pin?: number
}

/** Flattens a lesson's steps into drawable marks, numbering the pins. */
export function placeMarks(steps: { actions: Action[] }[], upTo: number): PlacedAction[] {
  const out: PlacedAction[] = []
  let pins = 0
  steps.slice(0, upTo + 1).forEach((s, step) => {
    for (const action of s.actions) {
      if (action.type === 'board_write' || action.type === 'board_draw') continue
      const placed: PlacedAction = { action, step }
      if (action.type === 'crop_label') placed.pin = ++pins
      out.push(placed)
    }
  })
  return out
}

const ACCENT = '#ff5a1f'
const INK = '#0f172a'

export function Marks({
  marks,
  step,
  width,
  height
}: {
  marks: PlacedAction[]
  step: number
  width: number
  height: number
}): React.JSX.Element {
  const unit = Math.max(width, height) / 1000
  return (
    <svg className="marks" viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" aria-hidden="true">
      <defs>
        <marker id="vt-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill={ACCENT} />
        </marker>
      </defs>
      {marks.map((m, i) => {
        const fresh = m.step === step
        const cls = fresh ? 'mark fresh' : 'mark'
        const a = m.action
        if (a.type === 'point') {
          const r = 14 * unit
          return (
            <g key={i} className={cls} style={{ animationDelay: `${i * 40}ms` }}>
              {fresh && <circle cx={a.x} cy={a.y} r={r} className="halo" />}
              <circle cx={a.x} cy={a.y} r={r * 0.45} fill={ACCENT} stroke="#fff" strokeWidth={3 * unit} />
              {a.label && (
                <g>
                  <rect
                    x={a.x - a.label.length * 7.4 * unit - 10 * unit}
                    y={a.y - 46 * unit}
                    width={a.label.length * 14.8 * unit + 20 * unit}
                    height={30 * unit}
                    rx={8 * unit}
                    fill={INK}
                  />
                  <text
                    x={a.x}
                    y={a.y - 25 * unit}
                    fill="#fff"
                    fontSize={19 * unit}
                    fontWeight={600}
                    textAnchor="middle"
                    dominantBaseline="middle"
                  >
                    {a.label}
                  </text>
                </g>
              )}
            </g>
          )
        }
        if (a.type === 'circle') {
          const w = (a.w ?? 80) + 16 * unit
          const h = (a.h ?? 30) + 16 * unit
          return (
            <g key={i} className={cls}>
              <ellipse
                cx={a.x}
                cy={a.y}
                rx={w / 2}
                ry={h / 2}
                fill="none"
                stroke={ACCENT}
                strokeWidth={Math.max(2.5, 4 * unit)}
                strokeLinecap="round"
                className="ring"
              />
            </g>
          )
        }
        if (a.type === 'underline') {
          const w = a.w ?? 80
          const h = a.h ?? 26
          return (
            <g key={i} className={cls}>
              <rect x={a.x - w / 2} y={a.y - h / 2} width={w} height={h} rx={5 * unit} fill="#ffd400" fillOpacity={0.34} />
              <path
                d={`M ${a.x - w / 2} ${a.y + h / 2 + 3 * unit} Q ${a.x} ${a.y + h / 2 + 9 * unit} ${a.x + w / 2} ${a.y + h / 2 + 2 * unit}`}
                fill="none"
                stroke={ACCENT}
                strokeWidth={Math.max(2, 3.4 * unit)}
                strokeLinecap="round"
                className="ink"
              />
            </g>
          )
        }
        if (a.type === 'arrow') {
          return (
            <g key={i} className={cls}>
              <line
                x1={a.from[0]}
                y1={a.from[1]}
                x2={a.to[0]}
                y2={a.to[1]}
                stroke={ACCENT}
                strokeWidth={Math.max(2, 3.6 * unit)}
                strokeLinecap="round"
                markerEnd="url(#vt-arrow)"
                className="ink"
              />
              {a.label && (
                <text
                  x={(a.from[0] + a.to[0]) / 2}
                  y={(a.from[1] + a.to[1]) / 2 - 12 * unit}
                  fill={INK}
                  fontSize={18 * unit}
                  fontWeight={600}
                  textAnchor="middle"
                >
                  {a.label}
                </text>
              )}
            </g>
          )
        }
        if (a.type === 'crop_label') {
          const r = 15 * unit
          return (
            <g key={i} className={cls}>
              <circle cx={a.x} cy={a.y} r={r} fill={ACCENT} stroke="#fff" strokeWidth={3 * unit} />
              <text x={a.x} y={a.y} fill="#fff" fontSize={17 * unit} fontWeight={700} textAnchor="middle" dominantBaseline="central">
                {m.pin}
              </text>
              <g>
                <rect
                  x={a.x + r + 6 * unit}
                  y={a.y - 15 * unit}
                  width={a.text.length * 10.5 * unit + 20 * unit}
                  height={30 * unit}
                  rx={7 * unit}
                  fill={INK}
                />
                <text
                  x={a.x + r + 16 * unit}
                  y={a.y + 1 * unit}
                  fill="#fff"
                  fontSize={18 * unit}
                  fontWeight={600}
                  dominantBaseline="middle"
                >
                  {a.text}
                </text>
              </g>
            </g>
          )
        }
        return null
      })}
    </svg>
  )
}
