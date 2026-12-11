/**
 * The drawn visuals for the step being played: diagram, sketch, graph, 3D scene, molecule.
 * Each player is loaded only when a lesson needs it, so the landing page stays small, and
 * each is guarded so one that fails to draw never takes the lesson down with it.
 */
import { lazy, Suspense } from 'react'
import type { Visual } from '../../shared/visual'
import { Guard } from './Guard'
import './visuals.css'

const Diagram = lazy(() => import('./Diagram').then((m) => ({ default: m.Diagram })))
const Sketch = lazy(() => import('./Sketch').then((m) => ({ default: m.Sketch })))
const Graph = lazy(() => import('./Graph').then((m) => ({ default: m.Graph })))
const Scene3D = lazy(() => import('./Scene3D').then((m) => ({ default: m.Scene3D })))
const Molecule = lazy(() => import('./Molecule').then((m) => ({ default: m.Molecule })))

export function Visuals({ visual, title }: { visual: Visual; title: string }): React.JSX.Element {
  const { diagram, sketch, plot, scene, molecule } = visual
  return (
    <div className="visuals">
      <Suspense fallback={<p className="visual-loading muted">Getting the drawing tools…</p>}>
        {diagram && (
          <Guard what="diagram">
            <Diagram code={diagram.code} plain={diagram.plain} />
          </Guard>
        )}
        {sketch && (
          <Guard key={`sketch-${sketch.step}`} what="drawing">
            <Sketch state={sketch} />
          </Guard>
        )}
        {plot && (
          <Guard key={`plot-${plot.step}`} what="graph">
            <Graph plot={plot} />
          </Guard>
        )}
        {scene && (
          <Guard key={`scene-${scene.step}`} what="3D model">
            <Scene3D state={scene} title={title} />
          </Guard>
        )}
        {molecule && (
          <Guard key={`molecule-${molecule.name}`} what="molecule">
            <Molecule name={molecule.name} />
          </Guard>
        )}
      </Suspense>
    </div>
  )
}
