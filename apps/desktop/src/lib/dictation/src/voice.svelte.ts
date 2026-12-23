import { account } from '../../accounts/src/api'
import { message } from '../../ui-kit/src/api'
import { sayNotice, unawaited } from '@orden/contracts'
import { engines, showsDictateButton as offersButton } from './engines.svelte'
import type { Hooks, Kept, Listening } from './listening'
import type { Field } from './spot'

type Hearing = 'idle' | 'opening' | 'listening' | 'finishing'
export interface Dictates {
  field: () => Field | undefined
  words?: () => readonly string[]
  trouble?: (said: string) => void
}
class Voice {
  state = $state<Hearing>('idle')
  level = $state(0)
  owner = $state.raw<Dictates | null>(null)
  asking = $state.raw<Dictates | null>(null)
  failed = $state.raw<Kept | null>(null)
  private running: Listening | null = null
  private session: object | null = null
  private settling: Promise<void> | null = null
  private finishWhenOpen = false
  of(owner: Dictates): Hearing {
    return this.owner === owner ? this.state : 'idle'
  }
  async start(owner: Dictates): Promise<void> {
    if (this.owner === owner && this.state !== 'idle') return
    if (this.state !== 'idle') {
      await this.finish()
      if (this.failed) return
    }
    const engine = engines.now()
    if (!engine) {
      this.asking = owner
      return
    }
    const field = owner.field()
    if (!field) return
    const session = {}
    this.asking = null
    this.owner = owner
    this.session = session
    this.finishWhenOpen = false
    const words = owner.words?.() ?? []
    const { failed } = this
    if (failed) {
      this.failed = null
      owner.trouble?.('')
      const finish = () => failed.again(field, engine, words)
      return this.settle(owner, { finish, cancel: () => failed.cancel(), kept: failed })
    }
    this.state = 'opening'
    const hooks: Hooks = {
      level: (level) => {
        if (this.session === session) this.level = level
      },
      full: () => {
        if (this.session === session) void this.finish()
      },
      ended: () => {
        if (this.session === session) this.reset()
      },
      trouble: (said) => this.say(owner, said),
    }
    try {
      const running =
        engine === 'device'
          ? await (await import('./device')).listenOnDevice(field, hooks)
          : await (await import('./listening')).listen(field, engine, words, hooks)
      if (!this.stillOpening(session)) {
        running.cancel()
        return
      }
      this.running = running
      this.state = 'listening'
      if (this.finishAsked()) unawaited(this.finish())
    } catch (error) {
      if (this.session === session) this.reset()
      this.say(owner, message(error, 'That microphone could not be opened.'))
    }
  }
  finish(): Promise<void> {
    if (this.state === 'opening') {
      this.finishWhenOpen = true
      return Promise.resolve()
    }
    if (this.state !== 'listening' || !this.running || !this.owner) return this.settling ?? Promise.resolve()
    return this.settle(this.owner, this.running)
  }
  private settle(owner: Dictates, running: Listening): Promise<void> {
    const { session } = this
    this.running = running
    this.state = 'finishing'
    this.level = 0
    this.settling = running
      .finish()
      .catch((error: unknown) => {
        if (this.session !== session) return
        this.failed = running.kept ?? null
        this.say(owner, message(error, 'That recording could not be turned into words.'))
      })
      .finally(() => {
        if (this.session === session) this.reset()
      })
    return this.settling
  }
  cancel(): void {
    this.running?.cancel()
    this.reset()
  }
  gone(owner: Dictates): void {
    if (this.owner !== owner) return
    const kept = this.state === 'finishing' ? this.running?.kept : undefined
    if (!kept) {
      this.cancel()
      return
    }
    kept.leave()
    this.failed = kept
    this.reset()
  }
  discard(): void {
    this.failed?.leave()
    this.failed = null
  }
  toggle(owner: Dictates): Promise<void> {
    return this.of(owner) === 'idle' ? this.start(owner) : this.finish()
  }
  private stillOpening(session: object): boolean {
    return this.session === session && this.state === 'opening'
  }
  private finishAsked(): boolean {
    return this.finishWhenOpen
  }
  private reset(): void {
    this.state = 'idle'
    this.level = 0
    this.owner = null
    this.running = null
    this.session = null
    this.settling = null
  }
  private say(owner: Dictates, said: string): void {
    if (owner.trouble) owner.trouble(said)
    else sayNotice(said)
  }
}
export const voice = new Voice()
export const showsDictateButton = (): boolean => voice.failed !== null || offersButton()
account.forgetWithSession(() => {
  voice.cancel()
  voice.discard()
})
