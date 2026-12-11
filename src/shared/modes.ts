/** What each visual is called and shown as in the gallery and lesson headers. */
import type { Mode } from './lesson'

export const MODE_LABEL: Record<Mode, string> = {
  annotate: 'On-screen walkthrough',
  whiteboard: 'Whiteboard',
  sketch: 'Sketch',
  diagram: 'Diagram',
  graph: 'Graph',
  scene3d: '3D model',
  molecule: 'Molecule'
}

export const MODE_ICON: Record<Mode, string> = {
  annotate: '◎',
  whiteboard: '∑',
  sketch: '✎',
  diagram: '⇢',
  graph: '∿',
  scene3d: '◇',
  molecule: '⬡'
}
