import { agentArguments } from '../../../agent-protocol/src/api'
import { isDesktop, invoke } from '../../../platform/src/api'
import type { Provider } from '../../../ai-providers/src/api'
import { READER_TABS, rightsKey } from '../../../ai-providers/src/api'
import type { Mode, Thread, ToolOutput } from '../../../ai-providers/src/api'
import { heardTools } from './outside'
import { record, text, type ToolDef } from './wire'

export interface Tools {
  list(provider: Provider, mode: Mode): Promise<Listed>
  call(provider: Provider, mode: Mode, name: string, args: unknown, thread?: Called): Promise<ToolOutput>
  context(provider: Provider, thread?: string): Promise<string>
}
type Called = Pick<Thread, 'id' | 'space' | 'without' | 'only'>
const reachOf = (thread: Called | undefined) => ({
  ...(thread?.without?.length ? { without: thread.without } : {}),
  ...(thread?.only ? { only: thread.only } : {}),
  ...(thread?.space ? { space: thread.space } : {}),
})
interface Listed {
  instructions: string
  tools: ToolDef[]
}
function agentOf(provider: Provider) {
  return { id: rightsKey(provider.id), name: provider.name, readerTabs: READER_TABS }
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
  const content = Array.isArray(result.content) ? result.content.map(record) : []
  const given = record(result._meta)
  const meta = record(given['so.orden.Orden/answer'])
  const said = record(meta.result)
  const approval = meta.status === 'needs_approval' ? text(meta.approval) : ''
  return {
    text: content
      .filter((one) => one.type === 'text')
      .map((one) => text(one.text))
      .join('\n'),
    images: content
      .filter((one) => one.type === 'image')
      .map((one) => ({ mime: text(one.mimeType) || 'image/png', data: text(one.data) })),
    error: result.isError === true,
    ...(approval ? { approval } : {}),
    ...(said.waiting === true && text(said.id) ? { waits: text(said.id) } : {}),
    ...(approval && text(meta.category) ? { category: text(meta.category) } : {}),
    ...(approval && text(meta.site) ? { site: text(meta.site) } : {}),
    ...(approval && text(meta.summary) ? { asks: text(meta.summary) } : {}),
  }
}
export const crateTools: Tools = {
  async list(provider, mode) {
    if (!isDesktop) return { instructions: '', tools: [] }
    const listed = record(await invoke<unknown>('ai_agent_tools', { agent: agentOf(provider), mode }))
    const given = Array.isArray(listed.tools) ? listed.tools : []
    const tools = given.map(toolIn).filter((one): one is ToolDef => one !== null)
    heardTools(tools)
    return { instructions: text(listed.instructions), tools }
  },
  async context(provider, thread) {
    if (!isDesktop) return ''
    const said = await invoke<unknown>('ai_agent_context', {
      agent: agentOf(provider),
      ...(thread ? { thread } : {}),
    })
    return Array.isArray(said)
      ? said
          .map(outputIn)
          .filter((one) => !one.error && one.text)
          .map((one) => one.text)
          .join('\n\n')
      : ''
  },
  async call(provider, mode, name, args, thread) {
    try {
      if (name === 'run_agent' || name === 'agent_result') {
        const checked = await agentArguments(name, record(args))
        if ('refused' in checked) return { text: checked.refused, images: [], error: true }
        const { answerText, helperHere } = await import('../helpers/run')
        const answered = await helperHere(name, checked.args, { thread: thread?.id ?? null, mode, ...reachOf(thread) })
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
        ...(thread ? { thread: thread.id } : {}),
        ...reachOf(thread),
      })
      return outputIn(answered)
    } catch (error) {
      return {
        text: error instanceof Error ? error.message : String(error),
        images: [],
        error: true,
      }
    }
  },
}
