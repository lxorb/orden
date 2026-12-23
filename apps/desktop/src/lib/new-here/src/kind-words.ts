import type { KindName } from '../../gates/src/api'

const NAMES: Record<KindName, string> = {
  note: 'Note',
  canvas: 'Canvas',
  pages: 'Notebook',
  terminal: 'Terminal',
  remote: 'Remote',
  online: 'Online terminal',
  explorer: 'File explorer',
  pass: 'Pass',
  web: 'Web page',
  private: 'Private tab',
}
const AS_NAMED = new Set<KindName>(['remote', 'online', 'explorer', 'pass'])
const FORMER_NAMES = {
  pages: ['page note', 'page notes'],
  web: ['web note', 'web notes'],
} as const satisfies Record<string, readonly string[]>
export const formerNames = (kind: string): string[] =>
  kind === 'pages' || kind === 'web' ? [...FORMER_NAMES[kind]] : []
export function kindName(kind: KindName): string {
  return NAMES[kind]
}
export function kindLabel(kind: KindName): string {
  return AS_NAMED.has(kind) ? NAMES[kind] : `New ${NAMES[kind].replace(/^[A-Z](?=[a-z])/, (one) => one.toLowerCase())}`
}
