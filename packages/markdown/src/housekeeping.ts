export const HOUSEKEEPING_FOLDERS: ReadonlySet<string> = new Set([
  '.obsidian',
  '.orden',
  '.trash',
  '.git',
  '.svn',
  '.hg',
  '.stfolder',
  '.stversions',
  '.dropbox.cache',
  '.trashes',
  '.spotlight-v100',
  '.fseventsd',
  '.temporaryitems',
  '.documentrevisions-v100',
  '__macosx',
  'node_modules',
  '$recycle.bin',
  'system volume information',
  '@eadir',
])
const FILES: ReadonlySet<string> = new Set([
  '.git',
  '.ds_store',
  '.localized',
  '.nomedia',
  '.dropbox',
  'thumbs.db',
  'ehthumbs.db',
  'desktop.ini',
  'icon\r',
])
const MADE = /^(?:\._|~\$|\.trash-\d|\.(?:trashed|pending)-\d+-)|\.orden\.tmp$/
export function isHousekeeping(path: string): boolean {
  const parts = path.toLowerCase().split('/')
  const name = parts.pop() ?? ''
  return FILES.has(name) || MADE.test(name) || parts.some((part) => HOUSEKEEPING_FOLDERS.has(part) || MADE.test(part))
}
