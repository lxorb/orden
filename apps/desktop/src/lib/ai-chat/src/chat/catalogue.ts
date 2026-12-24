import { isLocal, modelsUrl, NOT_CHAT, type Provider, talkable, sseJson } from '../../../ai-providers/src/api'
import { list, record, text } from '../../../ai-providers/src/api'
import { ordered, SCALE } from './effort'
import { learnt } from './learned'
import { request } from './request'
import { until } from './stopping'
import type { Effort, ModelInfo, SignedIn } from '../../../ai-providers/src/api'

export const ANTHROPIC_COMPACT_BETA = 'compact-2026-09-04'
type Json = Record<string, unknown>
type Kind = Provider['kind']
interface Listing {
  rows: 'data' | 'models'
  read: (row: Json) => (Partial<ModelInfo> & { id: string }) | null
  byName?: boolean
  headers?: Record<string, string>
  page?: (after: string) => string
  next?: (body: Json) => string
}
const MOST_PAGES = 10
const REASONS: readonly Effort[] = ['minimal', 'low', 'medium', 'high']
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
const supported = (tree: unknown, ...path: string[]): boolean =>
  path.reduce((at, key) => record(at[key]), record(tree)).supported === true
const outputOf = (value: unknown): { output?: number } => {
  const output = count(value)
  return output ? { output } : {}
}
function planEfforts(row: Json): Effort[] {
  const listed = row.supported_reasoning_levels ?? row.supported_reasoning_efforts ?? row.reasoning_efforts
  if (!Array.isArray(listed)) return [...SCALE]
  return ordered(listed.map((one) => text(record(one).effort) || text(one)))
}
function geminiEfforts(id: string, thinks: boolean): Effort[] {
  const major = Number(/^gemini-(\d+)/.exec(id)?.[1] ?? 0)
  return thinks && major >= 3 ? ordered(REASONS) : ['auto']
}
const COMPATIBLE: Listing = {
  rows: 'data',
  byName: true,
  read: (row) => ({
    id: text(row.id),
    name: text(row.name),
    window:
      count(row.context_length) ??
      count(record(row.top_provider).context_length) ??
      count(row.max_context_length) ??
      count(row.context_window),
    efforts: list(row.supported_parameters).some((one) => one === 'reasoning' || one === 'reasoning_effort')
      ? ordered(REASONS)
      : ['auto'],
    images: list(record(row.architecture).input_modalities).includes('image'),
  }),
}
const LISTINGS: Partial<Record<Kind, Listing>> = {
  anthropic: {
    rows: 'data',
    headers: { 'anthropic-beta': ANTHROPIC_COMPACT_BETA },
    page: (after) => `?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ''}`,
    next: (body) => (body.has_more === true ? text(body.last_id) : ''),
    read: ({ capabilities: can, ...row }) => ({
      id: text(row.id),
      name: text(row.display_name),
      window: count(row.max_input_tokens),
      efforts: ordered(['low', 'medium', 'high', 'xhigh', 'max'].filter((level) => supported(can, 'effort', level))),
      images: supported(can, 'image_input'),
      fast: supported(can, 'fast_mode') || supported(can, 'speed', 'fast'),
      ...outputOf(row.max_tokens),
      thinking: supported(can, 'thinking', 'types', 'adaptive'),
      compaction: supported(can, 'compaction'),
    }),
  },
  openai: {
    rows: 'data',
    byName: true,
    read: (row) =>
      NOT_CHAT.test(text(row.id)) ? null : { id: text(row.id), efforts: [...SCALE], images: true, fast: true },
  },
  chatgpt: {
    rows: 'models',
    read: (row) =>
      row.visibility !== undefined && row.visibility !== 'list'
        ? null
        : {
            id: text(row.slug) || text(row.id),
            name: text(row.display_name),
            window: count(row.context_window) ?? count(row.max_context_window),
            efforts: planEfforts(row),
            images: !Array.isArray(row.input_modalities) || row.input_modalities.includes('image'),
          },
  },
  gemini: {
    rows: 'models',
    page: (after) => (after ? `&pageToken=${encodeURIComponent(after)}` : ''),
    next: (body) => text(body.nextPageToken),
    read(row) {
      const id = text(row.name).replace(/^models\//, '')
      const talks = list(row.supportedGenerationMethods).includes('generateContent') && talkable('gemini', [id]).length
      if (!talks) return null
      const thinking = row.thinking === true
      const window = count(row.inputTokenLimit)
      const efforts = geminiEfforts(id, thinking)
      const name = text(row.displayName)
      return { id, name, window, efforts, images: true, ...outputOf(row.outputTokenLimit), thinking }
    },
  },
}
export const modelsIn = (kind: Kind, body: unknown): ModelInfo[] => {
  const { rows, read } = LISTINGS[kind] ?? COMPATIBLE
  return list(record(body)[rows]).flatMap((row) => {
    const model = read(record(row))
    if (!model?.id) return []
    return [{ window: null, efforts: [], images: false, fast: false, ...model, name: text(model.name) || model.id }]
  })
}
export function withLearnt(provider: string, model: ModelInfo): ModelInfo {
  const known = learnt(provider, model.id)
  const refused = new Set(known.refused ?? [])
  const efforts = known.reasons === false ? ['auto' as const] : model.efforts.filter((one) => !refused.has(one))
  return { ...model, efforts: ordered(efforts), window: model.window ?? known.window ?? null }
}
export async function catalogue(provider: SignedIn): Promise<ModelInfo[]> {
  const { kind } = provider
  if (isLocal(kind)) return []
  const { signal } = new AbortController()
  const { byName, headers, page, next } = LISTINGS[kind] ?? COMPATIBLE
  const found: ModelInfo[] = []
  let after = ''
  for (let pages = 0; pages < MOST_PAGES; pages++) {
    const url = modelsUrl(provider) + (page?.(after) ?? '')
    const response = await request(provider, url, { method: 'GET', ...(headers ? { headers } : {}) }, signal)
    const body = sseJson(await until(signal, response.text()))
    found.push(...modelsIn(kind, body))
    after = next?.(record(body)) ?? ''
    if (!after) break
  }
  if (byName) found.sort((a, b) => a.id.localeCompare(b.id))
  return found.map((one) => withLearnt(provider.id, one))
}
export function unlisted(provider: Provider, id: string): ModelInfo {
  const keyed = provider.kind === 'openai' || provider.kind === 'chatgpt'
  return withLearnt(provider.id, {
    id,
    name: id,
    window: null,
    efforts: keyed ? [...SCALE] : provider.kind === 'gemini' ? geminiEfforts(id, true) : ['auto'],
    images: provider.kind !== 'compatible',
    fast: false,
  })
}
export function windowIn(said: string): number | null {
  const over = /(\d[\d,]*)\s*tokens?\s*>\s*(\d[\d,]*)/i.exec(said)
  const named = /context (?:length|window)[^\d]{0,40}(\d[\d,]*)/i.exec(said)
  const found = over?.[2] ?? named?.[1]
  return found ? count(Number(found.replace(/,/g, ''))) : null
}
