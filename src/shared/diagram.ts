/**
 * Mermaid diagrams built step by step. The first step starts a diagram (its code begins
 * with an allowed diagram type); later steps add only their new lines. Directives that could
 * change Mermaid's security settings or add links/handlers are refused outright, on top of
 * Mermaid's own securityLevel: 'strict' sanitizing in the renderer.
 */
export const DIAGRAM_TYPES = [
  'flowchart', 'graph', 'sequenceDiagram', 'stateDiagram', 'stateDiagram-v2', 'classDiagram',
  'timeline', 'mindmap', 'pie', 'journey'
] as const

export const MAX_MERMAID = 1500 // characters per step
const MAX_DIAGRAM = 6000 // characters in the whole diagram

const FORBIDDEN = [/%%\s*\{/, /\bclick\b/i, /\bhref\b/i, /\bcallback\b/i, /javascript:/i, /<\s*script/i, /\burl\s*\(/i, /@import/i]

export function startsDiagram(code: string): boolean {
  const first = code.trim().split(/\s+/)[0] ?? ''
  return (DIAGRAM_TYPES as readonly string[]).includes(first)
}

/** True if a step's Mermaid code contains nothing we refuse. */
export function isSafeMermaid(code: string): boolean {
  if (typeof code !== 'string' || code.trim().length === 0 || code.length > MAX_MERMAID) return false
  return !FORBIDDEN.some((re) => re.test(code))
}

export interface DiagramState {
  /** Full Mermaid source up to the current step. */
  code: string
  /** Lines added by the current step (for highlighting). */
  added: string[]
  isFlowchart: boolean
}

/**
 * Assembles the diagram from per-step snippets (index = step). A snippet that starts a new
 * diagram replaces what came before; snippets before any start are ignored.
 */
export function assembleDiagram(snippets: (string | undefined)[], upTo: number): DiagramState | null {
  let lines: string[] = []
  let added: string[] = []
  for (let i = 0; i <= upTo && i < snippets.length; i++) {
    const s = snippets[i]
    if (!s) {
      if (i === upTo) added = []
      continue
    }
    const sLines = s.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim().length > 0)
    if (startsDiagram(s)) lines = sLines
    else if (lines.length > 0) lines = [...lines, ...sLines]
    else continue
    if (i === upTo) added = startsDiagram(s) ? sLines.slice(1) : sLines
  }
  if (lines.length === 0) return null
  const code = lines.join('\n')
  if (code.length > MAX_DIAGRAM) return null
  const head = lines[0].trim().split(/\s+/)[0]
  return { code, added, isFlowchart: head === 'flowchart' || head === 'graph' }
}

/** Node ids defined or used by flowchart lines, e.g. `A["Sun"] --> B` gives A and B. */
export function flowchartIds(lines: string[]): string[] {
  const ids = new Set<string>()
  for (const line of lines) {
    const t = line.trim()
    if (/^(classDef|class|style|linkStyle|subgraph|end|direction)\b/.test(t)) continue
    // Strip quoted/bracketed labels so their words aren't taken as ids.
    // (`id>text]` is Mermaid's flag shape; the lookbehind keeps `-->` arrows intact.)
    const bare = t.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|(?<=\w)>[^\]]*\]/g, '')
    for (const m of bare.matchAll(/(?:^|[\s&]|-->|---|-\.->|==>|--[^->]*-->|\|[^|]*\|)\s*([A-Za-z][\w]*)/g)) {
      const id = m[1]
      if (!/^(flowchart|graph|TD|TB|LR|RL|BT)$/.test(id)) ids.add(id)
    }
  }
  return [...ids]
}

/** Adds a highlight class to the nodes added in the current step (flowcharts only). */
export function withHighlight(state: DiagramState): string {
  if (!state.isFlowchart) return state.code
  const ids = flowchartIds(state.added)
  if (ids.length === 0) return state.code
  return `${state.code}\nclassDef tutorNow fill:#fff1e0,stroke:#ff8a1f,stroke-width:3px\nclass ${ids.join(',')} tutorNow`
}
