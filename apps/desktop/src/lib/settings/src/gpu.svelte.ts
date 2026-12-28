import { sayNotice } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { prompt } from '../../ui-kit/src/api'
import { invoke, quietly } from '../../platform/src/api'
import { restart } from '../../updates/src/api'

class Gpu {
  on = $state(true)
  line = $state<string | null>(null)
  private readonly read = door(async () => {
    const { on, line } = await invoke('gpu_drawing')
    this.on = on
    this.line = line
  })
  ask(): Promise<void> {
    return this.read().catch(quietly)
  }
  async set(on: boolean) {
    try {
      await invoke('gpu_choose', { on })
      this.on = on
    } catch (error) {
      sayNotice(String(error))
      return
    }
    const now = await prompt.confirm('app', {
      title: `Restart Orden?`,
      confirmLabel: 'Restart now',
    })
    if (now) await restart()
  }
}
export const gpu = new Gpu()
