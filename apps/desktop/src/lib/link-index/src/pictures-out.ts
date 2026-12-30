import { type Into } from '@orden/contracts'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { embedKind, embedWords, findLinks, type FoundLink } from '@orden/markdown/links'
import { pictureBeside, picturePath } from './note-images'

function pictureWritten(link: FoundLink, to: string): string {
  if (link.kind !== 'wikilink') return to
  const { alt } = embedWords(link.alias)
  return `![${alt.replace(/[\\[\]]/g, '\\$&')}](${to})`
}
export function picturesWrittenOut(source: string, notePath: Into): string {
  if (typeof notePath !== 'string') return source
  const body = frontMatterBlock(source)?.to ?? 0
  const pictures = findLinks(source).filter(
    (link) => link.embed && link.from >= body && embedKind(link.target) === 'image',
  )
  let out = source
  for (const link of pictures.reverse()) {
    const found = picturePath(link.target, notePath, source, link.kind === 'wikilink')
    if (found === null) continue
    const to = pictureBeside(notePath)(found)
    const [from, end] = link.kind === 'wikilink' ? [link.from, link.to] : [link.targetFrom, link.targetTo]
    out = out.slice(0, from) + pictureWritten(link, to) + out.slice(end)
  }
  return out
}
