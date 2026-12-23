import { busy, message, reloading } from '../../../ui-kit/src/api'
import { askSheet, sayNotice, unawaited } from '@orden/contracts'
import { canRecordHere } from './container'
import { finish } from './finish'
import { later } from '@orden/editor'
import { noteToRecordInto, onOwnLine, viewFor } from './note'
import { type Take, take, UNSAVED } from './take'

const TICK = 500
class Recorder {
  private held: Take | null = null
  on = $state(false)
  saving = $state(false)
  elapsed = $state(0)
  private ticking: ReturnType<typeof setInterval> | undefined
  private stopAsked = false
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
    if (this.on) return
    this.on = true
    this.elapsed = 0
    busy.clear()
    try {
      const note = await noteToRecordInto()
      if (!note?.path) throw new Error('Open a space to record into.')
      this.held = await take(
        note,
        note.path,
        () => void this.stop().then(() => busy.failed('That is as much as one recording may hold.')),
      )
      const at = performance.now()
      this.ticking = setInterval(() => {
        this.elapsed = (performance.now() - at) / 1000
      }, TICK)
      if (this.stopAsked) unawaited(this.stop())
    } catch (error) {
      this.on = false
      this.stopAsked = false
      sayNotice(message(error, 'That microphone could not be opened.'))
    }
  }
  async stop() {
    const held = this.held
    if (!this.on) return
    if (!held) {
      this.stopAsked = true
      return
    }
    this.stopAsked = false
    this.held = null
    this.on = false
    this.saving = true
    clearInterval(this.ticking)
    const view = viewFor(held.into)
    const land = view && later(view, undefined, true)
    const place = land ? (embed: string) => land((state) => onOwnLine(state, embed)) : undefined
    await this.save(held, place)
    this.saving = false
  }
  private async save(held: Take, place?: (embed: string) => void) {
    try {
      await busy.run('Saving the recording', async () => {
        await held.stop()
        await finish(held.id, place).catch(() => finish(held.id))
      })
    } catch (error) {
      sayNotice(message(error, UNSAVED))
    }
    if (held.owes && !this.on) {
      this.held = held
      this.on = true
    } else held.letGo()
  }
}
export const recorder = new Recorder()
reloading.holds(() => recorder.on || recorder.saving)
