/**
 * Real molecule structures from PubChem (PUG REST): name -> SDF, a 3D conformer if PubChem has
 * one, otherwise 2D. Only the validated molecule name is sent.
 */
import { isValidSdf, moleculeNameSchema } from '../shared/scene'

export interface MoleculeData {
  name: string
  sdf?: string
  dims?: '3d' | '2d'
  error?: string
}

const memory = new Map<string, Promise<MoleculeData>>()

export function getMolecule(name: string): Promise<MoleculeData> {
  const parsed = moleculeNameSchema.safeParse(name)
  if (!parsed.success) return Promise.resolve({ name, error: 'That molecule name looks invalid.' })
  const key = parsed.data.toLowerCase()
  let pending = memory.get(key)
  if (!pending) {
    pending = load(key)
    memory.set(key, pending)
    void pending.then((d) => {
      if (d.error) memory.delete(key) // allow a retry later
    })
  }
  return pending
}

async function load(name: string): Promise<MoleculeData> {
  try {
    for (const dims of ['3d', '2d'] as const) {
      const url =
        `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(name)}/SDF` +
        (dims === '3d' ? '?record_type=3d' : '')
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
      if (!res.ok) continue
      const sdf = await res.text()
      if (isValidSdf(sdf)) return { name, sdf, dims }
    }
    return { name, error: `I couldn't find ${name} on PubChem.` }
  } catch {
    return { name, error: "I couldn't reach PubChem to get the molecule. Are you online?" }
  }
}
