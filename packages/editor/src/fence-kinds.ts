import { DIAGRAM_LANGUAGES } from '@orden/markdown/diagrams'

export { DIAGRAM_LANGUAGES }
export const RENDERED_LANGUAGES: ReadonlySet<string> = new Set([
  ...DIAGRAM_LANGUAGES,
  'chart',
  'query',
  'tasks',
  'base',
])
