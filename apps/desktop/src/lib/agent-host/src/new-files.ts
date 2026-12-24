import { shownPath } from '@orden/markdown/shown'
import { isCanvasTarget, isPagesTarget, isWebTarget } from '@orden/markdown/links'
import { shownName, takenOnDisk, nameOf } from '../../platform/src/api'
import { pairOf } from '@orden/markdown/pages'
import { isWebAddress } from '@orden/scan/web-address'
import { workspace } from '../../workspace/src/api'
import { fileNamed } from '../../documents/src/api'
import {
  type Call,
  done,
  flag,
  maybe,
  need,
  onDisk,
  oneOf,
  permitted,
  text,
  writableAt,
} from '../../agent-verbs/src/api'
import { judgedForWriting, type Place, Refused } from '../../reader-verbs/src/api'

const FILE_KINDS = ['note', 'canvas', 'pages', 'web'] as const
type FileKind = (typeof FILE_KINDS)[number]
export function fileKindOf(call: Call): FileKind {
  const path = need(call, 'path')
  if (isCanvasTarget(path)) return 'canvas'
  if (isPagesTarget(path)) return 'pages'
  if (isWebTarget(path)) return 'web'
  return oneOf('kind', maybe(call, 'kind') ?? 'note', FILE_KINDS)
}
export async function blankOf(kind: 'canvas' | 'pages'): Promise<string> {
  if (kind === 'canvas') return (await import('@orden/markdown/canvas')).blankCanvas()
  const { blankPages } = await import('@orden/markdown/pages')
  const { modes } = await import('../../modes/src/api')
  return blankPages(modes.pagesPaper)
}
async function firstWords(call: Call, kind: Exclude<FileKind, 'note'>, name: string) {
  switch (kind) {
    case 'canvas': {
      const sent = text(call, 'content')
      if (!sent?.trim()) return blankOf(kind)
      const { readCanvas, writeCanvas } = await import('@orden/markdown/canvas')
      return writeCanvas(readCanvas(sent))
    }
    case 'pages':
      return blankOf(kind)
    case 'web': {
      const url = maybe(call, 'url')
      if (url === null || !isWebAddress(url)) {
        throw new Refused('bad_arguments', 'a web page says its url, a web address')
      }
      const { writeShortcut } = await import('@orden/scan/shortcut')
      return writeShortcut(url, shownName(name), new Date())
    }
  }
}
export const taken = async (path: string): Promise<boolean> =>
  workspace.documentAt(path) !== null || (await takenOnDisk(path))
export async function nothingAt(path: string, relative: string): Promise<void> {
  if (await taken(path)) throw new Refused('exists', `${relative} is already there, and nothing is written over`)
}
export async function freshPath(place: Place, folder: string | null, stem: string): Promise<string> {
  for (let counter = 1; ; counter++) {
    const file = counter === 1 ? `${stem}.md` : `${stem} ${counter}.md`
    const relative = folder ? `${folder}/${file}` : file
    if (!(await taken(onDisk(place, relative)))) return relative
  }
}
export async function createFile(
  call: Call,
  place: Place,
  kind: Exclude<FileKind, 'note'>,
  make: (call: Call, place: Place, relative: string, words: string, open: boolean) => Promise<object>,
) {
  const relative = fileNamed(judgedForWriting(place, need(call, 'path')), kind)
  const path = onDisk(place, relative)
  writableAt(place, path)
  await nothingAt(path, relative)
  const paper = pairOf(path)
  if (paper !== null && (await takenOnDisk(paper))) {
    throw new Refused('exists', `${nameOf(paper)} is already there, and would be taken for its paper`)
  }
  const words = await firstWords(call, kind, nameOf(relative))
  await permitted(call, null, `Make ${shownPath(relative)} in ${place.space.name}`)
  return done({
    ...(await make(call, place, relative, words, flag(call, 'open'))),
    space: place.space.id,
  })
}
