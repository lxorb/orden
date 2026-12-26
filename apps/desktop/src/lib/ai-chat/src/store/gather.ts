import { webPages } from '@orden/contracts'
import { noteBehind, protection } from '../../../protect/src/api'
import { searched } from '../../../search/src/api'
import { parseQuery, UNFINISHED } from '@orden/scan/search/query'
import { pad } from '../../../scratchpad/src/api'
import { insideSpace, relativeTo, within, withinSpace } from '../../../platform/src/api'
import { workspace } from '../../../workspace/src/api'
import { threadCopy } from '../chat/threads'
import { compactionIn, readOutside, sinceCompaction, textOf } from '../chat/transcript'
import { fromOthers, fromOthersIn, rootOfSpace } from '../commands/found'
import type { Attachment, Draft, Mode } from '../../../ai-providers/src/api'
import { excerpt, retrieve } from '../retrieve'
import { passageAttachments } from './citations'
import type { Mention } from './mentions'

const NOTE = 12_000
const PAGE = 8_000
const SELECTION = 4_000
const THREAD = 3_000
const LISTED = 200
export interface Picked {
  path: string | null
  shared: string | null
  home?: string | null
}
async function pickedFromOthers(picked: Picked | null): Promise<boolean> {
  const active = workspace.active
  const from = picked ?? (active ? { path: active.path, shared: active.note.shared, home: active.note.home } : null)
  if (from?.shared != null) return true
  if (from?.path) return await fromOthers(from.path)
  const home = from?.home ? rootOfSpace(from.home) : null
  const maybe = home === null ? workspace.spaces.map(({ root }) => root) : [home]
  const theirs = await Promise.all(maybe.map(fromOthersIn))
  return theirs.includes(true)
}
export interface Front {
  path: string
  name: string
  text: string
}
export interface Around {
  front: Front | null
  selection: string
  picked?: Picked | null
}
async function markedFrom(one: Attachment | null, paths: readonly string[]): Promise<Attachment | null> {
  if (!one) return null
  const theirs = await Promise.all(paths.map((path) => fromOthers(path)))
  return theirs.includes(true) ? { ...one, untrusted: true } : one
}
const agentsMay = (path: string) => protection.agentsMay(path)
function agentsMayPicked(picked: Picked | null): boolean {
  return picked ? protection.agentsMay(picked.path) : protection.agentsMayAllOf()
}
export const chipsMay = (chips: readonly Mention[]) => chips.filter((one) => protection.agentsMay(one.from))
export function aroundMay({ front, selection, picked = null }: Around, root: string | undefined): Around {
  return {
    front: front && root !== undefined && agentsMay(insideSpace(root, front.path)) ? front : null,
    selection: agentsMayPicked(picked) ? selection : '',
    picked,
  }
}
async function noteAttachment(root: string, path: string): Promise<Attachment | null> {
  if (!agentsMay(path)) return null
  const text = await workspace.noteText(path)
  if (text === null) return null
  return await markedFrom({ label: relativeTo(root, path), text: excerpt(text, NOTE) }, [path])
}
async function listed(
  root: string,
  label: string,
  all: readonly string[],
  ends: string | null,
): Promise<Attachment | null> {
  const paths = all.slice(0, LISTED)
  const cut = ends ?? (all.length > LISTED ? `(Cut off here: the first ${LISTED} of ${all.length} notes.)` : null)
  const rows = [...paths.map((one) => `- ${relativeTo(root, one)}`), ...(cut === null ? [] : [cut])]
  return await markedFrom({ label, text: rows.join('\n') }, paths)
}
async function tagged(root: string, tag: string): Promise<Attachment | null> {
  const answer = await searched(root, parseQuery(`tag:${tag}`), LISTED, workspace.leftOutOf(root))
  const hits = answer.ended === 'whole' ? answer.hits : answer.some
  const paths = [...new Set(hits.map((hit) => hit.path).filter(agentsMay))]
  const cut = hits.length < LISTED ? null : '(Cut off here: more notes may have this tag.)'
  return await listed(root, `#${tag}`, paths, UNFINISHED[answer.ended] ?? cut)
}
async function pageAttachment(tabId: string, label: string): Promise<Attachment | null> {
  const tab = workspace.tabs.find((one) => one.id === tabId)
  const behind = tab ? noteBehind(tab) : null
  if (behind !== null && !agentsMay(behind)) return null
  const read = await webPages()
    .clip(tabId, true)
    .catch(() => null)
  if (!read?.html.trim()) return null
  const { htmlToMarkdown } = await import('@orden/markdown/from-html')
  return {
    label: read.title || label,
    text: excerpt(htmlToMarkdown(read.html).trim(), PAGE),
    untrusted: true,
  }
}
async function threadAttachment(space: string, id: string, label: string): Promise<Attachment | null> {
  const thread = await threadCopy(space, id).catch(() => null)
  if (!thread) return null
  const words = [
    compactionIn(thread.turns)?.summary ?? '',
    ...sinceCompaction(thread.turns).map((turn) =>
      turn.role === 'you' ? `> ${turn.draft?.text ?? ''}` : textOf(turn.parts),
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    label,
    text: excerpt(words, THREAD),
    ...(readOutside(thread.turns) ? { untrusted: true } : {}),
  }
}
async function attachmentOf(
  chip: Mention,
  space: { id: string; root: string } | null,
  selection: string,
  picked: Picked | null,
): Promise<Attachment | null> {
  const root = space?.root
  switch (chip.kind) {
    case 'note':
      return root === undefined ? null : await noteAttachment(root, chip.id)
    case 'folder': {
      if (root === undefined) return null
      const paths = workspace.notes.map((one) => one.path).filter((one) => within(chip.id, one, root))
      return await listed(root, `${relativeTo(root, chip.id)}/`, paths, null)
    }
    case 'tag':
      return root === undefined ? null : await tagged(root, chip.id)
    case 'tab':
      return await pageAttachment(chip.id, chip.label)
    case 'selection': {
      if (!selection.trim() || !agentsMayPicked(picked)) return null
      if (!agentsMay(workspace.active?.path ?? '')) return null
      const one = { label: 'selection', text: excerpt(selection, SELECTION) }
      return (await pickedFromOthers(picked)) ? { ...one, untrusted: true } : one
    }
    case 'scratchpad': {
      const path = await pad()
        .then((scratchpad) => scratchpad.where())
        .catch(() => '')
      const text = path ? await workspace.noteText(path) : null
      return text ? await markedFrom({ label: 'scratchpad', text: excerpt(text, NOTE) }, [path]) : null
    }
    case 'thread': {
      const from = chip.space ?? space?.id
      return from === undefined ? null : await threadAttachment(from, chip.id, chip.label)
    }
    case 'picture':
      return chip.image ? { label: chip.label, image: chip.image } : null
    case 'words':
      if (!chip.text || !protection.agentsMay(chip.from)) return null
      if (chip.theirs) return { label: chip.label, text: excerpt(chip.text, NOTE), untrusted: true }
      return await markedFrom({ label: chip.label, text: excerpt(chip.text, NOTE) }, chip.from ? [chip.from] : [])
    case 'web':
      return null
  }
}
export async function draftOf(
  text: string,
  chips: readonly Mention[],
  mode: Mode,
  front: Front | null,
  selection: string,
  space: { id: string; root: string } | null,
  picked: Picked | null = null,
): Promise<Draft> {
  const attachments: Attachment[] = []
  if (space) {
    if (front && !agentsMay(insideSpace(space.root, front.path))) front = null
    if (mode === 'approve') {
      const root = space.root
      const passages = await retrieve(
        text,
        {
          root,
          excluded: [...workspace.leftOutOf(root), ...(front ? [] : frontPath(root))],
          relative: (path) => withinSpace(root, path),
          read: (path) => (agentsMay(path) ? workspace.noteText(path) : Promise.resolve(null)),
        },
        front,
      ).catch(() => [])
      const cited = passageAttachments(passages)
      const theirs = await Promise.all(cited.map((one) => fromOthers(insideSpace(root, one.cite.path))))
      attachments.push(...cited.map((one, at) => (theirs[at] ? { ...one, untrusted: true } : one)))
    } else if (front) {
      const one = { label: front.path, text: excerpt(front.text, NOTE) }
      attachments.push((await markedFrom(one, [insideSpace(space.root, front.path)])) ?? one)
    }
  }
  const read = await Promise.all(chips.map((chip) => attachmentOf(chip, space, selection, picked)))
  attachments.push(...read.filter((one): one is Attachment => one !== null))
  return { text, attachments, ...(chips.some((one) => one.kind === 'web') ? { web: true } : {}) }
}
function frontPath(root: string): string[] {
  const tab = workspace.panelTab
  const path = tab?.kind === 'note' && tab.path ? withinSpace(root, tab.path) : null
  return path === null ? [] : [path]
}
