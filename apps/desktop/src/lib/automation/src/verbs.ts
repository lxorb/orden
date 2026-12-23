import {
  appendNote,
  deleteFile,
  moveFile,
  newNote,
  openNote,
  publishNow,
  runCommand,
  searchSpace,
  setProperty,
  syncNow,
  writeFile,
} from './acts'
import {
  countWords,
  listBacklinks,
  listBookmarks,
  listCommands,
  listFiles,
  listLinks,
  listOrphans,
  listTags,
  publishStatus,
  readFile,
  readNoteProperties,
  readOutline,
  syncStatus,
  windowRect,
} from './answers'
import { needPort, runAgentVerb } from '@orden/contracts'
import { AGENT_WINDOW_VERBS, CRATE_ASKS } from '../../agent-protocol/src/api'
import { said as wordsOf, type Road, type Said, yes } from './args'
import { type AgentAnswer, type Caller, holds, READER, refusal } from './caller'

interface Verb {
  takes?: readonly string[]
  oneWordEach?: boolean
  byLink?: 'quiet' | 'back'
  confirms?: boolean
  run: (args: Said, road: Road) => unknown
}
const AGENT_VERBS = new Map(Object.entries(AGENT_WINDOW_VERBS).filter(([, scope]) => __AI__ || scope !== 'agents'))
const VERBS: Record<string, Verb> = {
  open: { takes: ['path'], byLink: 'quiet', run: openNote },
  new: { takes: ['name'], byLink: 'back', run: newNote },
  append: { takes: ['path', 'content'], byLink: 'back', run: appendNote },
  search: { takes: ['query'], byLink: 'quiet', run: searchSpace },
  'commands.run': { takes: ['id'], byLink: 'quiet', run: runCommand },
  'tasks.list': {
    takes: ['filter'],
    run: async (args) => reader().listTasks(unheard(spaceless(args), 'tasks.list', ['filter', 'view'])),
  },
  'tasks.add': { takes: ['text'], byLink: 'back', run: addTask },
  'tasks.done': {
    takes: ['at', 'occurrence'],
    run: async (args) => reader().updateTask({ ...spaceless(args), done: !yes(args, 'undo') }),
  },
  'base.query': { takes: ['path'], run: async (args) => reader().queryBase(args) },
  'files.list': { run: listFiles },
  'files.read': { takes: ['path'], run: readFile },
  'commands.list': { run: listCommands },
  links: { takes: ['path'], run: listLinks },
  backlinks: { takes: ['path'], run: listBacklinks },
  orphans: { run: listOrphans },
  tags: { run: listTags },
  'properties.read': { takes: ['path'], run: readNoteProperties },
  outline: { takes: ['path'], run: readOutline },
  bookmarks: { run: listBookmarks },
  words: { takes: ['path'], run: countWords },
  'sync.status': { run: syncStatus },
  'publish.status': { run: publishStatus },
  window: { run: windowRect },
  'sync.now': { run: syncNow },
  'publish.now': { run: publishNow },
  verbs: { run: () => ({ verbs: verbNames() }) },
  'files.write': { takes: ['path', 'content'], confirms: true, run: writeFile },
  'files.move': { takes: ['path', 'to'], oneWordEach: true, confirms: true, run: moveFile },
  'files.delete': { takes: ['path'], confirms: true, run: deleteFile },
  'properties.set': { takes: ['key', 'value'], confirms: true, run: setProperty },
  eval: { takes: ['code'], confirms: true, run: runEval },
  ...Object.fromEntries(
    (__AI__ ? CRATE_ASKS : []).map((name): [string, Verb] => [
      name,
      { run: (args) => needPort('agents.crate').answer(name, args) },
    ]),
  ),
}
const BY_LINK: Record<string, string> = { command: 'commands.run', 'add-task': 'tasks.add' }
export function verbForAction(action: string): string | null {
  if (Object.values(BY_LINK).includes(action)) return null
  const name = BY_LINK[action] ?? action
  return VERBS[name]?.byLink === undefined ? null : name
}
export function linkHearsFrom(verb: string): boolean {
  return VERBS[verb]?.byLink === 'back'
}
export function isVerb(action: string): boolean {
  return isName(BY_LINK[action] ?? action)
}
const isName = (name: string): boolean => name in VERBS || AGENT_VERBS.has(name)
function verbNames(): string[] {
  return [...new Set([...Object.keys(VERBS), ...AGENT_VERBS.keys()])].sort()
}
export type Plain = { ok: true; value: unknown } | { ok: false; error: string }
export type Answered = Plain | AgentAnswer
export async function dispatch(verb: string, args: Said, rest?: readonly string[], road?: Road): Promise<Plain>
export async function dispatch(
  verb: string,
  args: Said,
  rest: readonly string[],
  road: Road,
  caller: Caller,
  deadline?: AbortSignal,
): Promise<Answered>
export async function dispatch(
  verb: string,
  args: Said,
  rest: readonly string[] = [],
  road: Road = 'here',
  caller: Caller = READER,
  deadline?: AbortSignal,
): Promise<Answered> {
  const [name, words] = twoWords(verb, rest)
  const found = VERBS[name]
  if (AGENT_VERBS.has(name) && (caller.agent !== null || !found)) return agentVerb(name, args, caller, deadline)
  if (!found) return { ok: false, error: `there is no verb called ${name}` }
  if (caller.agent !== null) return refusal('not_granted', `${name} is not a verb an agent may call`)
  const takes = found.takes ?? []
  if (found.oneWordEach === true && words.length > takes.length) {
    return {
      ok: false,
      error: `${name} takes ${takes.join(' and ')}, one word each: quote a path with spaces in it`,
    }
  }
  const said = { ...withPositions(takes, words), ...args }
  if (found.confirms === true && !yes(said, 'yes')) {
    return { ok: false, error: `${name} changes something: say yes to go ahead` }
  }
  try {
    return { ok: true, value: await found.run(said, road) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
async function agentVerb(
  name: string,
  args: Said,
  caller: Caller,
  deadline: AbortSignal | undefined,
): Promise<Answered> {
  const scope = AGENT_VERBS.get(name)
  if (scope && !holds(caller, scope)) {
    return refusal('not_granted', `${name} needs ${scope}, which this agent was not granted`)
  }
  const answer = await runAgentVerb(name, args, caller, deadline)
  if (caller.agent !== null) return answer
  if (answer.status === 'ok') return { ok: true, value: answer.result }
  return { ok: false, error: answer.status === 'error' ? answer.message : answer.summary }
}
const reader = () => needPort('tasks.reader')
function unheard(args: Said, verb: string, names: readonly string[]): Said {
  const found = names.find((name) => name in args)
  if (found !== undefined) throw new Error(`${verb} takes no ${found}`)
  return args
}
async function addTask(args: Said, road: Road): Promise<unknown> {
  if (road !== 'link') return reader().addTask(unheard(spaceless(args), 'tasks.add', ['note', 'under']))
  return reader().addTask({ text: args.text })
}
function spaceless(args: Said): Said {
  return Object.fromEntries(Object.entries(args).filter(([name]) => name !== 'space'))
}
function twoWords(verb: string, rest: readonly string[]): [string, readonly string[]] {
  const [next, ...after] = rest
  if (isName(verb) || next === undefined) return [verb, rest]
  return isName(`${verb}.${next}`) ? [`${verb}.${next}`, after] : [verb, rest]
}
function withPositions(takes: readonly string[], rest: readonly string[]): Said {
  const out: Said = {}
  for (const [at, name] of takes.entries()) {
    if (at >= rest.length) break
    out[name] = at === takes.length - 1 ? rest.slice(at).join(' ') : rest[at]
  }
  return out
}
async function runEval(args: Said): Promise<unknown> {
  const code = wordsOf(args, 'code')
  if (!code) throw new Error('say what to run')
  const { evaluate } = await import('./eval')
  return evaluate(code)
}
