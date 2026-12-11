/**
 * Ready-made 3D parts generated from a few validated numbers (never from model code):
 * gear (teeth), fan/propeller (blades, twist), wheel (spokes), spring (coils), bolt, chip
 * (pins). All are built around the origin with their axis along +y, like a cylinder.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Prim } from '../../shared/scene'

const clampN = (n: number | undefined, lo: number, hi: number, dflt: number): number =>
  Math.round(Math.min(Math.max(n ?? dflt, lo), hi))

/** Merges parts into one geometry (all made non-indexed so their attributes match). */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g
    ng.deleteAttribute('uv') // not every generator makes uvs; we don't use textures
    return ng
  })
  const merged = mergeGeometries(flat, false) ?? new THREE.BufferGeometry()
  merged.computeVertexNormals()
  return merged
}

/** size = [radius, thickness, holeRadius]; n = teeth. */
export function gearGeometry(p: Prim): THREE.BufferGeometry {
  const [r = 1, t = 0.3, hole = 0.2 * r] = p.size ?? []
  const teeth = clampN(p.n, 6, 120, 16)
  const depth = Math.min(0.25 * r, (2.4 * Math.PI * r) / teeth / 2) // tooth height
  const root = r - depth
  const shape = new THREE.Shape()
  const step = (2 * Math.PI) / teeth
  for (let i = 0; i < teeth; i++) {
    const a = i * step
    const pts: [number, number][] = [
      [root, a],
      [r, a + step * 0.2],
      [r, a + step * 0.45],
      [root, a + step * 0.65]
    ]
    pts.forEach(([rad, ang], k) => {
      const x = rad * Math.cos(ang)
      const y = rad * Math.sin(ang)
      if (i === 0 && k === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    })
  }
  shape.closePath()
  if (hole > 0 && hole < root * 0.9) {
    const h = new THREE.Path()
    h.absarc(0, 0, hole, 0, Math.PI * 2, true)
    shape.holes.push(h)
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 8 })
  g.translate(0, 0, -t / 2)
  g.rotateX(-Math.PI / 2) // axis along y
  return g
}

/** size = [radius, hubHeight]; n = blades; twist = blade pitch (degrees). */
export function fanGeometry(p: Prim): THREE.BufferGeometry {
  const [r = 1, hubH = 0.25 * r] = p.size ?? []
  const blades = clampN(p.n, 2, 24, 3)
  const twist = ((p.twist ?? 25) * Math.PI) / 180
  const hubR = 0.16 * r
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(hubR, hubR, hubH, 24)]
  for (let i = 0; i < blades; i++) {
    // A tapered blade from the hub to the tip, lying in the xz plane, pitched by `twist`.
    const len = r - hubR * 0.6
    const outline = new THREE.Shape()
    outline.moveTo(0, -0.11 * r)
    outline.quadraticCurveTo(len * 0.6, -0.17 * r, len, -0.06 * r)
    outline.quadraticCurveTo(len * 1.02, 0.02 * r, len * 0.95, 0.07 * r)
    outline.quadraticCurveTo(len * 0.5, 0.15 * r, 0, 0.11 * r)
    outline.closePath()
    const blade = new THREE.ExtrudeGeometry(outline, { depth: 0.025 * r, bevelEnabled: false, curveSegments: 6 })
    blade.translate(hubR * 0.6, 0, -0.0125 * r)
    blade.rotateX(Math.PI / 2 + twist) // flat-ish around y, pitched
    blade.rotateY((i * 2 * Math.PI) / blades)
    parts.push(blade)
  }
  return merge(parts)
}

/** size = [radius, width]; n = spokes. */
export function wheelGeometry(p: Prim): THREE.BufferGeometry {
  const [r = 1, w = 0.35 * r] = p.size ?? []
  const spokes = clampN(p.n, 0, 40, 6)
  const tube = Math.min(w / 2, 0.2 * r)
  const tire = new THREE.TorusGeometry(r - tube, tube, 16, 48)
  tire.rotateX(Math.PI / 2)
  const rimR = r - 2 * tube
  const rim = new THREE.CylinderGeometry(rimR, rimR, w * 0.55, 40, 1, true)
  const hub = new THREE.CylinderGeometry(0.15 * r, 0.15 * r, w * 0.7, 20)
  const parts: THREE.BufferGeometry[] = [tire, rim, hub]
  for (let i = 0; i < spokes; i++) {
    const s = new THREE.BoxGeometry(rimR - 0.12 * r, w * 0.15, 0.05 * r)
    s.translate((rimR + 0.12 * r) / 2, 0, 0)
    s.rotateY((i * 2 * Math.PI) / spokes)
    parts.push(s)
  }
  return merge(parts)
}

/** size = [radius, length, wire]; n = coils. */
export function springGeometry(p: Prim): THREE.BufferGeometry {
  const [r = 0.5, len = 2, wire = 0.06] = p.size ?? []
  const coils = clampN(p.n, 1, 60, 8)
  const pts: THREE.Vector3[] = []
  const per = 24
  for (let i = 0; i <= coils * per; i++) {
    const a = (i / per) * Math.PI * 2
    pts.push(new THREE.Vector3(r * Math.cos(a), -len / 2 + (len * i) / (coils * per), r * Math.sin(a)))
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), coils * per, wire, 8, false)
}

/** size = [radius, length]: hexagonal head on top, threaded-looking shaft below. */
export function boltGeometry(p: Prim): THREE.BufferGeometry {
  const [r = 0.2, len = 1.2] = p.size ?? []
  const head = new THREE.CylinderGeometry(r * 1.8, r * 1.8, r * 1.2, 6)
  head.translate(0, len / 2 + r * 0.6, 0)
  const parts: THREE.BufferGeometry[] = [head, new THREE.CylinderGeometry(r, r, len, 20)]
  for (let i = 0; i < Math.min(30, Math.floor(len / (r * 0.6))); i++) {
    const ring = new THREE.TorusGeometry(r, r * 0.12, 6, 20)
    ring.rotateX(Math.PI / 2)
    ring.translate(0, len / 2 - r * 0.4 - i * r * 0.6, 0)
    parts.push(ring)
  }
  return merge(parts)
}

/** size = [width, depth]; n = pins per side (on two sides, like a DIP/QFP package). */
export function chipGeometry(p: Prim): THREE.BufferGeometry {
  const [w = 1, d = 1] = p.size ?? []
  const pins = clampN(p.n, 0, 40, 8)
  const body = new THREE.BoxGeometry(w, 0.12 * Math.min(w, d) + 0.05, d)
  body.translate(0, 0.06, 0)
  const parts: THREE.BufferGeometry[] = [body]
  const pitch = (d * 0.85) / Math.max(1, pins)
  for (const side of [-1, 1]) {
    for (let i = 0; i < pins; i++) {
      const pin = new THREE.BoxGeometry(0.14 * w, 0.03, pitch * 0.45)
      pin.translate(side * (w / 2 + 0.05 * w), 0.015, -d * 0.425 + pitch * (i + 0.5))
      parts.push(pin)
    }
  }
  return merge(parts)
}

/**
 * A cambered airfoil (NACA 24xx shape), as a closed loop of (u, v): u = 0 at the leading edge
 * to 1 at the trailing edge, v = height. Upper surface from the trailing edge forward, then
 * the lower surface back.
 */
function airfoil(thickness: number, half = 16): [number, number][] {
  const m = 0.02
  const pk = 0.4
  const surface = (sign: 1 | -1): [number, number][] => {
    const out: [number, number][] = []
    for (let i = 0; i <= half; i++) {
      const u = (1 - Math.cos((Math.PI * i) / half)) / 2 // cosine spacing: more points at the nose
      const yt = 5 * thickness * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u ** 2 + 0.2843 * u ** 3 - 0.1036 * u ** 4)
      const yc = u < pk ? (m / pk ** 2) * (2 * pk * u - u * u) : (m / (1 - pk) ** 2) * (1 - 2 * pk + 2 * pk * u - u * u)
      out.push([u, yc + sign * yt])
    }
    return out
  }
  const upper = surface(1).reverse() // trailing edge -> leading edge
  const lower = surface(-1).slice(1, -1) // leading edge -> trailing edge (shared ends dropped)
  return [...upper, ...lower]
}

/**
 * size = [span, root chord, thickness ratio]; n = tip chord as % of the root; twist = sweep (°).
 * A full wing (both sides) centred on pos: span along x, leading edge toward -z, up = +y.
 */
export function wingGeometry(p: Prim): THREE.BufferGeometry {
  const [span = 4, chord = 1, thick = 0.12] = p.size ?? []
  const t = Math.min(Math.max(thick > 1 ? thick / 100 : thick, 0.04), 0.3) // 12 or 0.12 both mean 12%
  const taper = clampN(p.n, 10, 100, 50) / 100
  const sweep = Math.tan(((p.twist ?? 0) * Math.PI) / 180)
  const ring = airfoil(t)
  const n = ring.length
  const stations = [-span / 2, 0, span / 2]
  const pos: number[] = []
  for (const x of stations) {
    const k = Math.abs(x) / (span / 2)
    const c = chord * (1 - (1 - taper) * k)
    const zLead = -chord / 2 + Math.abs(x) * sweep
    for (const [u, v] of ring) pos.push(x, v * c, zLead + u * c)
  }
  const index: number[] = []
  for (let s = 0; s < stations.length - 1; s++) {
    for (let i = 0; i < n; i++) {
      const a = s * n + i
      const b = s * n + ((i + 1) % n)
      const a2 = a + n
      const b2 = b + n
      index.push(a, a2, b2, a, b2, b) // faces point outward
    }
  }
  const skin = new THREE.BufferGeometry()
  skin.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  skin.setIndex(index)
  // Tip caps (own vertices, so the skin's smooth normals don't bend around the tip edge).
  const cap = (s: number, flip: boolean): THREE.BufferGeometry => {
    const pts = pos.slice(s * n * 3, (s + 1) * n * 3)
    const centre = [0, 1, 2].map((d) => pts.filter((_, j) => j % 3 === d).reduce((a, v) => a + v, 0) / n)
    const tri: number[] = []
    for (let i = 0; i < n; i++) {
      const p1 = pts.slice(i * 3, i * 3 + 3)
      const p2 = pts.slice(((i + 1) % n) * 3, ((i + 1) % n) * 3 + 3)
      tri.push(...centre, ...(flip ? p2 : p1), ...(flip ? p1 : p2))
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3))
    return g
  }
  skin.computeVertexNormals()
  const caps = [cap(0, false), cap(stations.length - 1, true)].map((g) => {
    g.computeVertexNormals()
    return g
  })
  const merged = mergeGeometries([skin.toNonIndexed(), ...caps], false) ?? skin
  return merged // normals already set per part (skin smooth, caps flat)
}

/** size = [radius, height]: a piston with three ring grooves and a slightly domed crown. */
export function pistonGeometry(p: Prim): THREE.BufferGeometry {
  const [r = 0.5, h = 0.8] = p.size ?? []
  const pts: [number, number][] = [
    [0, -h / 2],
    [r * 0.97, -h / 2],
    [r, -h / 2 + 0.03 * h]
  ]
  for (let g = 0; g < 3; g++) {
    const y0 = h / 2 - 0.3 * h + g * 0.09 * h
    pts.push([r, y0], [r * 0.92, y0], [r * 0.92, y0 + 0.04 * h], [r, y0 + 0.04 * h])
  }
  pts.push([r, h / 2 - 0.03 * h], [r * 0.97, h / 2], [r * 0.6, h / 2 + 0.02 * h], [0, h / 2 + 0.03 * h])
  return new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    40
  )
}

/** size = [length, width, thickness]: a connecting rod along y, big end at the bottom. */
export function rodGeometry(p: Prim): THREE.BufferGeometry {
  const [len = 2, w = 0.4, t = 0.15] = p.size ?? []
  const eye = (cy: number, outer: number, inner: number): THREE.BufferGeometry => {
    const s = new THREE.Shape()
    s.absarc(0, cy, outer, 0, Math.PI * 2, false)
    const hole = new THREE.Path()
    hole.absarc(0, cy, inner, 0, Math.PI * 2, true)
    s.holes.push(hole)
    return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 24 })
  }
  const big = w * 0.75
  const small = w * 0.45
  const y0 = -len / 2 + big * 0.8
  const y1 = len / 2 - small * 0.8
  const shank = new THREE.Shape()
  shank.moveTo(-w * 0.25, y0)
  shank.lineTo(w * 0.25, y0)
  shank.lineTo(w * 0.17, y1)
  shank.lineTo(-w * 0.17, y1)
  shank.closePath()
  const parts = [
    eye(-len / 2, big, w * 0.45),
    eye(len / 2, small, w * 0.25),
    new THREE.ExtrudeGeometry(shank, { depth: t * 0.8, bevelEnabled: false })
  ]
  parts[2].translate(0, 0, t * 0.1)
  const g = merge(parts)
  g.translate(0, 0, -t / 2)
  return g
}

/** size = [radius, length]: an electric motor along y, with cooling fins and the shaft on top. */
export function motorGeometry(p: Prim): THREE.BufferGeometry {
  const [r = 0.5, len = 1.2] = p.size ?? []
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(r * 0.88, r * 0.88, len, 40)]
  for (const end of [-1, 1]) {
    const cap = new THREE.CylinderGeometry(r * 0.95, r * 0.95, len * 0.08, 40)
    cap.translate(0, end * (len / 2 - len * 0.04), 0)
    parts.push(cap)
  }
  for (let i = 0; i < 16; i++) {
    const fin = new THREE.BoxGeometry(r * 0.14, len * 0.78, r * 0.06)
    fin.translate(r * 0.92, 0, 0)
    fin.rotateY((i * 2 * Math.PI) / 16)
    parts.push(fin)
  }
  const shaft = new THREE.CylinderGeometry(r * 0.12, r * 0.12, len * 0.35, 16)
  shaft.translate(0, len / 2 + len * 0.175, 0)
  parts.push(shaft)
  return merge(parts)
}

export const PART_BUILDERS: Partial<Record<Prim['kind'], (p: Prim) => THREE.BufferGeometry>> = {
  gear: gearGeometry,
  fan: fanGeometry,
  wheel: wheelGeometry,
  spring: springGeometry,
  bolt: boltGeometry,
  chip: chipGeometry,
  wing: wingGeometry,
  piston: pistonGeometry,
  rod: rodGeometry,
  motor: motorGeometry
}

/** Parts whose surfaces are drawn from both sides (lathe profiles can be given in either order). */
export const DOUBLE_SIDED = new Set<Prim['kind']>(['lathe', 'piston', 'wing'])
