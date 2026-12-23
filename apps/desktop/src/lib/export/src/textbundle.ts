import type { ZipEntry as Entry } from '../../files-out/src/api'
import type { Picture } from './pictures'
import { toMarkdown } from './markdown'
import { type FoundLink } from '@orden/markdown/links'

const ASSETS = 'assets'
const TYPE = 'net.daringfireball.markdown'
const info = (): string =>
  `${JSON.stringify(
    {
      version: 2,
      type: TYPE,
      transient: false,
      creatorIdentifier: 'so.orden',
    },
    null,
    2,
  )}\n`
export interface BundleOptions {
  link?: (link: FoundLink) => string | null
}
export function noteFiles(path: string, source: string, pictures: readonly Picture[], options: BundleOptions): Entry[] {
  const inside = new Map(pictures.map((picture) => [picture.src, `${ASSETS}/${addressOf(picture.name)}`]))
  return [
    { path, body: toMarkdown(source, { ...options, picture: (src) => inside.get(src) ?? null }) },
    ...pictures.map((picture) => ({ path: `${ASSETS}/${picture.name}`, body: picture.bytes })),
  ]
}
export const bundleFiles = (source: string, pictures: readonly Picture[], options: BundleOptions = {}): Entry[] => [
  { path: 'info.json', body: info() },
  ...noteFiles('text.md', source, pictures, options),
]
function addressOf(name: string): string {
  return name.replace(/[%#?]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase()}`)
}
