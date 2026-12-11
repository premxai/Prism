/** Evaluates checked formulas with mathjs's own evaluator, never with eval or new Function. */
import { compile } from 'mathjs/number'
import { isSafeFormula } from '../../shared/formula'

/** A safe formula compiled for plotting: returns NaN for anything that isn't a finite number. */
export function compileFormula(expr: string, params: string[]): ((x: number, scope: Record<string, number>) => number) | null {
  if (!isSafeFormula(expr, params)) return null
  const code = compile(expr)
  return (x, scope) => {
    try {
      const v = code.evaluate({ ...scope, x })
      return typeof v === 'number' && Number.isFinite(v) ? v : NaN
    } catch {
      return NaN
    }
  }
}
