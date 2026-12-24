import type { ZipEntry as Entry } from '../../files-out/src/api'
import type { Picture } from './pictures'
import { type FileOf, toMarkdown } from './markdown'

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
  link?: FileOf
}
export function noteFiles(path: string, source: string, pictures: readonly Picture[], options: BundleOptions): Entry[] {
  const inside = new Map(pictures.map((picture) => [picture.src, `${ASSETS}/${addressOf(picture.name)}`]))
  return [
    { path, body: toMarkdown(source, { ...options, picture: (src) => inside.get(src) ?? null }) },
    ...pictures.map((picture) => ({ path: `${ASSETS}/${picture.name}`, body: picture.bytes })),
  ]
}
export function bundleFiles(source: string, pictures: readonly Picture[], options: BundleOptions = {}): Entry[] {
  const link: FileOf = (one) => {
    const beside = options.link?.(one) ?? null
    return beside === null ? null : `../${beside}`
  }
  return [{ path: 'info.json', body: info() }, ...noteFiles('text.md', source, pictures, { link })]
}
function addressOf(name: string): string {
  return name.replace(/[%#?$]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase()}`)
}
