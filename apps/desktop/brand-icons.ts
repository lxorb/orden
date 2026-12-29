import { createRequire } from 'node:module'

const BRAND_ICONS = 'virtual:brand-icons'
const RESOLVED = `\0${BRAND_ICONS}`
const meta = { from: ['@iconify-json/simple-icons'] }
const IN_ONE_PART = 32
type Drawn = [name: string, icon: { body: string }]
function brandParts(): Drawn[][] {
  const require = createRequire(import.meta.url)
  const set = require('@iconify-json/simple-icons/icons.json') as { icons: Record<string, { body: string }> }
  const all = Object.entries(set.icons)
  return Array.from({ length: Math.ceil(all.length / IN_ONE_PART) }, (_, at) =>
    all.slice(at * IN_ONE_PART, (at + 1) * IN_ONE_PART),
  )
}
export function brandIcons() {
  let parts: Drawn[][] | null = null
  return {
    name: 'orden-brand-icons',
    resolveId: (source: string) => (source.startsWith(BRAND_ICONS) ? `\0${source}` : null),
    load: (id: string) => {
      if (!id.startsWith(RESOLVED)) return null
      parts ??= brandParts()
      if (id !== RESOLVED) {
        const part = parts[Number(id.slice(RESOLVED.length + 1))] ?? []
        return { code: `export default ${JSON.stringify(Object.fromEntries(part))}\n`, meta }
      }
      const listed = parts.map((part, at) => {
        const names = JSON.stringify(part.map(([name]) => name))
        return `{ names: ${names}, open: () => import('${BRAND_ICONS}/${String(at)}') }`
      })
      return { code: `export default [${listed.join(',\n')}]\n`, meta }
    },
  }
}
