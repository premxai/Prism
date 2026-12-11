/**
 * Safe formulas for graphs. Model formulas are parsed with mathjs and only allowed if every
 * node is a number, an allowed variable (x and slider names), a known constant, an
 * arithmetic operator, parentheses, or a call to an allowlisted math function. Only the parser
 * is loaded here (every lesson is checked with it); the graph does the evaluating.
 */
import { create, parseDependencies, type MathNode } from 'mathjs/number'

const { parse } = create({ parseDependencies })

const FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh',
  'sqrt', 'cbrt', 'abs', 'exp', 'log', 'log10', 'log2', 'floor', 'ceil', 'round', 'sign', 'min', 'max'
])
const CONSTANTS = new Set(['pi', 'e'])
const OPERATORS = new Set(['add', 'subtract', 'multiply', 'divide', 'pow', 'unaryMinus', 'unaryPlus', 'mod'])

/** True if `expr` only uses allowed math, the variable x and the given parameter names. */
export function isSafeFormula(expr: string, params: string[] = []): boolean {
  if (typeof expr !== 'string' || expr.length === 0 || expr.length > 160) return false
  const vars = new Set(['x', ...params])
  let root: MathNode
  try {
    root = parse(expr)
  } catch {
    return false
  }
  let ok = true
  const fnNames = new Set<MathNode>() // SymbolNodes that are function names, checked separately
  root.traverse((node: MathNode) => {
    if (!ok) return
    const n = node as MathNode & {
      fn?: MathNode & { name?: string }
      name?: string
      value?: unknown
      op?: string
    }
    switch (node.type) {
      case 'ConstantNode':
        if (typeof n.value !== 'number' || !Number.isFinite(n.value)) ok = false
        break
      case 'SymbolNode':
        if (!fnNames.has(node) && !vars.has(n.name ?? '') && !CONSTANTS.has(n.name ?? '')) ok = false
        break
      case 'OperatorNode':
        if (!OPERATORS.has((n as { fn?: unknown }).fn as unknown as string)) ok = false
        break
      case 'ParenthesisNode':
        break
      case 'FunctionNode':
        if (n.fn?.type !== 'SymbolNode' || !FUNCTIONS.has(n.fn.name ?? '')) ok = false
        else fnNames.add(n.fn)
        break
      default:
        ok = false // assignments, accessors, objects, ranges, strings, blocks, conditionals...
    }
  })
  return ok
}
