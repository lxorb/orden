import { agentArguments } from '../../../agent-protocol/src/api'
import { isDesktop, invoke } from '../../../platform/src/api'
import type { Provider } from '../../../ai-providers/src/api'
import { list, present, rightsKey } from '../../../ai-providers/src/api'
import type { Mode, Thread, ToolOutput } from '../../../ai-providers/src/api'
import { heardTools } from './outside'
import { reachOf } from './reach'
import { errorText } from './transcript'
import { record, text, type ToolDef } from './wire'

export interface Tools {
  list(provider: Provider, mode: Mode): Promise<Listed>
  call(provider: Provider, mode: Mode, name: string, args: unknown, thread: Called): Promise<ToolOutput>
  context(provider: Provider, thread: string): Promise<string>
}
type Called = Pick<Thread, 'id' | 'space' | 'without' | 'only'>
interface Listed {
  instructions: string
  tools: ToolDef[]
}
function agentOf(provider: Provider) {
  return { id: rightsKey(provider.id), name: provider.name }
}
function toolIn(value: unknown): ToolDef | null {
  const row = record(value)
  const name = text(row.name)
  if (!name) return null
  return {
    name,
    description: text(row.description),
    inputSchema: row.inputSchema ?? { type: 'object' },
    ...(row.annotations ? { annotations: record(row.annotations) } : {}),
  }
}
export function outputIn(value: unknown): ToolOutput {
  const result = record(value)
  const content = list(result.content).map(record)
  const given = record(result._meta)
  const meta = record(given['so.orden.Orden/answer'])
  const said = record(meta.result)
  const approval = meta.status === 'needs_approval' ? text(meta.approval) : ''
  const about = { approval, category: text(meta.category), site: text(meta.site), asks: text(meta.summary) }
  return {
    text: content.flatMap((one) => (one.type === 'text' ? [text(one.text)] : [])).join('\n'),
    images: content
      .filter((one) => one.type === 'image')
      .map((one) => ({ mime: text(one.mimeType) || 'image/png', data: text(one.data) })),
    error: result.isError === true,
    ...present({ waits: said.waiting === true && text(said.id), ...(approval ? about : {}) }),
  }
}
const refused = (text: string): ToolOutput => ({ text, images: [], error: true })
export const crateTools: Tools = {
  async list(provider, mode) {
    if (!isDesktop) return { instructions: '', tools: [] }
    const listed = record(await invoke<unknown>('ai_agent_tools', { agent: agentOf(provider), mode }))
    const tools = list(listed.tools)
      .map(toolIn)
      .filter((one): one is ToolDef => one !== null)
    heardTools(tools)
    return { instructions: text(listed.instructions), tools }
  },
  async context(provider, thread) {
    if (!isDesktop) return ''
    const said = await invoke<unknown>('ai_agent_context', { agent: agentOf(provider), thread })
    const heard = list(said).map(outputIn)
    return heard.flatMap((one) => (one.error || !one.text ? [] : [one.text])).join('\n\n')
  },
  async call(provider, mode, name, args, thread) {
    try {
      if (name === 'run_agent' || name === 'agent_result') {
        const checked = agentArguments(name, record(args))
        if ('refused' in checked) return refused(checked.refused)
        const { answerText, helperHere } = await import('../helpers/run')
        const answered = await helperHere(name, checked.args, { thread: thread.id, mode, ...reachOf(thread) })
        return {
          text: answerText(answered),
          images: [],
          error: 'refused' in answered,
          ...('agent' in answered ? { agent: answered.agent } : {}),
        }
      }
      const answered = await invoke<unknown>('ai_agent_call', {
        agent: agentOf(provider),
        mode,
        tool: name,
        args: typeof args === 'object' && args !== null ? args : {},
        thread: thread.id,
        ...reachOf(thread),
      })
      return outputIn(answered)
    } catch (error) {
      return refused(errorText(error))
    }
  },
}
