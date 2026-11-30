export const FORMER_NAMES = {
  pages: ['page note', 'page notes'],
  web: ['web note', 'web notes'],
} as const satisfies Record<string, readonly string[]>
export const formerNames = (kind: string): string[] =>
  kind === 'pages' || kind === 'web' ? [...FORMER_NAMES[kind]] : []
