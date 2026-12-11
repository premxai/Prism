import mermaid from 'mermaid'
import { useEffect, useRef } from 'react'

let initialized = false
let seq = 0

function init(): void {
  if (initialized) return
  initialized = true
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict', // Mermaid escapes labels and strips scripts/handlers from its SVG
    theme: 'base',
    themeVariables: {
      primaryColor: '#eef3ff',
      primaryBorderColor: '#24508f',
      primaryTextColor: '#1a2238',
      lineColor: '#24508f',
      fontFamily: 'Segoe UI, system-ui, sans-serif',
      fontSize: '16px'
    },
    flowchart: { htmlLabels: false, curve: 'basis' },
    maxTextSize: 8000
  })
}

/**
 * A Mermaid diagram that grows step by step (the current step's nodes are highlighted).
 * Tries the highlighted source, then the plain one; if neither parses, the last good
 * diagram stays on screen. The SVG inserted is Mermaid's own sanitized output (strict mode),
 * never model text directly; the source is also screened by shared/diagram.ts.
 */
export function Diagram({ code, plain }: { code: string; plain: string }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    init()
    void (async () => {
      for (const source of [code, plain]) {
        try {
          if (!(await mermaid.parse(source, { suppressErrors: true }))) continue
          const { svg } = await mermaid.render(`tutor-mmd-${++seq}`, source)
          if (!cancelled && ref.current) ref.current.innerHTML = svg
          return
        } catch {
          // try the next source; otherwise keep the previous diagram
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [code, plain])

  return <div className="diagram" ref={ref} role="img" aria-label="Diagram" />
}
