import { shownPath } from '@orden/markdown/shown'
import { frontMatterEdit, isPropertyName } from '@orden/markdown/front-matter'
import { taskAt } from '@orden/markdown/tasks'
import { LONGEST_META_VALUE } from '@orden/sync-core'
import { flowItem, scalar } from '@orden/markdown/yaml'
import type { AgentAnswer } from '../../automation/src/api'
import { ownKeys } from '../../web-backend/src/api'
import { bodyFor } from '@orden/markdown/note-name'
import { notePath, joinPath, isMarkdownPath, isRecord, nameOf, shownName } from '../../platform/src/api'
import { writeIfAbsent } from '../../file-writes/src/api'
import { workspace } from '../../workspace/src/api'
import { DocError, type NoteRead, SCRATCHPAD_TAB, startsBefore, taskIn } from '../../agent-docs/src/api'
import { SCRATCHPAD } from '../../scratchpad/src/api'
import {
  asked,
  type Call,
  done,
  flag,
  maybe,
  need,
  text,
  writerOf,
  Refused,
  ranOut,
  namedTab,
  tabsOwnSpace,
  judged,
  homeOfTab,
  judgedForWriting,
  onDisk,
  type Place,
  placeFor,
  placeOf,
  sharedSource,
  writableAt,
} from '../../agent-verbs/src/api'
import { heldIndex, indexOf } from './links'
import { openFile } from './reader-view'
import { createFile, fileKindOf } from './new-files'
import { readable, seen, unlocked } from '../../reader-verbs/src/api'
import { notes } from './docs'
import { pictureWritten } from '@orden/markdown/pictures-written'
import { carryPictures, type Carried, givenPicture, moved, pictured, pictureNotes } from './pictures'

export interface Named {
  place: Place
  relative: string
  tab?: string
}
export async function noteOf(call: Call, writing: boolean): Promise<Named> {
  if (maybe(call, 'tab') === SCRATCHPAD_TAB) {
    namedOnce(call, SCRATCHPAD)
    return {
      place: placeOf(call),
      relative: SCRATCHPAD,
      tab: SCRATCHPAD_TAB,
    }
  }
  if (maybe(call, 'tab') !== null) {
    const named = namedTab(call, ['note'], 'a note')
    namedOnce(call, named.relative)
    if (named.relative !== null) {
      const args = { ...call.args, tab: null, path: named.relative, space: named.place.space.id }
      return await noteOf({ ...call, args }, writing)
    }
    const home = homeOfTab(named.tab)
    if (home === null) throw new Refused('no_such_tab', `tab ${named.tab.id} holds a note outside every space`)
    const place = placeFor(call, home)
    tabsOwnSpace(call, named.tab, place)
    return { place, relative: '', tab: named.tab.id }
  }
  const place = placeOf(call)
  const asked = need(call, 'path')
  const safe = writing ? judgedForWriting(asked) : judged(asked)
  const relative = notePath(safe)
  if (relative === null) throw new Refused('bad_arguments', `${safe} is not a markdown note`)
  if (writing) {
    unlocked(onDisk(place, relative), relative)
    writableAt(place, onDisk(place, relative))
  } else await readable(call, onDisk(place, relative), relative)
  return { place, relative }
}
function namedOnce(call: Call, relative: string | null): void {
  const path = maybe(call, 'path')
  if (path === null) return
  if (relative !== null && notePath(judged(path)) === relative) return
  throw new Refused(
    'bad_arguments',
    `path ${path} and tab ${maybe(call, 'tab')} name different notes: pass path for a note by its path, or tab alone for a tab or the scratchpad`,
  )
}
export function at({ place, relative, tab }: Named) {
  return { path: relative, space: place.space.id, ...(tab === undefined ? {} : { tab }) }
}
function notePathOf(named: Named): string | null {
  return named.tab === undefined || named.relative ? onDisk(named.place, named.relative) : null
}
export async function readFirst(call: Call, named: Named): Promise<void> {
  if (named.tab === undefined) await readable(call, onDisk(named.place, named.relative), named.relative)
}
async function picturesFor(call: Call, named: Named, texts: string[]): Promise<Carried> {
  if (!pictured(texts)) return { moved: new Map(), waiting: [] }
  const read = await readFirst(call, named)
    .then(() => notes.readNote(at(named), ['text']))
    .catch(() => null)
  return carryPictures(named.place, notePathOf(named), texts, read?.text ?? '')
}
const PICTURED = ['replace', 'insert_before', 'insert_after'] as const
function editsCarried(edits: unknown, carried: Carried): unknown {
  if (!Array.isArray(edits) || !carried.moved.size) return edits
  return edits.map((edit: unknown) => {
    if (!isRecord(edit)) return edit
    const out: Record<string, unknown> = { ...edit }
    for (const key of PICTURED) {
      const words = out[key]
      if (typeof words === 'string') out[key] = moved(words, carried)
    }
    return out
  })
}
function editTexts(edits: unknown): string[] {
  if (!Array.isArray(edits)) return []
  return edits.flatMap((edit: unknown) =>
    isRecord(edit)
      ? PICTURED.flatMap((key) => {
          const words = edit[key]
          return typeof words === 'string' ? [words] : []
        })
      : [],
  )
}
function ifRev(call: Call): string | undefined {
  return maybe(call, 'if_rev') ?? undefined
}
function wordsSent(call: Call): string | null {
  return text(call, 'content') ?? text(call, 'text')
}
export async function readNote(call: Call): Promise<AgentAnswer> {
  const named = await noteOf(call, false)
  const { place, relative } = named
  const read: NoteRead = await notes.readNote(at(named), call.args.include)
  if (!place.open && (read.links !== undefined || read.backlinks !== undefined)) {
    const index = await indexOf(place)
    const path = onDisk(place, relative)
    if (read.links !== undefined) read.links = index.outgoing(path)
    if (read.backlinks !== undefined) read.backlinks = index.backlinks(path)
  }
  if (read.backlinks !== undefined) {
    read.backlinks = read.backlinks.filter(
      (one) => !isRecord(one) || typeof one.path !== 'string' || seen(onDisk(place, one.path)),
    )
  }
  const linkedFrom = (read.backlinks ?? []).flatMap((one) =>
    isRecord(one) && typeof one.path === 'string' ? [one.path] : [],
  )
  const marked =
    sharedSource(place, relative) ??
    linkedFrom.map((one) => sharedSource(place, one)).find((one) => one !== null) ??
    null
  return done(read, marked)
}
export async function editNote(call: Call): Promise<AgentAnswer> {
  const named = await noteOf(call, true)
  const { place, relative } = named
  const question = await asked(call, null, `Edit ${shownPath(relative)} in ${place.space.name}`)
  if (question) return question
  await readFirst(call, named)
  const carried = await picturesFor(call, named, editTexts(call.args.edits))
  const edits = editsCarried(call.args.edits, carried)
  return done({
    ...(await notes.editNote(writerOf(call), at(named), edits, ifRev(call), call.deadline)),
    ...pictureNotes(carried),
  })
}
export async function writeNote(call: Call): Promise<AgentAnswer> {
  const named = await noteOf(call, true)
  const { place, relative } = named
  const said = wordsSent(call)
  if (said === null) throw new Refused('bad_arguments', 'say the content')
  const question = await asked(call, null, `Write ${shownPath(relative)} in ${place.space.name}`)
  if (question) return question
  const carried = await picturesFor(call, named, [said])
  const words = moved(said, carried)
  const written = () => notes.writeNote(writerOf(call), at(named), words, ifRev(call), call.deadline)
  const noted = pictureNotes(carried)
  if (named.tab) return done({ ...(await written()), ...noted })
  return done({
    ...(await madeOrChanged(place, relative, () => made(place, relative, words, null), written, call.deadline)),
    ...noted,
  })
}
export async function appendNote(call: Call): Promise<AgentAnswer> {
  const named = await noteOf(call, true)
  const { place, relative } = named
  const said = wordsSent(call)
  if (said === null) throw new Refused('bad_arguments', 'say the content')
  const question = await asked(call, null, `Add to ${shownPath(relative)} in ${place.space.name}`)
  if (question) return question
  const carried = await picturesFor(call, named, [said])
  const words = moved(said, carried)
  const under = maybe(call, 'under')
  const edit = { at: under === null ? { end: true } : { heading: under }, insert_after: words }
  const added = () =>
    readFirst(call, named).then(() => notes.editNote(writerOf(call), at(named), [edit], undefined, call.deadline))
  const noted = pictureNotes(carried)
  if (named.tab) return done({ ...(await added()), ...noted })
  return done({
    ...(await madeOrChanged(place, relative, () => made(place, relative, words, null), added, call.deadline)),
    ...noted,
  })
}
const MOST_SIDE = 10_000
function side(call: Call, name: string): number | undefined {
  const sent = call.args[name]
  if (sent === undefined || sent === null) return undefined
  const value = Number(sent)
  if (!Number.isInteger(value) || value < 1 || value > MOST_SIDE) {
    throw new Refused('bad_arguments', `${name} is a whole number of pixels from 1 to ${String(MOST_SIDE)}`)
  }
  return value
}
export async function addPicture(call: Call): Promise<AgentAnswer> {
  const named = await noteOf(call, true)
  const { place, relative } = named
  const width = side(call, 'width')
  const height = side(call, 'height')
  if (height !== undefined && width === undefined) throw new Refused('bad_arguments', 'say width with height')
  const where = call.args.at ?? { end: true }
  if (!isRecord(where)) throw new Refused('bad_arguments', 'at is a place in the note, as edit_note takes it')
  const question = await asked(call, null, `Add a picture to ${shownPath(relative)} in ${place.space.name}`)
  if (question) return question
  const carried: Carried = { moved: new Map(), waiting: [] }
  const given = { data: maybe(call, 'data'), file: maybe(call, 'file') }
  const address = await givenPicture(place, notePathOf(named), given, carried)
  const line = pictureWritten(address, text(call, 'alt') ?? '', width, height)
  const added = () =>
    readFirst(call, named).then(() =>
      notes.editNote(writerOf(call), at(named), [{ at: where, insert_after: line }], undefined, call.deadline),
    )
  const answer = named.tab
    ? await added()
    : await madeOrChanged(place, relative, () => made(place, relative, line, null), added, call.deadline)
  return done({ ...answer, picture: address, ...pictureNotes(carried) })
}
function yamlOf(value: unknown): string | null {
  if (value === null) return null
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return `[${value.map(memberOf).join(', ')}]`
  return scalar(typeof value === 'string' ? value : '')
}
function memberOf(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return flowItem(String(value))
}
export async function setProperty(call: Call): Promise<AgentAnswer> {
  const named = await noteOf(call, true)
  const { relative } = named
  const key = need(call, 'key')
  if (!isPropertyName(key)) throw new Refused('bad_arguments', `${key} is not a key`)
  if (!('value' in call.args)) throw new Refused('bad_arguments', 'say the value, or null')
  const value = yamlOf(call.args.value)
  const question = await asked(call, null, `Set ${key} of ${shownPath(relative)}`)
  if (question) return question
  const { OWN_KEYS } = await ownKeys()
  const own = OWN_KEYS.find((one) => one === key.toLowerCase())
  if (own) {
    const said = call.args.value
    const kept =
      typeof said === 'string' || typeof said === 'number' || typeof said === 'boolean' ? String(said) || null : null
    if (kept !== null && kept.length > LONGEST_META_VALUE) {
      throw new Refused('bad_arguments', `${key} is too long`)
    }
    const root = named.place.space.root
    workspace.itemMeta.set(joinPath(root, relative), { [own]: kept }, root)
    return done({ path: relative, key: own, value: kept, changed: true })
  }
  await readFirst(call, named)
  for (let tries = 0; ; tries++) {
    const read = await notes.readNote(at(named), ['text'])
    const words = read.text ?? ''
    const edit = frontMatterEdit(words, key, value)
    if (!edit) return done({ path: relative, key, value, changed: false, rev: read.rev })
    const after = words.slice(0, edit.from) + edit.insert + words.slice(edit.to)
    try {
      const wrote = await notes.writeNote(writerOf(call), at(named), after, read.rev, call.deadline)
      return done({ ...wrote, key, value, changed: true })
    } catch (error) {
      if (!(error instanceof DocError && error.code === 'rev_changed') || tries > 2) throw error
    }
  }
}
export async function setTask(call: Call): Promise<AgentAnswer> {
  const note = await noteOf(call, true)
  const { relative } = note
  if (typeof call.args.done !== 'boolean') throw new Refused('bad_arguments', 'set_task takes done as true or false')
  const wanted = flag(call, 'done')
  await readFirst(call, note)
  const read = await notes.readNote(at(note), ['text', 'tasks'])
  const row = taskIn(read.tasks ?? [], call.args.at)
  if (row.done === wanted) return done({ path: relative, rev: read.rev, changed: false })
  const line = (read.text ?? '').split('\n')[row.line] ?? ''
  const task = taskAt(line)
  if (!task) throw new Refused('not_found', `that task has moved in ${relative}`)
  const question = await asked(call, null, `${wanted ? 'Tick' : 'Clear'} a task in ${shownPath(relative)}`)
  if (question) return question
  const box = task.box + 1
  const ticked = line.slice(0, box) + (wanted ? 'x' : ' ') + line.slice(box + 1)
  const edit = { at: row.anchor, replace: ticked }
  return done(await notes.editNote(writerOf(call), at(note), [edit], read.rev, call.deadline))
}
export async function createNote(call: Call): Promise<AgentAnswer> {
  if (maybe(call, 'tab') !== null) throw new Refused('bad_arguments', 'a new note is made at a path')
  const kind = fileKindOf(call)
  if (kind !== 'note') return createFile(call, placeOf(call), kind, made)
  const { place, relative } = await noteOf(call, true)
  if ((await workspace.noteText(onDisk(place, relative))) !== null) {
    throw new Refused('exists', `${relative} is already there, and nothing is written over`)
  }
  const question = await asked(call, null, `Make ${shownPath(relative)} in ${place.space.name}`)
  if (question) return question
  const said = wordsSent(call) ?? ''
  const carried = await carryPictures(place, onDisk(place, relative), [said], '')
  const answer = await made(place, relative, moved(said, carried), flag(call, 'open') ? call : null)
  return done({ ...answer, space: place.space.id, ...pictureNotes(carried) })
}
const making = new Map<string, Promise<unknown>>()
export function madeOrChanged<Made, Changed>(
  place: Place,
  relative: string,
  make: () => Promise<Made>,
  change: () => Promise<Changed>,
  deadline?: AbortSignal,
): Promise<Made | Changed> {
  const path = onDisk(place, relative)
  const late = () => ranOut(`${relative} was reached`)
  const inTime = () => {
    if (deadline?.aborted) throw late()
  }
  return startsBefore(
    deadline,
    late,
    (go) => inTurnAt(path, go),
    async () => {
      const there = (await workspace.noteText(path)) !== null
      inTime()
      if (there) return change()
      return make().catch(async (error: unknown) => {
        const came = error instanceof Refused && error.code === 'exists'
        if (!came || (await workspace.noteText(path)) === null) throw error
        inTime()
        return change()
      })
    },
  )
}
function inTurnAt<T>(path: string, run: () => Promise<T>): Promise<T> {
  const turn = (making.get(path) ?? Promise.resolve()).catch(() => undefined).then(run)
  making.set(path, turn)
  void turn
    .catch(() => undefined)
    .finally(() => {
      if (making.get(path) === turn) making.delete(path)
    })
  return turn
}
export async function made(place: Place, relative: string, sent: string, open: Call | null) {
  const path = onDisk(place, relative)
  const words = isMarkdownPath(path) ? bodyFor(shownName(nameOf(path)), sent) : sent
  writableAt(place, path)
  if (!(await writeIfAbsent(path, words))) {
    throw new Refused('exists', `${relative} is there and would not read, and nothing is written over it`)
  }
  if (place.open) {
    await workspace.loadTree()
    if (open) await openFile(open, path)
  } else {
    heldIndex(place)?.noteSaved(path, words)
  }
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge()
  return { path: relative, created: true }
}
