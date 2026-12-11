/**
 * Organic "blob" parts: soft shapes that melt into each other like clay, so an organ,
 * an animal or a cell is one smooth connected surface while each blob stays its own named
 * part (it can be highlighted, clicked, hidden).
 *
 * Every blob is a signed distance function (an ellipsoid, or a tapering tube along points).
 * Blobs of one group are combined with a smooth minimum; hollow blobs (wall=) carve their
 * inside out, so a cutaway shows chambers. The surface is extracted with surface nets
 * (isosurface, MIT) and split by which blob each triangle is closest to.
 *
 * Pure numbers in, numbers out: the model only supplies validated sizes and positions.
 */
import { surfaceNets } from 'isosurface'
import type { Prim, Vec3 } from './scene'

type Sdf = (x: number, y: number, z: number) => number

const DEG = Math.PI / 180

/** The blob's radii: an ellipsoid's three, or a tube's start and end radius. */
export function blobRadii(p: Prim): number[] {
  const s = p.size ?? []
  if (p.points && p.points.length >= 2) return [s[0] ?? 0.2, s[1] ?? s[0] ?? 0.2]
  const r = s[0] ?? 0.5
  return [r, s[1] ?? r, s[2] ?? r]
}

/** Signed distance to one blob (negative inside). */
export function blobSdf(p: Prim): Sdf {
  const pts = p.points
  if (pts && pts.length >= 2) {
    const [r0, r1] = blobRadii(p)
    const lens = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1], q[2] - pts[i][2]))
    const total = lens.reduce((a, b) => a + b, 0) || 1
    const segs = lens.map((len, i) => {
      const before = lens.slice(0, i).reduce((a, b) => a + b, 0)
      return { a: pts[i], b: pts[i + 1], len2: len * len, ra: r0 + ((r1 - r0) * before) / total, rb: r0 + ((r1 - r0) * (before + len)) / total }
    })
    return (x, y, z) => {
      let best = Infinity
      for (const s of segs) {
        const [ax, ay, az] = s.a
        const dx = s.b[0] - ax, dy = s.b[1] - ay, dz = s.b[2] - az
        const t = s.len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / s.len2)) : 0
        const ex = x - ax - t * dx, ey = y - ay - t * dy, ez = z - az - t * dz
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez) - (s.ra + (s.rb - s.ra) * t)
        if (d < best) best = d
      }
      return best
    }
  }
  const [rx, ry, rz] = blobRadii(p)
  const [ox, oy, oz] = p.pos
  const [ax, ay, az] = (p.rot ?? [0, 0, 0]).map((d) => -d * DEG)
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az)
  const rotated = ax !== 0 || ay !== 0 || az !== 0
  const rmin = Math.min(rx, ry, rz)
  const irx = 1 / rx, iry = 1 / ry, irz = 1 / rz
  return (x, y, z) => {
    let px = x - ox, py = y - oy, pz = z - oz
    if (rotated) {
      // world -> the blob's frame: undo Rx, then Ry, then Rz (three.js XYZ order)
      let t = py * cx - pz * sx
      pz = py * sx + pz * cx
      py = t
      t = px * cy + pz * sy
      pz = -px * sy + pz * cy
      px = t
      t = px * cz - py * sz
      py = px * sz + py * cz
      px = t
    }
    // Inigo Quilez's ellipsoid distance bound: exact enough for blending and meshing.
    const ux = px * irx, uy = py * iry, uz = pz * irz
    const k0 = Math.sqrt(ux * ux + uy * uy + uz * uz)
    const vx = ux * irx, vy = uy * iry, vz = uz * irz
    const k1 = Math.sqrt(vx * vx + vy * vy + vz * vz)
    return k1 < 1e-9 ? -rmin : (k0 * (k0 - 1)) / k1
  }
}

/** Polynomial smooth minimum: a and b melt together over a distance k. */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b)
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

/** How softly a blob merges: its blend=, or 30% of its smallest radius. */
export function blendOf(p: Prim): number {
  return p.blend ?? 0.3 * Math.min(...blobRadii(p))
}

export interface BlobField {
  field: Sdf
  /** Index of the blob a point belongs to (nearest surface). */
  owner: (x: number, y: number, z: number) => number
}

/** The combined shape of a group of blobs: smooth union, minus the hollow blobs' insides. */
export function blobField(blobs: Prim[], minWall = 0): BlobField {
  const sdfs = blobs.map(blobSdf)
  const ks = blobs.map(blendOf)
  // A wall thinner than the mesh grid would come out full of holes, so keep it resolvable.
  const walls = blobs.map((b) => (b.wall === undefined ? -1 : Math.max(b.wall, minWall)))
  const anyHollow = walls.some((w) => w > 0)
  const n = sdfs.length
  const field: Sdf = (x, y, z) => {
    let d = Infinity
    let cavity = Infinity
    for (let i = 0; i < n; i++) {
      const di = sdfs[i](x, y, z)
      d = i === 0 ? di : smin(d, di, ks[i])
      if (walls[i] > 0 && di + walls[i] < cavity) cavity = di + walls[i]
    }
    return anyHollow ? Math.max(d, -cavity) : d
  }
  const owner = (x: number, y: number, z: number): number => {
    let best = 0
    let bd = Infinity
    for (let i = 0; i < sdfs.length; i++) {
      const di = sdfs[i](x, y, z)
      if (di < bd) {
        bd = di
        best = i
      }
    }
    return best
  }
  return { field, owner }
}

export interface BlobMesh {
  positions: Float32Array
  normals: Float32Array
  /** Linear RGB per vertex: each blob's colour, blended softly into its neighbours'. */
  colors: Float32Array
  /** Per vertex, the 3 blobs that colour it most (index into the blobs given) and their weights. */
  mixIdx: Uint16Array
  mixW: Float32Array
  index: Uint32Array
}

/** Vertex colours from the mix weights: lets the highlight change without re-meshing. */
export function mixColors(mesh: Pick<BlobMesh, 'mixIdx' | 'mixW'>, rgbs: [number, number, number][]): Float32Array {
  const n = mesh.mixW.length / 3
  const out = new Float32Array(n * 3)
  for (let v = 0; v < n; v++)
    for (let k = 0; k < 3; k++) {
      const w = mesh.mixW[v * 3 + k]
      if (w === 0) continue
      const c = rgbs[mesh.mixIdx[v * 3 + k]]
      out[v * 3] += w * c[0]
      out[v * 3 + 1] += w * c[1]
      out[v * 3 + 2] += w * c[2]
    }
  return out
}

/** The colour a highlighted blob takes: lighter, toward the app's orange. */
export function highlightRgb(c: [number, number, number]): [number, number, number] {
  const glow = linearRgb('#ffb070')
  return [0, 1, 2].map((k) => Math.min(1, (c[k] * 0.7 + glow[k] * 0.3) * 1.25)) as [number, number, number]
}

const NAMED: Record<string, string> = {
  red: '#d1453b', blue: '#2f6fd1', green: '#2e8b57', orange: '#ff8a1f', purple: '#7d4fb3', yellow: '#e8c33a',
  gray: '#8a8f9c', grey: '#8a8f9c', black: '#2b2b2b', white: '#f2f2f2', brown: '#8b5a2b', pink: '#e58fb0',
  teal: '#2a9d8f', navy: '#24386b'
}

/** '#rrggbb' or a colour name -> linear RGB (what three.js expects in vertex colours). */
export function linearRgb(color: string | undefined, fallback = '#c9504a'): [number, number, number] {
  const hex = /^#[0-9a-f]{6}$/i.test(color ?? '') ? color! : (NAMED[(color ?? '').toLowerCase()] ?? fallback)
  const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number]
}

/** Bounding box of a blob in world coordinates (rotation included). */
function blobBounds(p: Prim): { min: Vec3; max: Vec3 } {
  const pts = p.points
  if (pts && pts.length >= 2) {
    const r = Math.max(...blobRadii(p))
    return {
      min: [0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k])) - r) as Vec3,
      max: [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k])) + r) as Vec3
    }
  }
  // A rotated ellipsoid always fits in the sphere of its largest radius.
  const r = Math.max(...blobRadii(p))
  return { min: [p.pos[0] - r, p.pos[1] - r, p.pos[2] - r], max: [p.pos[0] + r, p.pos[1] + r, p.pos[2] + r] }
}

/**
 * Meshes a group of blobs into one connected surface, split into one mesh per blob id.
 * `budget` caps grid points x blobs (the work), keeping a step under a few hundred ms.
 */
export function meshBlobs(blobs: Prim[], budget = 9_000_000): Map<string, BlobMesh> {
  const out = new Map<string, BlobMesh>()
  if (blobs.length === 0) return out
  const pad = Math.max(...blobs.map(blendOf)) + 0.05
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const b of blobs) {
    const bb = blobBounds(b)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], bb.min[k] - pad)
      max[k] = Math.max(max[k], bb.max[k] + pad)
    }
  }
  const ext = [0, 1, 2].map((k) => max[k] - min[k])
  const volume = ext[0] * ext[1] * ext[2]
  const points = Math.min(250_000, budget / blobs.length)
  let cell = Math.cbrt(volume / points)
  cell = Math.max(cell, Math.max(...ext) / 110) // never finer than ~110 cells across
  cell = Math.min(cell, Math.max(...ext) / 36) // never coarser than ~36 cells across
  const dims = ext.map((e) => Math.max(4, Math.ceil(e / cell) + 1)) as Vec3
  // Thin tubes and walls need a few grid cells to come out solid (no lace-like holes).
  const solidBlobs = blobs.map((b) => (b.points ? { ...b, size: blobRadii(b).map((r) => Math.max(r, 1.5 * cell)) } : b))
  const { field, owner } = blobField(solidBlobs, 2.5 * cell)

  // Sample the field once into a grid (surface nets reads each corner up to 8 times).
  const [nx, ny, nz] = dims
  const grid = new Float32Array(nx * ny * nz)
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) grid[i + nx * (j + ny * k)] = field(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)
  const at = (x: number, y: number, z: number): number => grid[Math.round(x) + nx * (Math.round(y) + ny * Math.round(z))]
  const mesh = surfaceNets(dims, at, [
    [0, 0, 0],
    [nx, ny, nz]
  ])
  // surfaceNets maps grid index i to i * (bounds / dims) = i here, so this is exact.
  const world = mesh.positions.map((v) => [min[0] + v[0] * cell, min[1] + v[1] * cell, min[2] + v[2] * cell] as Vec3)

  // Smooth normals from the field's gradient; triangles turned to face along it.
  const e = cell * 0.5
  const normals = world.map(([x, y, z]) => {
    const g: Vec3 = [
      field(x + e, y, z) - field(x - e, y, z),
      field(x, y + e, z) - field(x, y - e, z),
      field(x, y, z + e) - field(x, y, z - e)
    ]
    const len = Math.hypot(...g) || 1
    return [g[0] / len, g[1] / len, g[2] / len] as Vec3
  })
  const faces = mesh.cells.map((f) => {
    const [a, b, c] = f.map((i) => world[i])
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const g = normals[f[0]]
    return n[0] * g[0] + n[1] * g[1] + n[2] * g[2] < 0 ? [f[0], f[2], f[1]] : f
  })

  // Colours: each vertex mixes the blobs' colours by how close it is to each, so a join
  // between two parts is a soft gradient instead of a jagged line.
  const sdfs = solidBlobs.map(blobSdf)
  const rgbs = blobs.map((b) => linearRgb(b.color))
  const softness = solidBlobs.map((b) => Math.max(0.35 * blendOf(b), cell))
  const dist = new Float64Array(sdfs.length)
  // The 3 strongest blobs per vertex, normalised (plenty: further ones weigh < 0.1%).
  const mix = world.map(([x, y, z]) => {
    let dmin = Infinity
    for (let i = 0; i < sdfs.length; i++) {
      dist[i] = sdfs[i](x, y, z)
      if (dist[i] < dmin) dmin = dist[i]
    }
    const top: { i: number; w: number }[] = []
    for (let i = 0; i < sdfs.length; i++) {
      const w = Math.exp(-(dist[i] - dmin) / softness[i])
      if (w < 1e-3) continue
      top.push({ i, w })
    }
    top.sort((a, b) => b.w - a.w)
    const best = top.slice(0, 3)
    const sum = best.reduce((a, t) => a + t.w, 0)
    return best.map((t) => ({ i: t.i, w: t.w / sum }))
  })
  const colors = mix.map((m) => [0, 1, 2].map((k) => m.reduce((a, t) => a + t.w * rgbs[t.i][k], 0)))

  // One mesh per blob: each triangle goes to the blob nearest its centre.
  const byOwner = new Map<number, number[][]>()
  for (const f of faces) {
    const [a, b, c] = f.map((i) => world[i])
    const o = owner((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3)
    const list = byOwner.get(o)
    if (list) list.push(f)
    else byOwner.set(o, [f])
  }
  for (const [o, tris] of byOwner) {
    const remap = new Map<number, number>()
    const pos: number[] = []
    const nor: number[] = []
    const col: number[] = []
    const mixIdx: number[] = []
    const mixW: number[] = []
    const index: number[] = []
    for (const f of tris)
      for (const i of f) {
        let j = remap.get(i)
        if (j === undefined) {
          j = remap.size
          remap.set(i, j)
          pos.push(...world[i])
          nor.push(...normals[i])
          col.push(...colors[i])
          for (let k = 0; k < 3; k++) {
            mixIdx.push(mix[i][k]?.i ?? 0)
            mixW.push(mix[i][k]?.w ?? 0)
          }
        }
        index.push(j)
      }
    out.set(blobs[o].id, {
      positions: new Float32Array(pos),
      normals: new Float32Array(nor),
      colors: new Float32Array(col),
      mixIdx: new Uint16Array(mixIdx),
      mixW: new Float32Array(mixW),
      index: new Uint32Array(index)
    })
  }
  return out
}
