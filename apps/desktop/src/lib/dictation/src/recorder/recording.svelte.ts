import { account } from '../../../accounts/src/api'
import { log } from '../../../platform/src/api'
import { busy, message, reloading } from '../../../ui-kit/src/api'
import { askSheet, sayNotice, unawaited } from '@orden/contracts'
import { canRecordHere } from './container'
import { dropOf, finish } from './finish'
import { later } from '@orden/editor'
import { noteToRecordInto, onOwnLine, viewFor } from './note'
import { type Take, take, UNSAVED } from './take'

const TICK = 500
type State = { at: 'idle' } | { at: 'opening'; stopAsked: boolean } | { at: 'recording'; take: Take } | { at: 'saving' }
class Recorder {
  private now = $state.raw<State>({ at: 'idle' })
  readonly on = $derived(this.now.at === 'opening' || this.now.at === 'recording')
  readonly saving = $derived(this.now.at === 'saving')
  elapsed = $state(0)
  private ticking: ReturnType<typeof setInterval> | undefined
  get available(): boolean {
    return canRecordHere()
  }
  toggle() {
    if (this.on) {
      void this.stop()
      return
    }
    void askSheet('recording-pill')
    void this.start()
  }
  async start() {
    if (this.now.at !== 'idle') return
    this.now = { at: 'opening', stopAsked: false }
    this.elapsed = 0
    busy.clear()
    try {
      const note = await noteToRecordInto()
      if (!note?.path) throw new Error('Open a space to record into.')
      const held = await take(
        note,
        note.path,
        () => void this.stop().then(() => busy.failed('That is as much as one recording may hold.')),
      )
      const stopAsked = this.stopWasAsked()
      this.now = { at: 'recording', take: held }
      const at = performance.now()
      this.ticking = setInterval(() => {
        this.elapsed = (performance.now() - at) / 1000
      }, TICK)
      if (stopAsked) unawaited(this.stop())
    } catch (error) {
      this.now = { at: 'idle' }
      sayNotice(message(error, 'That microphone could not be opened.'))
    }
  }
  private stopWasAsked(): boolean {
    return this.now.at === 'opening' && this.now.stopAsked
  }
  async stop() {
    if (this.now.at === 'opening') this.now = { at: 'opening', stopAsked: true }
    if (this.now.at !== 'recording') return
    const held = this.now.take
    const view = viewFor(held.into)
    const land = view && later(view, undefined, true)
    const place = land ? (embed: string) => land((state) => onOwnLine(state, embed)) : undefined
    await this.end(held, () =>
      busy.run('Saving the recording', async () => {
        await held.stop()
        await finish(held.id, { place })
      }),
    ).catch((error: unknown) => sayNotice(message(error, UNSAVED)))
  }
  async leave() {
    if (this.now.at === 'opening') this.now = { at: 'opening', stopAsked: true }
    if (this.now.at !== 'recording') return
    const held = this.now.take
    await this.end(held, () => held.stop()).catch((error: unknown) => log('warn', `a recording: ${String(error)}`))
  }
  private async end(held: Take, work: () => Promise<unknown>) {
    this.now = { at: 'saving' }
    clearInterval(this.ticking)
    try {
      await work()
    } finally {
      if (held.owes) this.now = { at: 'recording', take: held }
      else {
        this.now = { at: 'idle' }
        held.letGo()
      }
    }
  }
}
export const recorder = new Recorder()
reloading.holds(() => recorder.on || recorder.saving)
account.forgetWithSession((_kept, accountGone, user) => {
  unawaited(recorder.leave().then(() => (accountGone && user ? dropOf(user) : undefined)))
})
