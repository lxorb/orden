import {
  ai,
  type Effort,
  type ModelInfo,
  type Move,
  movedKeys,
  type Provider,
  type Thread,
} from '../../../ai-providers/src/api'
import { without } from '../../../platform/src/api'
import { unlisted } from '../chat/catalogue'
import { nextEffort, within } from '../chat/effort'
import { until } from '../chat/stopping'
import { chosenIn } from '../chat/thread-file'
import { putFields } from '../chat/threads'
import { answeredBy } from '../chat/transcript'
import { noUsage } from '../chat/usage'
import { modelNamed } from '../helpers/route'
import { effortFor, forgetModel, modelFor, rememberEffort, rememberModel } from './prefs'
import { engineOf } from './setup'

type Of = Pick<Thread, 'provider' | 'model'>
export const providerForNew = (): Provider | null => ai.providerFor('ask')
export const providerOf = (one: Pick<Of, 'provider'> | null): Provider | null =>
  (one && ai.provider(one.provider)) ?? providerForNew()
export const writerIn = (thread: Pick<Thread, 'turns'>): string => providerOf(answeredBy(thread))?.name ?? 'AI'

export class Models {
  by = $state.raw<Record<string, ModelInfo[]>>({})
  private asking: Readonly<Partial<Record<string, Promise<ModelInfo[]>>>> = {}
  listed({ provider, model }: Of): ModelInfo | undefined {
    return this.by[provider]?.find((one) => one.id === model)
  }
  of(one: Of): ModelInfo | null {
    const provider = providerOf(one)
    return provider && (this.listed({ provider: provider.id, model: one.model }) ?? unlisted(provider, one.model))
  }
  named(provider: string, name: string): ModelInfo | undefined {
    return modelNamed(name, [this.by[provider] ?? []])?.model
  }
  async meant(provider: Provider, name: string): Promise<string | undefined> {
    const listed = await this.load(provider)
    return listed.length ? this.named(provider.id, name)?.id : name
  }
  async load(provider: Provider): Promise<ModelInfo[]> {
    const { id, kind } = provider
    const held = this.by[id]
    if (held) return held
    const asked =
      this.asking[id] ??
      engineOf(kind)
        .then((engine) => engine.models(provider))
        .catch(() => [])
    this.asking = { ...this.asking, [id]: asked }
    const list = await asked
    if (this.asking[id] !== asked) return list
    if (list.length) this.by = { ...this.by, [id]: list }
    else this.asking = without(this.asking, id)
    return list
  }
  moved(moves: readonly Move[]): void {
    for (const one of moves) this.asking = without(this.asking, one.from)
    this.by = movedKeys(this.by, moves)
  }
  choose(thread: Thread, to: Of): void {
    const { provider, model } = to
    rememberModel(provider, model)
    const info = this.listed(to)
    const effort = within(effortFor(provider, model), info?.efforts ?? ['auto'])
    putFields(thread, { provider, model, effort, ...(info?.fast ? {} : { fast: null }) })
  }
  counted(thread: Thread, was: Of): void {
    const info = this.listed(thread)
    if (thread.provider !== was.provider) thread.usage = noUsage(info?.window ?? null)
    else if (info && thread.model !== was.model) thread.usage = { ...thread.usage, window: info.window }
  }
  async replaceGone(thread: Thread, provider: Provider, signal: AbortSignal): Promise<void> {
    const known = await until(signal, this.load(provider)).catch(() => [])
    if (known.some((one) => one.id === thread.model)) return
    if (known.length && !known.some((one) => one.id === modelFor(provider))) forgetModel(provider.id)
    const usual = modelFor(provider)
    const model = known.find((one) => one.id === usual) ?? known[0]
    if (!model) return
    const { own } = thread
    const now = { model: model.id, effort: within(effortFor(provider.id, model.id), model.efforts) }
    if (own?.provider === thread.provider && own.model === thread.model) Object.assign(own, now)
    Object.assign(thread, now)
    thread.usage = { ...thread.usage, window: model.window ?? null }
  }
  setEffort(thread: Thread, effort: Effort | 'next'): boolean {
    const now = chosenIn(thread)
    const model = this.of(now)
    if (!model) return false
    const level = effort === 'next' ? nextEffort(now.effort, model.efforts) : within(effort, model.efforts)
    putFields(thread, { effort: level })
    rememberEffort(now.provider, now.model, level)
    return true
  }
}
