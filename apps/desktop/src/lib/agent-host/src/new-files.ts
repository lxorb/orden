import { shownPath } from '@orden/markdown/shown'
import { isCanvasTarget, isPagesTarget, isWebTarget } from '@orden/markdown/links'
import type { AgentAnswer } from '../../automation/src/api'
import { shownName, takenOnDisk, nameOf } from '../../platform/src/api'
import { pairOf } from '@orden/markdown/pages'
import { canWriteAt } from '../../sharing/src/api'
import { isWebAddress } from '@orden/scan/web-address'
import { workspace } from '../../workspace/src/api'
import { fileNamed } from '../../documents/src/api'
import {
  asked,
  type Call,
  done,
  flag,
  maybe,
  need,
  text,
  Refused,
  judgedForWriting,
  onDisk,
  type Place,
} from '../../agent-verbs/src/api'

const FILE_KINDS = ['note', 'canvas', 'pages', 'web'] as const
type FileKind = (typeof FILE_KINDS)[number]
export function fileKindOf(call: Call): FileKind {
  const path = need(call, 'path')
  if (isCanvasTarget(path)) return 'canvas'
  if (isPagesTarget(path)) return 'pages'
  if (isWebTarget(path)) return 'web'
  const kind = maybe(call, 'kind') ?? 'note'
  const found = FILE_KINDS.find((one) => one === kind)
  if (!found) throw new Refused('bad_arguments', `kind is one of ${FILE_KINDS.join(', ')}`)
  return found
}
async function firstWords(call: Call, kind: Exclude<FileKind, 'note'>, name: string) {
  switch (kind) {
    case 'canvas': {
      const { blankCanvas, readCanvas, writeCanvas } = await import('@orden/markdown/canvas')
      const sent = text(call, 'content')
      return sent?.trim() ? writeCanvas(readCanvas(sent)) : blankCanvas()
    }
    case 'pages': {
      const { blankPages } = await import('@orden/markdown/pages')
      const { modes } = await import('../../modes/src/api')
      return blankPages(modes.pagesPaper)
    }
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
  make: (place: Place, relative: string, words: string, open: Call | null) => Promise<object>,
): Promise<AgentAnswer> {
  const relative = fileNamed(judgedForWriting(need(call, 'path')), kind)
  const path = onDisk(place, relative)
  if (!canWriteAt(path)) {
    throw new Refused('read_only', `${place.space.name} is shared with you to read`)
  }
  if (await taken(path)) {
    throw new Refused('exists', `${relative} is already there, and nothing is written over`)
  }
  const paper = pairOf(path)
  if (paper !== null && (await takenOnDisk(paper))) {
    throw new Refused('exists', `${nameOf(paper)} is already there, and would be taken for its paper`)
  }
  const words = await firstWords(call, kind, nameOf(relative))
  const question = await asked(call, null, `Make ${shownPath(relative)} in ${place.space.name}`)
  if (question) return question
  return done({
    ...(await make(place, relative, words, flag(call, 'open') ? call : null)),
    space: place.space.id,
  })
}
