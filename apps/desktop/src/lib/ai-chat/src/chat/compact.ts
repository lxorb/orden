import { compactUrl, jsonOf, type SignedIn, sseJson, usageIn } from '../../../ai-providers/src/api'
import { ANTHROPIC_COMPACT_BETA } from './catalogue'
import { whileCompacting } from './compacting'
import { request } from './request'
import { round } from './round'
import { until } from './stopping'
import { type Step, stepsOf, summaryPrompt, summed, textOf } from './transcript'
import type { Api, Compacted, ModelInfo, Thread } from '../../../ai-providers/src/api'
import { compactionSpent, spend } from './usage'
import { responses } from './responses'
import { type Ask, record, text, type ToolDef, type Wire } from './wire'
import { fitSteps, tokensIn, windowOf } from './window'

interface Compacting {
  thread: Thread
  provider: SignedIn
  api: Api
  wire: Wire
  model: ModelInfo
  system: string
  tools: ToolDef[]
  focus?: string | undefined
  steps?: Step[]
}
function askOf(job: Compacting, steps: Step[]): Ask {
  return {
    provider: job.provider,
    model: job.model,
    effort: 'auto',
    fast: false,
    system: job.system,
    tools: job.tools,
    steps,
    web: false,
    perMessage: false,
  }
}
function stepsFor(job: Compacting, api: Api, after: Step[] = []): Step[] {
  const window = windowOf(job.thread.usage.window, job.model.window)
  const most = window - Math.min(8_192, Math.round(window / 8))
  const size = (steps: Step[]) => tokensIn(job.wire.request(askOf(job, [...steps, ...after])).body)
  return [...fitSteps(job.steps ?? stepsOf(job.thread, api, job.model.id), size, most), ...after]
}
export const compactionOf = (job: Compacting, signal: AbortSignal): Promise<Compacted> =>
  whileCompacting(job.thread.id, signal, () => madeBy(job, signal))
async function madeBy(job: Compacting, signal: AbortSignal): Promise<Compacted> {
  if (job.api === 'anthropic' && job.model.compaction) {
    const own = await until(
      signal,
      anthropicCompaction(job, signal).catch(() => null),
    )
    if (own) return own
  }
  if (job.provider.kind === 'openai') {
    const own = await until(
      signal,
      responsesCompaction(job, signal).catch(() => null),
    )
    if (own) return own
  }
  return await ownSummary(job, signal)
}
async function anthropicCompaction(job: Compacting, signal: AbortSignal): Promise<Compacted | null> {
  const { url, body, headers } = job.wire.request(askOf(job, stepsFor(job, 'anthropic')))
  const asked = {
    ...record(body),
    stream: false,
    max_tokens: 8_192,
    compaction: {
      type: 'summarize',
      ...(job.focus?.trim() ? { instructions: summaryPrompt(job.focus) } : {}),
    },
  }
  const betas = [headers['anthropic-beta'], ANTHROPIC_COMPACT_BETA].filter(Boolean).join(',')
  const response = await request(
    job.provider,
    url,
    { body: jsonOf(asked), headers: { ...headers, 'anthropic-beta': betas } },
    signal,
  )
  const answer = record(sseJson(await until(signal, response.text())))
  spend(job.thread, compactionSpent(answer.usage), 'compaction')
  if (answer.stop_reason !== 'compaction') return null
  const content = Array.isArray(answer.content) ? answer.content.map(record) : []
  const block = content.find((one) => one.type === 'compaction')
  if (!block) return null
  return { kind: 'anthropic', provider: job.provider.id, model: job.model.id, summary: text(block.content), block }
}
async function responsesCompaction(job: Compacting, signal: AbortSignal): Promise<Compacted | null> {
  const input = responses.messages(stepsFor(job, 'responses'))
  const response = await request(
    job.provider,
    compactUrl(job.provider),
    {
      body: jsonOf({
        model: job.model.id,
        input,
        ...(job.system ? { instructions: job.system } : {}),
      }),
    },
    signal,
  )
  const { output, usage } = record(sseJson(await until(signal, response.text())))
  spend(job.thread, usageIn('responses', usage), 'compaction')
  if (!Array.isArray(output) || !output.length) return null
  return { kind: 'responses', provider: job.provider.id, model: job.model.id, summary: '', block: output }
}
async function ownSummary(job: Compacting, signal: AbortSignal): Promise<Compacted> {
  const steps = stepsFor(job, job.api, [{ role: 'user', text: summaryPrompt(job.focus), images: [] }])
  const result = await round(
    job.wire,
    askOf(job, steps),
    () => undefined,
    () => undefined,
    (usage) => spend(job.thread, usage, 'compaction'),
    signal,
  )
  return summed(job.model.id, textOf(result.parts))
}
