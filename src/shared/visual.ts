/**
 * What the panel shows besides the whiteboard, for steps 0..upTo: the Mermaid diagram so far
 * (with the current step's new nodes highlighted), the latest plot, and numbered pins on the
 * user's own figure. Pure, for tests.
 */
import { assembleDiagram, withHighlight } from './diagram'
import type { PlotSpec, Step } from './lesson'
import { sceneFor, type SceneState } from './scene'
import { sketchFor, type SketchState } from './sketch'

export interface CropPin {
  n: number
  /** Image-1 pixels. */
  x: number
  y: number
  text: string
  step: number
}

export interface Visual {
  /** Diagram source with the current step's nodes highlighted, and without (fallback). */
  diagram: { code: string; plain: string; step: number } | null
  plot: (PlotSpec & { step: number }) | null
  pins: CropPin[]
  scene: SceneState | null
  /** Latest molecule asked for, and the step that asked. */
  molecule: { name: string; step: number } | null
  /** The hand-drawn illustration so far (sketch mode). */
  sketch: SketchState | null
}

export function visualFor(
  steps: Step[],
  upTo: number,
  baseScene: SceneState | null = null,
  baseSketch: SketchState | null = null
): Visual {
  const shown = steps.slice(0, upTo + 1)
  const snippets = shown.map((s) => {
    const codes = s.actions.flatMap((a) => (a.type === 'mermaid' ? [a.code] : []))
    return codes.length > 0 ? codes.join('\n') : undefined
  })
  const d = assembleDiagram(snippets, upTo)
  const lastDiagramStep = snippets.reduce((m, c, i) => (c ? i : m), -1)

  let plot: Visual['plot'] = null
  let molecule: Visual['molecule'] = null
  const pins: CropPin[] = []
  shown.forEach((s, step) => {
    for (const a of s.actions) {
      if (a.type === 'plot') plot = { ...a, step }
      if (a.type === 'molecule') molecule = { name: a.name, step }
      if (a.type === 'crop_label') pins.push({ n: pins.length + 1, x: a.x, y: a.y, text: a.text, step })
    }
  })
  return {
    diagram: d ? { code: withHighlight(d), plain: d.code, step: lastDiagramStep } : null,
    plot,
    pins,
    scene: sceneFor(shown, upTo, baseScene),
    molecule,
    sketch: sketchFor(shown, upTo, baseSketch)
  }
}

export function hasVisual(v: Visual): boolean {
  // Pins are drawn on the user's screen, not in the panel.
  return v.diagram !== null || v.plot !== null || v.scene !== null || v.molecule !== null || v.sketch !== null
}
