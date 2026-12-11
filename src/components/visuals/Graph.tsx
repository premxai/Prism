import { Coordinates, Mafs, Plot } from 'mafs'
import 'mafs/core.css'
import { useEffect, useMemo, useState } from 'react'
import { compileFormula } from './compileFormula'
import type { PlotSpec } from '../../shared/lesson'

const COLORS = ['#24508f', '#d1453b', '#2e8b57', '#8a4fbf']

type Fn = (x: number, scope: Record<string, number>) => number

/**
 * An interactive graph: formulas compiled with mathjs (never JS eval), plotted with Mafs,
 * with a slider per parameter that updates the curve live. A later step that repeats the
 * plot with new slider values moves the sliders there.
 */
export function Graph({ plot }: { plot: PlotSpec & { step: number } }): React.JSX.Element {
  const sliders = plot.sliders ?? []
  const names = sliders.map((s) => s.name)
  const fns = useMemo(
    () =>
      plot.fns
        .map((f, i) => ({ ...f, color: COLORS[i % COLORS.length], fn: compileFormula(f.expr, names) }))
        .filter((f): f is typeof f & { fn: Fn } => f.fn !== null),
    [JSON.stringify(plot.fns), names.join(',')]
  )
  const initial = (): Record<string, number> => Object.fromEntries(sliders.map((s) => [s.name, s.value]))
  const [values, setValues] = useState<Record<string, number>>(initial)
  useEffect(() => setValues(initial()), [JSON.stringify(sliders)])

  const [x0, x1] = plot.domain
  const base = useMemo(() => envelope(fns, sliders, x0, x1), [fns, JSON.stringify(sliders), x0, x1])
  // If dragging takes a curve outside the view anyway, grow the view (never shrink while dragging).
  const yRange = useMemo(() => widen(base, sampleRange(fns, [values], x0, x1)), [base, fns, values, x0, x1])

  return (
    <div className="graph">
      <div className="graph-canvas">
        <Mafs height={340} viewBox={{ x: [x0, x1], y: yRange }} preserveAspectRatio={false} pan={false} zoom={false}>
          <Coordinates.Cartesian
            xAxis={{ lines: niceStep(x1 - x0), labels: (v) => fmt(v) }}
            yAxis={{ lines: niceStep(yRange[1] - yRange[0]), labels: (v) => fmt(v) }}
          />
          {fns.map((f, i) => (
            <Plot.OfX key={i} y={(x) => f.fn(x, values)} color={f.color} weight={3} />
          ))}
        </Mafs>
      </div>
      <ul className="graph-legend">
        {fns.map((f, i) => (
          <li key={i}>
            <span className="swatch" style={{ background: f.color }} />
            {f.label ? `${f.label}: ` : ''}y = {f.expr}
          </li>
        ))}
      </ul>
      {sliders.length > 0 && (
        <div className="graph-sliders">
          {sliders.map((s) => (
            <label key={s.name}>
              <span className="slider-name">
                {s.name} = {round(values[s.name] ?? s.value)}
              </span>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={(s.max - s.min) / 200}
                value={values[s.name] ?? s.value}
                onChange={(e) => setValues((v) => ({ ...v, [s.name]: Number(e.target.value) }))}
                aria-label={`Parameter ${s.name}`}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function round(v: number): string {
  return Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)
}

type SliderDef = { name: string; min: number; max: number; value: number }

/**
 * A y-range that fits every curve over the sliders' whole space: every combination of each
 * slider's min, middle, start value and max (at most 4^4 = 256 combinations), so sliders that
 * interact (a*b*x) are covered too.
 */
function envelope(fns: { fn: Fn }[], sliders: SliderDef[], x0: number, x1: number): [number, number] {
  let scopes: Record<string, number>[] = [{}]
  for (const s of sliders) {
    const vals = [...new Set([s.min, (s.min + s.max) / 2, s.value, s.max])]
    scopes = scopes.flatMap((sc) => vals.map((v) => ({ ...sc, [s.name]: v })))
  }
  return pad(sampleRange(fns, scopes, x0, x1))
}

/** Raw [min, max] of the curves over x for the given scopes (NaN-safe, ignores huge values). */
function sampleRange(fns: { fn: Fn }[], scopes: Record<string, number>[], x0: number, x1: number): [number, number] {
  let lo = Infinity
  let hi = -Infinity
  for (const { fn } of fns) {
    for (const scope of scopes) {
      for (let i = 0; i <= 80; i++) {
        const y = fn(x0 + ((x1 - x0) * i) / 80, scope)
        if (Number.isFinite(y) && Math.abs(y) < 1e4) {
          lo = Math.min(lo, y)
          hi = Math.max(hi, y)
        }
      }
    }
  }
  return [lo, hi]
}

function pad([lo, hi]: [number, number]): [number, number] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [-10, 10]
  if (hi - lo < 1e-6) return [lo - 1, hi + 1]
  const p = (hi - lo) * 0.1
  return [Math.min(lo - p, 0), Math.max(hi + p, 0)] // keep the x axis in view
}

/** Grows `range` (with padding) if `live` goes outside it. */
function widen(range: [number, number], live: [number, number]): [number, number] {
  if (!Number.isFinite(live[0]) || !Number.isFinite(live[1])) return range
  if (live[0] >= range[0] && live[1] <= range[1]) return range
  const [lo, hi] = pad([Math.min(range[0], live[0]), Math.max(range[1], live[1])])
  return [lo, hi]
}

/** A round grid spacing (1, 2 or 5 times a power of ten) giving about 8 lines over `span`. */
export function niceStep(span: number): number {
  const raw = Math.abs(span) / 8 || 1
  const pow = 10 ** Math.floor(Math.log10(raw))
  const m = raw / pow
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * pow
}

function fmt(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(3)))
}
