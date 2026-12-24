type ForeignTool = 'Proton' | 'Dropbox' | 'OneDrive' | 'Syncthing' | 'Nextcloud' | 'ownCloud' | 'Seafile'
export interface ForeignCopy {
  tool: ForeignTool
  original: string
}
const MARKS: readonly (readonly [ForeignTool, RegExp])[] = [
  [
    'Proton',
    / \(# (?:Name clash|Edit conflict|Delete conflict|Temporary renamed|Deleted)(?: \d{4}-\d{2}-\d{2})? [0-9a-z]{6,8} #\)/i,
  ],
  ['Nextcloud', / \(conflicted copy \d{4}-\d{2}-\d{2} \d{6}\)/i],
  ['Dropbox', / \([^()]*conflicted copy \d{4}-\d{2}-\d{2}(?: \(\d+\))?\)/i],
  ['Syncthing', /\.sync-conflict-\d{8}-\d{6}-[A-Z0-9]{7}/],
  ['ownCloud', /_conflict-\d{8}-\d{6}/],
  ['Seafile', / \(SFConflict [^()]+ \d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\)/],
  ['OneDrive', /-(?:DESKTOP-[A-Z0-9]{7}|LAPTOP-[A-Z0-9]{7,8})(?=\.[^.]*$|$)/],
]
export function foreignCopy(name: string): ForeignCopy | null {
  for (const [tool, mark] of MARKS) {
    const found = mark.exec(name)
    if (found) return { tool, original: name.replace(found[0], '') }
  }
  return null
}
declare const unowned: unique symbol
type Unowned = string & { readonly [unowned]: true }
export function unownedNames(path: string, owned: (path: string) => boolean): Unowned[] {
  const parts = path.split(/[\\/]/)
  const names: string[] = []
  while (parts.length && !owned(parts.join('/'))) names.push(parts.pop() ?? '')
  return names as Unowned[]
}
export function isForeignCopy(name: Unowned): boolean {
  return foreignCopy(name) !== null
}
