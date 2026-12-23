import { settingsWindow } from '@orden/contracts'
import { isEffort } from '../chat/effort'
import { type Effort, type Thread, noMoreThan } from '../../../ai-providers/src/api'
import { sign, doctor, status, usage } from './account'
import { availability } from './available'
import { catchup, reply } from './chats'
import { autocompact, copy, exportThread, listJobs, recap } from './conversation'
import { foundNow, fromOthers } from './found'
import { batch, fork, research, subtask } from './helpers'
import { type Host, hostOf, sendHere } from './host'
import { expand, type NoteCommand } from './notes'
import { goal, loop } from './running'
import { agents, mention, outputStyle, skills } from './space'
import { ROWS, takenNames } from './table'
import { tasks } from './tasks.svelte'
import { planDay, showTasks } from './todos'
import type { CommandContext, Panel, PanelCommand } from './types'
import { explain, review, rewrite, summarize } from './words'
import { message } from '../../../ui-kit/src/api'

interface ReviewCommands {
  rewind(context: CommandContext): void | Promise<void>
  changes(context: CommandContext): void | Promise<void>
}
const REVIEW = import.meta.glob<ReviewCommands>('../review/commands.ts')
const loadReview = Object.values(REVIEW)[0]
async function reviewCommand(which: keyof ReviewCommands, context: CommandContext): Promise<void> {
  if (loadReview) await (await loadReview())[which](context)
}
function threadOf(context: CommandContext): Thread {
  return context.thread ?? context.panel.ensure()
}
async function report(host: Host, context: CommandContext, said: Promise<string>): Promise<void> {
  const thread = threadOf(context)
  const words = await said
  host.line(thread, words)
}
export function effortIn(args: string): Effort | 'next' {
  const word = args.trim().toLowerCase()
  if (word === 'extra' || word === 'x-high') return 'xhigh'
  if (word === 'none') return 'off'
  return isEffort(word) ? word : 'next'
}
function onOff(args: string): boolean | undefined {
  const word = args.trim().toLowerCase()
  return word === 'on' ? true : word === 'off' ? false : undefined
}
type Run = (context: CommandContext, host: Host) => void | Promise<void>
const RUNS: Record<string, Run> = {
  new: async ({ args, panel }) => {
    panel.newThread()
    if (args) await panel.rename(args)
  },
  resume: ({ args, panel }) => panel.showThreads(args),
  rename: async ({ args, thread, panel }, host) => {
    if (args || !thread?.turns.length) await panel.rename(args || undefined)
    else await panel.rename((await recap(host, thread)) || undefined, thread.id)
  },
  recap: async ({ thread, panel }, host) => {
    if (thread?.turns.length) await panel.rename((await recap(host, thread)) || undefined, thread.id)
  },
  branch: ({ args, panel }) => panel.branch(args || undefined),
  fork: ({ args, thread }, host) => {
    if (thread) fork(host, thread, args)
  },
  rewind: (context) => reviewCommand('rewind', context),
  compact: ({ args, panel }) => panel.compact(args || undefined),
  autocompact: (context, host) => autocompact(host, threadOf(context), context.args),
  context: ({ panel }) => panel.openContext(),
  btw: async ({ args, thread, panel }) => {
    const { side } = await import('../quick.svelte')
    side.aside(thread ?? panel.ensure())
    if (args && side.open) {
      side.question = args
      await side.ask()
    }
  },
  copy: async ({ args, thread }) => {
    if (thread) await copy(thread, args)
  },
  export: async ({ args, thread, panel }) => {
    if (thread) await exportThread(panel, thread, args)
    else await panel.exportThread()
  },
  archive: ({ panel }) => panel.archive(),
  delete: ({ panel }) => panel.remove(),
  stop: ({ thread, panel }) => {
    panel.stop()
    if (thread) tasks.stop(thread.id)
  },
  jobs: (context, host) => listJobs(host, threadOf(context)),
  focus: ({ panel }) => panel.toggleFolded(),
  help: ({ panel }) => {
    panel.text = '/'
  },
  model: ({ args, panel }) => {
    if (!args || !panel.modelNamed(args)) panel.openModels()
  },
  effort: ({ args, panel }) => panel.setEffort(effortIn(args)),
  fast: ({ args, panel }) => panel.setFast(onOff(args)),
  'output-style': (context, host) => outputStyle(host, threadOf(context), context.args),
  approve: ({ args, panel }) => {
    panel.setMode('approve')
    if (args) panel.send(args)
  },
  plan: ({ args, panel }) => {
    panel.setMode('plan')
    if (args) panel.send(args)
  },
  auto: ({ args, panel }) => {
    panel.setMode('auto')
    if (args) panel.send(args)
  },
  full: ({ args, panel }) => {
    panel.setMode('full')
    if (args) panel.send(args)
  },
  agents: (context, host) => agents(host, threadOf(context), context.args),
  permissions: () => settingsWindow().show('agents'),
  goal: (context, host) => goal(host, threadOf(context), context.args),
  loop: (context, host) => loop(host, threadOf(context), context.args),
  subtask: async (context, host) => {
    const thread = threadOf(context)
    if (context.args) await subtask(host, thread, context.args)
  },
  bg: ({ args, panel }) => {
    if (args) panel.send(args)
    panel.newThread()
  },
  batch: async (context, host) => {
    const thread = threadOf(context)
    if (context.args) await batch(host, thread, context.args)
  },
  'deep-research': async (context, host) => {
    const thread = threadOf(context)
    if (context.args) await research(host, thread, context.args)
  },
  mention: ({ args }, host) => mention(host, args),
  'add-space': ({ args }, host) => mention(host, args),
  skills: ({ args, thread }, host) => skills(host, thread, args),
  mcp: () => settingsWindow().show('agents'),
  shorter: () => void rewrite('shorter'),
  longer: () => void rewrite('longer'),
  fix: () => void rewrite('grammar'),
  translate: ({ args }) => void rewrite('translate', args),
  explain: ({ thread }, host) => explain(host, thread),
  summarize: ({ args, thread }, host) => summarize(host, thread, args),
  review: ({ args, thread }, host) => review(host, thread, args),
  diff: (context) => reviewCommand('changes', context),
  tasks: (context, host) => showTasks(host, threadOf(context), context.args),
  today: ({ args, thread }, host) => planDay(host, thread, args),
  catchup: (context, host) => catchup(host, threadOf(context), context.args),
  reply: (context, host) => reply(host, threadOf(context), context.args),
  status: (context, host) => report(host, context, status(context.thread, host.panel.provider)),
  usage: (context, host) => report(host, context, usage(context.thread, host.panel.provider)),
  login: (_context, host) => sign(host.panel.provider, false),
  logout: (_context, host) => sign(host.panel.provider, true),
  doctor: (context, host) => report(host, context, doctor(host.panel.provider)),
  config: () => settingsWindow().show('ai'),
  keybindings: () => settingsWindow().show('shortcuts'),
  theme: async () => (await import('../../../theme-looks/src/api')).pickTheme(),
  vim: async () => {
    const { modes } = await import('../../../modes/src/api')
    modes.toggle('vim')
  },
  voice: ({ args, panel }) => panel.voice(onOff(args)),
}
async function guarded(host: Host, context: CommandContext, run: Run | undefined): Promise<void> {
  try {
    await run?.(context, host)
  } catch (error) {
    if (context.thread) host.line(context.thread, message(error, 'The model did not answer.'))
  }
}
function noteRow(note: NoteCommand, host: Host): PanelCommand {
  const onceIn = async (thread: Thread | null) => {
    const held = () => (thread ?? host.panel.ensure()).mode
    const theirs = note.mode ? await fromOthers(note.path) : false
    const mode = note.mode && theirs ? noMoreThan(note.mode, held()) : note.mode
    return {
      ...(note.model ? { model: note.model } : {}),
      ...(note.effort ? { effort: note.effort } : {}),
      ...(mode ? { mode } : {}),
    }
  }
  return {
    name: note.name,
    synonyms: [],
    ...(note.arguments.length ? { args: note.arguments.map((one) => `<${one}>`).join(' ') } : {}),
    ...(note.description ? { description: note.description } : {}),
    source: note.path,
    available: () => true,
    run: async ({ args, thread }) => {
      const once = await onceIn(thread)
      sendHere(host, thread, expand(note, args), Object.keys(once).length ? once : undefined)
    },
  }
}
export function commands(panel: Panel): readonly PanelCommand[] {
  const host = hostOf(panel)
  const ready = { review: !!loadReview }
  const builtIn = ROWS.map((row): PanelCommand => ({
    name: row.name,
    synonyms: [...row.synonyms],
    ...(row.args ? { args: row.args } : {}),
    description: row.description,
    source: 'orden',
    available: (kind) => availability(row.name, kind, ready),
    run: (context) => guarded(host, context, RUNS[row.name]),
  }))
  const taken = takenNames()
  const own = foundNow()
    .filter((one) => one.kind === 'command' && !taken.has(one.name))
    .map((one) => noteRow(one, host))
  return [...builtIn, ...own]
}
