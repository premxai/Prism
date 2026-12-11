/** Types for isosurface (MIT): the surface nets mesher used for blob parts. */
declare module 'isosurface' {
  export interface IsoMesh {
    positions: [number, number, number][]
    cells: number[][]
  }
  export function surfaceNets(
    dims: [number, number, number],
    potential: (x: number, y: number, z: number) => number,
    bounds?: [[number, number, number], [number, number, number]]
  ): IsoMesh
}
