export function fromEdge(x: number, sign: number): number {
  return sign === 1 ? x : window.innerWidth - x
}
export function opensDrawer(x: number, edge: number, anywhere: boolean): boolean {
  return anywhere || x <= edge
}
