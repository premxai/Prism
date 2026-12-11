import { createViewer, type GLViewer } from '3dmol'
import { useEffect, useRef, useState } from 'react'
import { getMolecule, type MoleculeData } from '../../lib/molecule'
import { useAskPart } from './askPart'

/**
 * 3Dmol viewers can't be destroyed (they add listeners to window/body), so the app keeps one
 * viewer in one container for its whole lifetime and moves that container into place.
 */
let shared: { host: HTMLDivElement; viewer: GLViewer } | null = null

function sharedViewer(): { host: HTMLDivElement; viewer: GLViewer } {
  if (!shared) {
    const host = document.createElement('div')
    host.className = 'molecule-host'
    document.body.appendChild(host) // needs a size while 3Dmol initialises; moved right after
    shared = { host, viewer: createViewer(host, { backgroundColor: '#fbfbf7' }) }
  }
  return shared
}

/**
 * A real molecule (PubChem structure) in 3D with 3Dmol: ball-and-stick, element labels for
 * small molecules, drag to rotate. The SDF comes from PubChem, never from the model.
 */
export function Molecule({ name }: { name: string }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const canAsk = useAskPart()
  // The click handler is bound once per molecule, so it reads whatever can be asked now.
  const ask = useRef(canAsk)
  ask.current = canAsk
  const [data, setData] = useState<MoleculeData>()

  useEffect(() => {
    let alive = true
    setData(undefined)
    void getMolecule(name).then((d) => alive && setData(d))
    return () => {
      alive = false
    }
  }, [name])

  useEffect(() => {
    const el = ref.current
    if (!el || !data?.sdf) return
    const { host, viewer } = sharedViewer()
    el.appendChild(host)
    let atomCount = 0
    try {
      viewer.clear()
      viewer.addModel(data.sdf, 'sdf')
      viewer.setStyle({}, { stick: { radius: 0.14, colorscheme: 'Jmol' }, sphere: { scale: 0.28, colorscheme: 'Jmol' } })
      const atoms = viewer.selectedAtoms({})
      atomCount = atoms.length
      // Click an atom to ask about it (the question is plain text built from the element symbol).
      viewer.setClickable({}, true, (atom: { elem?: string }) => {
        const el = elementName(atom.elem ?? '')
        ask.current?.(`the ${el} atom in this ${name} molecule`)
      })
      if (atoms.length <= 40) {
        for (const a of atoms) {
          viewer.addLabel(a.elem ?? '', {
            position: { x: a.x ?? 0, y: a.y ?? 0, z: a.z ?? 0 },
            fontSize: 13,
            fontColor: 'black',
            backgroundColor: 'white',
            backgroundOpacity: 0.65,
            inFront: true,
            alignment: 'center'
          })
        }
      }
    } catch {
      el.textContent = 'Could not draw this molecule.'
      return
    }
    // zoomTo leaves a wide margin around small molecules, so zoom in further on those.
    const extraZoom = atomCount <= 6 ? 2.6 : atomCount <= 15 ? 1.9 : atomCount <= 40 ? 1.4 : 1
    const fit = (): void => {
      viewer.resize()
      viewer.zoomTo()
      // zoomTo fits the height, so a view taller than it is wide (a phone) must pull back.
      viewer.zoom(extraZoom * Math.min(1, (0.8 * el.clientWidth) / Math.max(1, el.clientHeight)))
      viewer.render()
    }
    const raf = requestAnimationFrame(fit)
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      viewer.clear()
      host.remove() // detached and kept for the next molecule
    }
  }, [data?.sdf, name])

  return (
    <div className="molecule">
      <div className="molecule-head">
        <span className="molecule-name">{name}</span>
        {data?.dims === '2d' && <span className="molecule-note">flat structure (no 3D shape on PubChem)</span>}
        <span className="molecule-src">structure: PubChem</span>
      </div>
      {!data && <p className="molecule-status">Fetching the real structure…</p>}
      {data?.error && <p className="molecule-status error">{data.error}</p>}
      <div className="molecule-view" ref={ref} />
      <p className="scene-hint">Drag to rotate · scroll to zoom{canAsk ? " · click an atom to ask about it" : ""}</p>
    </div>
  )
}

const ELEMENTS: Record<string, string> = {
  H: 'hydrogen', C: 'carbon', N: 'nitrogen', O: 'oxygen', S: 'sulfur', P: 'phosphorus', F: 'fluorine',
  Cl: 'chlorine', Br: 'bromine', I: 'iodine', Na: 'sodium', K: 'potassium', Ca: 'calcium', Mg: 'magnesium',
  Fe: 'iron', Zn: 'zinc', Cu: 'copper', Si: 'silicon', B: 'boron', Li: 'lithium'
}

function elementName(symbol: string): string {
  const clean = symbol.replace(/[^A-Za-z]/g, '').slice(0, 2)
  return ELEMENTS[clean] ?? (clean || 'this')
}
