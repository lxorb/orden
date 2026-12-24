import { quietly } from '../../platform/src/api'
import { account } from '../../accounts/src/api'
import { message, reloading } from '../../ui-kit/src/api'
import { sayNotice } from '@orden/contracts'
import { engines, showsDictateButton as offersButton, type Taken } from './engines.svelte'
import type { Hooks, Listening, Place } from './listening'
import type { Field } from './spot'

type Hearing = 'idle' | 'listening' | 'finishing'
export interface Dictates {
  field: () => Field | undefined
  words?: () => readonly string[]
  trouble?: (said: string) => void
}
class Run {
  finishing = $state.raw<Promise<boolean> | null>(null)
  constructor(
    readonly owner: Dictates,
    readonly opened: Promise<Listening>,
  ) {}
}
async function opening(engine: Taken, field: Field, words: readonly string[], hooks: Hooks): Promise<Listening> {
  if (engine === 'device') return (await import('./device')).listenOnDevice(field, hooks)
  return (await import('./listening')).listen(field, engine, words, hooks)
}
class Voice {
  private run = $state.raw<Run | null>(null)
  failed = $state.raw<Run | null>(null)
  asking = $state.raw<Dictates | null>(null)
  level = $state(0)
  get running(): boolean {
    return this.run !== null
  }
  of(owner: Dictates): Hearing {
    if (this.run?.owner !== owner) return 'idle'
    return this.run.finishing ? 'finishing' : 'listening'
  }
  levelOf(owner: Dictates): number {
    return this.run?.owner === owner ? this.level : 0
  }
  async start(owner: Dictates): Promise<void> {
    if (this.run?.owner === owner) return
    if (this.run) {
      await this.finish()
      if (this.running || this.failed) return
    }
    const engine = engines.now()
    if (!engine) {
      this.asking = owner
      return
    }
    const field = owner.field()
    if (!field) return
    this.asking = null
    const words = owner.words?.() ?? []
    if (this.failed) {
      this.run = new Run(owner, this.failed.opened)
      this.failed = null
      owner.trouble?.('')
      await this.finish({ field, engine, words })
      return
    }
    const mine = () => this.run === run
    const run = new Run(
      owner,
      opening(engine, field, words, {
        level: (level) => {
          if (mine()) this.level = level
        },
        over: () => {
          if (mine()) void this.finish()
        },
        ended: (trouble) => {
          if (mine()) this.leave()
          if (trouble) this.say(owner, trouble)
        },
      }),
    )
    this.run = run
    try {
      await run.opened
    } catch (error) {
      if (mine()) this.end()
      this.say(owner, message(error, 'That microphone could not be opened.'))
    }
  }
  async finish(again?: Place): Promise<boolean> {
    const { run } = this
    const running = await run?.opened.catch(quietly)
    if (!run || !running || this.run !== run) return false
    return (run.finishing ??= this.written(run, running, again))
  }
  private async written(run: Run, running: Listening, again?: Place): Promise<boolean> {
    try {
      await running.finish(again)
      if (this.run !== run) return false
      this.end()
      return true
    } catch (error) {
      if (this.run !== run) return false
      this.failed = run
      this.end()
      this.say(run.owner, message(error, 'That recording could not be turned into words.'))
      return false
    }
  }
  cancel(): void {
    void this.end()
      ?.opened.then((running) => running.cancel())
      .catch(quietly)
  }
  gone(owner: Dictates): void {
    if (this.run?.owner === owner) this.leave()
    else if (this.failed?.owner === owner) void this.failed.opened.then((running) => running.leave())
  }
  private leave(): void {
    const run = this.end()
    void run?.opened
      .then((running) => {
        if (running.leave()) this.failed = run
      })
      .catch(quietly)
  }
  private end(): Run | null {
    const { run } = this
    this.run = null
    this.level = 0
    return run
  }
  discard(): void {
    void this.failed?.opened.then((running) => running.release())
    this.failed = null
  }
  part(): void {
    for (const run of [this.end(), this.failed]) {
      void run?.opened.then((running) => running.part()).catch(quietly)
    }
    this.failed = null
  }
  async toggle(owner: Dictates, on = this.of(owner) === 'idle'): Promise<void> {
    if (on) await this.start(owner)
    else if (this.of(owner) !== 'idle') await this.finish()
  }
  private say(owner: Dictates, said: string): void {
    if (owner.trouble) owner.trouble(said)
    else sayNotice(said)
  }
}
export const voice = new Voice()
export const showsDictateButton = (): boolean => voice.failed !== null || offersButton()
reloading.holds(() => voice.running)
account.forgetWithSession((how) => {
  if (how !== 'deleted') voice.part()
  voice.cancel()
  voice.discard()
})
