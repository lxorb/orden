type SpaceRole = 'owner' | 'write' | 'read'
const RANK: Readonly<Record<SpaceRole, number>> = { read: 1, write: 2, owner: 3 }
const allows = (held: SpaceRole, needed: SpaceRole): boolean => RANK[held] >= RANK[needed]
interface Seats {
  whole: SpaceRole | null
  page: SpaceRole | null
}
export function roleFor(act: 'words' | 'place', { whole, page }: Seats): SpaceRole | null {
  if (act === 'place' || !page) return whole
  return whole && allows(whole, page) ? whole : page
}
