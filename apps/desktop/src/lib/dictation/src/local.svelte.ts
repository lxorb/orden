import { door } from '@orden/markdown/door'
import { message } from '../../ui-kit/src/api'
import { KeptText, invoke, isDesktop } from '../../platform/src/api'

type Fit = 'fits' | 'platform' | 'cores' | 'memory'
interface Machine {
  fit: Fit
  model: { id: string; name: string; bytes: number }
  installed: boolean
}
interface Fetched {
  done: number
  total: number
}
export const KEEPS_UP = 0.3
function paceIn(text: string | null): number | null {
  const kept = Number(text)
  return Number.isFinite(kept) && kept > 0 ? kept : null
}
class Local {
  machine = $state.raw<Machine | null>(null)
  fetching = $state.raw<Fetched | null>(null)
  trouble = $state('')
  private readonly paced = new KeptText('orden:dictation-local-pace', paceIn, (pace) =>
    pace === null ? null : String(pace),
  )
  private readonly read = door(async () => {
    this.machine = await invoke<Machine>('dictation_local')
  })
  ask(): Promise<void> {
    return isDesktop ? this.read().catch(() => undefined) : Promise.resolve()
  }
  get fits(): boolean {
    void this.ask()
    return this.machine?.fit === 'fits'
  }
  get ready(): boolean {
    return this.fits && !!this.machine?.installed
  }
  get pace(): number | null {
    return this.paced.value
  }
  set pace(pace: number | null) {
    this.paced.change(() => pace)
  }
  get keepsUp(): boolean {
    return this.pace === null || this.pace <= KEEPS_UP
  }
  async fetch(): Promise<void> {
    if (this.fetching || this.ready || !this.fits) return
    this.fetching = { done: 0, total: this.machine?.model.bytes ?? 0 }
    this.trouble = ''
    try {
      const { Channel } = await import('../../crate/src/api')
      const progress = new Channel<Fetched>()
      progress.onmessage = (fetched) => (this.fetching = fetched)
      await invoke('dictation_local_fetch', { progress })
      if (this.machine) this.machine = { ...this.machine, installed: true }
    } catch (error) {
      this.trouble = message(error, 'The speech model could not be downloaded.')
    } finally {
      this.fetching = null
    }
  }
  async remove(): Promise<void> {
    await invoke('dictation_local_remove')
    if (this.machine) this.machine = { ...this.machine, installed: false }
    this.pace = null
  }
  async open(): Promise<void> {
    const opened = await invoke<{ pace: number }>('dictation_local_open')
    this.pace = opened.pace
  }
}
export const local = new Local()
