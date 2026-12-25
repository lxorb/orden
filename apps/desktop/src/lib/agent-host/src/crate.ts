import { portOf, webPages } from '@orden/contracts'
import { READER, said, type Said } from '../../automation/src/api'
import { CRATE_ASKS, type CrateAsk, type StoreSaid } from '../../agent-protocol/src/api'
import { workingPath } from '../../web-backend/src/api'
import { placeFor } from '../../reader-verbs/src/api'
import { protection } from '../../protect/src/api'
import { lendTab, readerTabs } from './tabs'

async function storeFor(args: Said): Promise<StoreSaid> {
  const place = placeFor({ caller: READER }, said(args, 'space'))
  const lending = portOf('web.lending')
  return { space: place.space.name, store: lending.ok ? await lending.value.readerStore() : null }
}
async function markdown(args: Said): Promise<string> {
  const html = typeof args.html === 'string' ? args.html : ''
  if (!html.trim()) return ''
  const url = said(args, 'url') ?? ''
  const [read, { htmlToMarkdown }] = await Promise.all([
    webPages().articleOf({ url, title: '', html }),
    import('@orden/markdown/from-html'),
  ])
  return read.trim() ? htmlToMarkdown(read).trim() : ''
}
const words = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((one) => typeof one === 'string') ? value : null
async function programFree(args: Said): Promise<boolean> {
  const program = said(args, 'program')
  const given = words(args.args)
  const programs = words(args.programs)
  const cwd = said(args, 'cwd')
  const judge = portOf('terminal.judge')
  if (!program || !given || !programs || !cwd || !judge.ok) return false
  return judge.value.runsFree(program, given, programs, cwd).catch(() => false)
}
const ANSWERS: Record<CrateAsk, (args: Said) => unknown> = {
  'agent.reader_tabs': readerTabs,
  'agent.lend': (args) => lendTab(said(args, 'tab') ?? ''),
  'agent.store_for': storeFor,
  'agent.markdown': markdown,
  'agent.may_hand': (args) => {
    const path = said(args, 'path')
    return path !== null && protection.agentsMay(path)
  },
  'agent.program_free': programFree,
  'agent.file': (args) =>
    import('./file-shown').then((one) => one.fileShown(said(args, 'path') ?? '', Number(args.held))),
  'agent.working_folder': (args) => {
    const path = said(args, 'path')
    return path === null ? null : workingPath(path)
  },
}
export function answerTheCrate(name: string, args: Said): unknown {
  const asked = CRATE_ASKS.find((one) => one === name)
  if (!asked) throw new Error(`there is no verb called ${name}`)
  return ANSWERS[asked](args)
}
