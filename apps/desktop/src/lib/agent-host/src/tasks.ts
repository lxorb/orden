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
import { folderOf, nameOf } from '../../platform/src/api'
import {
  asked,
  stopWatch,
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

type Refusing = (error: unknown) => never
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
  const question = await asked(call, null, `Add the todo ${title}`)
  if (question) return question
  return done(await addTodo(call.args, title))
}
export async function updateTask(call: Call): Promise<AgentAnswer> {
  const { todoNamed, updateTodo } = await readerTodos()
  reachTodos(call)
  const was = await todoNamed(call.args)
  const question = await asked(call, null, `Change the todo ${was.title}`)
  if (question) return question
  return done(await updateTodo(call.args, was))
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
  const properties = call.args.properties ?? {}
  if (typeof properties !== 'object' || Array.isArray(properties)) {
    throw new Refused('bad_arguments', 'properties is an object of property names and values')
  }
  const bases = await readerBases()
  const refused: Refusing = bases.refused
  const where = rowPlace(
    base,
    answered(() => viewNamed(base, maybe(call, 'view') ?? undefined), refused),
  )
  const looksIn = (where.folder ?? folderOf(relative)).trim().replace(/^\/+/, '')
  const folder = looksIn === '' || looksIn === '.' ? '' : judgedForWriting(looksIn)
  const rows = await bases.rowsStore()
  const template = await rowTemplate(where.template, (link) =>
    templateAt(call, place, link, rows.of(place.space.root)),
  ).catch(refused)
  const name = judgedForWriting(noteName(maybe(call, 'title') ?? 'Untitled'))
  const path = await freshPath(place, folder, name)
  unlocked(onDisk(place, path), path)
  writableAt(place, onDisk(place, path))
  const question = await asked(call, null, `Make ${shownPath(path)} in ${place.space.name}`)
  if (question) return question
  try {
    const words = rowWords(
      filledTemplate(template, stemOf(nameOf(path)), clockOf(new Date())),
      where.properties,
      properties as Record<string, unknown>,
    )
    return done(await made(place, path, words, null))
  } catch (error) {
    refused(error)
  }
}
export async function editRows(call: Call): Promise<AgentAnswer> {
  const paths = call.args.paths
  const properties = call.args.properties
  if (!Array.isArray(paths) || !paths.length || paths.length > 200 || !paths.every((one) => typeof one === 'string')) {
    throw new Refused('bad_arguments', 'paths is a list of up to 200 note paths')
  }
  if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
    throw new Refused('bad_arguments', 'properties is an object of property names and values')
  }
  const refused: Refusing = (await readerBases()).refused
  const named = await Promise.all(paths.map((path) => writableNote(call, path)))
  const question = await asked(call, null, `Set properties on ${named.length} notes`)
  if (question) return question
  const going = await stopWatch(call)
  const changed: string[] = []
  for (const note of named) {
    going(`changed ${changed.length ? changed.join(', ') : 'none'}`)
    try {
      const wrote = await noteChanged(call, note, (text) => withProperties(text, properties as Record<string, unknown>))
      if (wrote.edits) changed.push(wrote.path)
    } catch (error) {
      refused(error)
    }
  }
  return done({ changed })
}
function answered<T>(ask: () => T, refused: Refusing): T {
  try {
    return ask()
  } catch (error) {
    refused(error)
  }
}
export async function editBase(call: Call): Promise<AgentAnswer> {
  const { place, relative, base } = await baseAt(call)
  const { baseOf, ...bases } = await readerBases()
  const refused: Refusing = bases.refused
  const note = await writing(call, { place, relative })
  answered(() => editedBase(base, call.args.ops), refused)
  const question = await asked(call, null, `Edit ${shownPath(nameOf(relative))} in ${place.space.name}`)
  if (question) return question
  let views: string[] = []
  const wrote = await fileChanged(note, (now) => {
    const next = answered(() => editedBase(baseOf(now, relative), call.args.ops), refused)
    views = next.views.map((view) => view.name)
    return writeBase(next, now)
  })
  if (wrote.before === wrote.after) return done({ path: relative, changed: false })
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge()
  return done({ path: relative, changed: true, views }, sharedSource(place, relative))
}
