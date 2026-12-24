import { readCanvas } from '@orden/markdown/canvas'
import { skim } from './json-skim'
import type { ScannedNote } from './scan-note'

const ORDEN_LAST = { last: 'orden' }
const ICON_FIRST = { ahead: ['version', 'icon', 'iconColor'] }
function indexed(content: string): string {
  const top = skim(content, ['nodes', 'orden'], undefined, ORDEN_LAST)
  if (!top) return ''
  const nodes = top.get('nodes')
  const own = top.get('orden')
  const marks = own ? skim(content, ['icon', 'iconColor'], own, ICON_FIRST) : null
  const worn = [...(marks ?? [])].map(([key, at]) => `"${key}":${content.slice(at.from, at.to)}`)
  return `{"nodes":${nodes ? content.slice(nodes.from, nodes.to) : '[]'},"orden":{${worn.join(',')}}}`
}
export function scanCanvas(path: string, content: string): ScannedNote {
  const canvas = readCanvas(indexed(content))
  return {
    path,
    name: path.split('/').pop() ?? path,
    headings: [],
    blocks: [],
    tags: [],
    aliases: [],
    url: null,
    favicon: null,
    address: null,
    cover: null,
    bare: false,
    icon: canvas.icon ?? null,
    iconColor: canvas.iconColor ?? null,
    links: canvas.nodes
      .filter((node): node is Extract<typeof node, { type: 'file' }> => node.type === 'file')
      .map((node) => ({
        kind: 'wikilink' as const,
        target: node.file.startsWith('/') ? node.file : `/${node.file}`,
        heading: node.subpath?.startsWith('#^') === false ? node.subpath.slice(1) : null,
        block: node.subpath?.startsWith('#^') === true ? node.subpath.slice(2) : null,
        alias: null,
        embed: false,
        line: 0,
        text: node.file,
      })),
  }
}
