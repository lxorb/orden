import { shownPath, stemOf } from '@orden/markdown/shown'
import type { Row } from '@orden/bases'
import {
  clockOf,
  editedBase,
  filledTemplate,
  noteName,
  rowPlace,
  rowTemplate,
  rowWords,
  viewNamed,
  withProperties,
  writeBase,
} from '@orden/bases/agent'
import type { AgentAnswer } from '../../automation/src/api'
import { folderOf, isRecord, nameOf } from '../../platform/src/api'
import {
  permitted,
  stopRefused,
  untilStopped,
  type Call,
  done,
  maybe,
  need,
  Refused,
  judgedForWriting,
  onDisk,
  type Place,
  reachesSpace,
  placeOf,
  sharedSource,
  writableAt,
} from '../../agent-verbs/src/api'
import { noteWords, readerBases, readerTodos, unlocked } from '../../reader-verbs/src/api'
import { made, noteWriting } from './notes'
import { freshPath } from './new-files'
import { fileChanged, noteChanged, writing } from './written'

async function baseAt(call: Call, name = 'path') {
  const place = placeOf(call)
  return (await readerBases()).baseAt(call, place, need(call, name))
}
function reachTodos(call: Call): void {
  if (!reachesSpace(call, null))
    throw new Refused('not_granted', 'todos are reached only by agents that reach every space')
}
export async function listTasks(call: Call): Promise<AgentAnswer> {
  const { listTodos } = await readerTodos()
  reachTodos(call)
  return done(listTodos(call.args))
}
export async function addTask(call: Call): Promise<AgentAnswer> {
  const { addTodo, todoTitle } = await readerTodos()
  reachTodos(call)
  const title = todoTitle(call.args)
  await permitted(call, null, `Add the todo ${title}`)
  return done(await addTodo(call.args, title))
}
export async function updateTask(call: Call): Promise<AgentAnswer> {
  const { todoNamed, updateTodo } = await readerTodos()
  reachTodos(call)
  const was = await todoNamed(call.args)
  await permitted(call, null, `Change the todo ${was.title}`)
  return done(await updateTodo(call.args, was))
}
function propertiesOf(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Refused('bad_arguments', 'properties is an object of property names and values')
  return value
}
function writableNote(call: Call, path: string) {
  return noteWriting({ ...call, args: { ...call.args, tab: null, path } })
}
export async function queryBase(call: Call): Promise<AgentAnswer> {
  const place = placeOf(call)
  const { answer, source } = await (await readerBases()).queryBaseAt(call, place, call.args)
  return done(answer, source)
}
async function templateAt(call: Call, place: Place, link: string, rows: readonly Row[]): Promise<string | null> {
  const wanted = link.toLowerCase().replace(/\.md$/i, '')
  const found = rows.find(
    (row) =>
      row.kind === 'note' &&
      (row.path.toLowerCase().replace(/\.md$/i, '') === wanted || row.file.basename.toLowerCase() === wanted),
  )
  return found ? noteWords(call, onDisk(place, found.path), found.path) : null
}
export async function addRow(call: Call): Promise<AgentAnswer> {
  const { place, relative, base } = await baseAt(call, 'base')
  const properties = propertiesOf(call.args.properties ?? {})
  const where = rowPlace(base, viewNamed(base, maybe(call, 'view') ?? undefined))
  const looksIn = (where.folder ?? folderOf(relative)).trim().replace(/^\/+/, '')
  const folder = looksIn === '' || looksIn === '.' ? '' : judgedForWriting(looksIn)
  const rows = await (await readerBases()).rowsStore()
  const template = await rowTemplate(where.template, (link) => templateAt(call, place, link, rows.of(place.space.root)))
  const name = judgedForWriting(noteName(maybe(call, 'title') ?? 'Untitled'))
  const path = await freshPath(place, folder, name)
  unlocked(onDisk(place, path), path)
  writableAt(place, onDisk(place, path))
  await permitted(call, null, `Make ${shownPath(path)} in ${place.space.name}`)
  const filled = filledTemplate(template, stemOf(nameOf(path)), clockOf(new Date()))
  return done(await made(place, path, rowWords(filled, where.properties, properties), null))
}
export async function editRows(call: Call): Promise<AgentAnswer> {
  const paths = call.args.paths
  if (!Array.isArray(paths) || !paths.length || paths.length > 200 || !paths.every((one) => typeof one === 'string')) {
    throw new Refused('bad_arguments', 'paths is a list of up to 200 note paths')
  }
  const properties = propertiesOf(call.args.properties)
  const named = await Promise.all(paths.map((path) => writableNote(call, path)))
  await permitted(call, null, `Set properties on ${named.length} notes`)
  const changed: string[] = []
  await untilStopped(call, async (stopped) => {
    for (const note of named) {
      if (stopped.aborted) throw stopRefused(`changed ${changed.length ? changed.join(', ') : 'none'}`)
      const wrote = await noteChanged(call, note, (text) => withProperties(text, properties))
      if (wrote.edits) changed.push(wrote.path)
    }
  })
  return done({ changed })
}
export async function editBase(call: Call): Promise<AgentAnswer> {
  const { place, relative, base } = await baseAt(call)
  const { baseOf } = await readerBases()
  const note = await writing(call, { place, relative })
  editedBase(base, call.args.ops)
  await permitted(call, null, `Edit ${shownPath(nameOf(relative))} in ${place.space.name}`)
  let views: string[] = []
  const wrote = await fileChanged(note, (now) => {
    const next = editedBase(baseOf(now, relative), call.args.ops)
    views = next.views.map((view) => view.name)
    return writeBase(next, now)
  })
  if (wrote.before === wrote.after) return done({ path: relative, changed: false })
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge()
  return done({ path: relative, changed: true, views }, sharedSource(place, relative))
}
