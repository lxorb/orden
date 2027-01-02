import { settingsWindow, unawaited } from '@orden/contracts'
import { effortNamed } from '../chat/effort'
import { localCli, noMoreThan, present } from '../../../ai-providers/src/api'
import type { Mode, Provider, ProviderKind, Thread } from '../../../ai-providers/src/api'
import { sign, doctor, status, usage } from './account'
import { catchup, NO_ANSWER, reply } from './chats'
import { autocompact, copy, exportThread, listJobs, recap } from './conversation'
import { found, fromOthers } from './found'
import { batch, fork, research, subtask } from './helpers'
import { expand, type NoteCommand } from './notes'
import { goal, loop } from './running'
import { agents, mention, outputStyle, skills } from './space'
import { planPrompt, showTasks } from './todos'
import type { CommandContext, Panel, PanelCommand, Way } from './types'
import { explainPrompt, reviewPrompt, rewrite, summarizePrompt } from './words'
import { message } from '../../../ui-kit/src/api'
import { wholeIn } from '../store/whole.svelte'

interface Asked extends CommandContext {
  here: () => Thread
}
type Run = (asked: Asked) => unknown
interface Row {
  name: string
  args: string
  synonyms: string[]
  description: string
  run: Run
}
function row(usage: string, synonyms: string[], description: string, run: Run): Row {
  const [name = '', ...args] = usage.split(' ')
  return { name, args: args.join(' '), synonyms, description, run }
}
const reviewing = () => import('../review/index')
function onOff(args: string): boolean | undefined {
  const word = args.trim().toLowerCase()
  return word === 'on' ? true : word === 'off' ? false : undefined
}
const inThread =
  (run: (panel: Panel, thread: Thread, args: string) => unknown): Run =>
  ({ panel, here, args }) =>
    run(panel, here(), args)
const withWords =
  (run: (panel: Panel, thread: Thread, args: string) => unknown): Run =>
  async ({ panel, here, args }) => {
    const thread = here()
    if (args) await run(panel, thread, args)
  }
const inMode =
  (mode: Mode): Run =>
  ({ args, panel }) => {
    panel.setMode(mode)
    if (args) panel.send(args)
  }
const asking =
  (prompt: (args: string) => string, once?: Way): Run =>
  ({ args, panel, here }) =>
    panel.send(prompt(args), here(), once)
const telling = (words: (provider: Provider | null, thread: Thread) => Promise<string>): Run =>
  inThread(async (panel, thread) => panel.line(thread, await words(panel.provider, thread)))
const signing =
  (out: boolean): Run =>
  async ({ panel, here }) => {
    const thread = here()
    const trouble = await sign(panel.provider, out)
    if (trouble) panel.line(thread, trouble)
  }
const settings = (page: Parameters<ReturnType<typeof settingsWindow>['show']>[0]) => () => settingsWindow().show(page)
async function named({ panel, thread, here }: Asked): Promise<void> {
  if (thread?.turns.length) await panel.rename((await recap(here())) || undefined, thread.id)
}
const ROWS: readonly Row[] = [
  row('new [name]', ['clear', 'reset'], 'New thread', async ({ args, panel }) => {
    panel.newThread()
    if (args) await panel.rename(args)
  }),
  row('resume [name]', ['continue', 'history'], 'Open a past thread', ({ args, panel }) => panel.showThreads(args)),
  row('rename [name]', ['title'], 'Rename the thread', (asked) =>
    asked.args || !asked.thread?.turns.length ? asked.panel.rename(asked.args || undefined) : named(asked),
  ),
  row('recap', [], 'One line about the thread', named),
  row('branch [name]', [], 'Branch from here', ({ args, panel }) => panel.branch(args || undefined)),
  row('fork [prompt]', [], 'Copy it into the background', ({ args, thread, panel }) => {
    if (thread) fork(panel, thread, args)
  }),
  row('rewind', ['undo', 'checkpoint'], 'Go back to a message', async ({ thread, panel }) =>
    (await reviewing()).openRewind(thread, panel),
  ),
  row('compact [focus]', [], 'Summarize the older turns', ({ args, panel }) => panel.compact(args || undefined)),
  row('autocompact [auto|<tokens>|off]', [], 'When it compacts', inThread(autocompact)),
  row('context [all]', [], 'What fills the window', ({ panel }) => panel.openContext()),
  row('btw [question]', ['side'], 'A side chat beside this one', async ({ args, here }) => {
    const { side } = await import('../quick.svelte')
    side.aside(here())
    if (args && side.open) unawaited(side.askBeside(args))
  }),
  row('copy [n]', [], 'Copy an answer', ({ args, thread }) => thread && copy(thread, args)),
  row('export [note]', ['save'], 'Save as a note', ({ args, thread, panel }) =>
    thread ? exportThread(panel, thread, args) : panel.exportThread(),
  ),
  row('archive', [], 'Archive the thread', ({ panel }) => panel.archive()),
  row('delete', [], 'Delete the thread', ({ panel }) => panel.remove()),
  row('stop', [], 'Stop everything it runs', ({ panel }) => panel.stop()),
  row('jobs', ['ps', 'bashes'], 'Background work', inThread(listJobs)),
  row('focus', [], 'Fold tools and thinking', ({ panel }) => panel.toggleFolded()),
  row('help', [], 'Commands and keys', ({ panel }) => (panel.text = '/')),
  row('model [name]', ['models'], 'Choose the model', ({ args, panel }) => {
    if (!args || !panel.modelNamed(args)) panel.openModels()
  }),
  row('effort [level|auto]', ['reasoning', 'think'], 'How hard it thinks', ({ args, panel }) =>
    panel.setEffort(effortNamed(args) ?? 'next'),
  ),
  row('fast [on|off]', [], 'The faster tier', ({ args, panel }) => panel.setFast(onOff(args))),
  row('output-style [style]', ['personality', 'style'], 'How answers read', inThread(outputStyle)),
  row('approve [task]', ['ask'], 'Approve mode', inMode('approve')),
  row('auto [task]', ['agent'], 'Auto mode', inMode('auto')),
  row('full [task]', ['yolo', 'bypass'], 'Full permissions', inMode('full')),
  row('agents [name]', ['subagents'], 'Agent profile', inThread(agents)),
  row('permissions', ['approvals', 'allowed-tools'], 'What the agent may do', settings('agents')),
  row('goal [condition|pause|resume|clear]', [], 'Work toward a goal', inThread(goal)),
  row('loop [interval] [prompt]', ['proactive'], 'Run again and again', inThread(loop)),
  row('subtask <task>', [], 'A helper in the background', withWords(subtask)),
  row('bg [prompt]', ['background'], 'Send, and start another', ({ args, panel }) => {
    if (args) panel.send(args)
    panel.newThread()
  }),
  row('batch <instruction>', [], 'One instruction over many notes', withWords(batch)),
  row('deep-research <question>', ['research'], 'A cited report', withWords(research)),
  row('mention <thing>', ['add', 'attach'], 'Attach something', mention),
  row('add-space <space>', ['add-dir'], 'Reach another space', mention),
  row('skills [name]', ['commands', 'prompts'], 'Your own commands', skills),
  row('mcp', ['tools'], 'Tools', settings('agents')),
  row('shorter', [], 'Shorter', () => rewrite('shorter')),
  row('longer', [], 'Longer', () => rewrite('longer')),
  row('fix', ['grammar'], 'Fix grammar', () => rewrite('grammar')),
  row('translate [language]', [], 'Translate', ({ args }) => rewrite('translate', args)),
  row('explain', [], 'Explain', asking(explainPrompt)),
  row('summarize [note]', [], 'Summarize', asking(summarizePrompt, { mode: 'auto' })),
  row('review [note|changes]', ['code-review'], 'Review', asking(reviewPrompt, { mode: 'auto' })),
  row('diff', ['changes'], 'What it changed', async ({ thread }) => (await reviewing()).listChanges(thread)),
  row('tasks', [], 'To-dos', inThread(showTasks)),
  row('today [wishes]', ['plan-day'], 'Plan my day', asking(planPrompt, { mode: 'auto' })),
  row('catchup [chat]', [], 'What I missed in chats', inThread(catchup)),
  row('reply [wishes]', [], 'A reply for this chat', inThread(reply)),
  row('status', [], 'Status', telling(status)),
  row('usage', ['cost', 'stats', 'rate-limit-options'], 'Usage', inThread(usage)),
  row('login', [], 'Sign in', signing(false)),
  row('logout', [], 'Sign out', signing(true)),
  row('doctor', ['checkup', 'debug-config'], 'Check the setup', telling(doctor)),
  row('config', ['settings'], 'Settings', settings('ai')),
  row('keybindings', ['keymap'], 'Shortcuts', settings('shortcuts')),
  row('theme', [], 'Switch theme', async () => (await import('../../../theme-looks/src/api')).pickTheme()),
  row('voice [on|off]', [], 'Dictate', ({ args, panel }) => panel.voice(onOff(args))),
]
const TAKEN = new Set(ROWS.flatMap((one) => [one.name, ...one.synonyms]))
const FAST: readonly ProviderKind[] = ['anthropic', 'openai', 'codex']
const threadOf = ({ thread }: CommandContext, panel: Panel): Thread => thread ?? panel.ensure()
const noteRow = (note: NoteCommand, panel: Panel): PanelCommand => ({
  name: note.name,
  synonyms: [],
  ...present({ args: note.arguments.map((one) => `<${one}>`).join(' '), description: note.description }),
  source: note.path,
  available: () => true,
  run: async (context) => {
    const thread = threadOf(context, panel)
    const theirs = note.mode ? await fromOthers(note.path) : false
    const mode = note.mode && theirs ? noMoreThan(note.mode, thread.mode) : note.mode
    const once = present({ model: note.model, effort: note.effort, mode })
    panel.send(expand(note, context.args), thread, Object.keys(once).length ? once : undefined)
  },
})
export function commands(panel: Panel): readonly PanelCommand[] {
  return ROWS.map(({ name, synonyms, args, description, run }): PanelCommand => ({
    name,
    synonyms,
    ...present({ args }),
    description,
    source: 'orden',
    available: (kind) => name !== 'fast' || FAST.includes(kind) || 'No faster tier here',
    async run(context) {
      const ends: (() => void)[] = []
      const here = () => {
        const thread = threadOf(context, panel)
        ends.push(panel.commandedIn(thread))
        return thread
      }
      try {
        await run({ ...context, panel, here })
      } catch (error) {
        panel.line(here(), message(error, NO_ANSWER))
      } finally {
        for (const end of ends) end()
      }
    },
  }))
}
export async function ownCommands(panel: Panel, root: string | null): Promise<readonly PanelCommand[]> {
  const { provider } = panel
  const [notes, setup] = await Promise.all([
    found(root),
    provider?.kind === 'claude-code' ? setupIn(provider.id, root).catch(() => []) : [],
  ])
  const own = notes.filter((one) => one.kind === 'command' && !TAKEN.has(one.name))
  const taken = new Set([...TAKEN, ...own.map((one) => one.name)])
  return [
    ...own.map((one) => noteRow(one, panel)),
    ...setup.filter((one) => !taken.has(one.name)).map((one) => setupRow(one, panel)),
  ]
}
async function setupIn(account: string, root: string | null) {
  const whole = await wholeIn(root)
  return whole ? localCli.setupCommands(account, whole) : []
}
const setupRow = (
  { name, args, description }: Awaited<ReturnType<typeof setupIn>>[number],
  panel: Panel,
): PanelCommand => ({
  name,
  synonyms: [],
  ...present({ args, description }),
  source: 'claude-code',
  available: () => true,
  run: (context) => panel.send(`/${name} ${context.args}`.trim(), threadOf(context, panel), { command: true }),
})
