import { sayNotice } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { prompt } from '../../ui-kit/src/api'
import { invoke } from '../../platform/src/api'
import { restartToUpdate } from '../../updates/src/api'

class Gpu {
  on = $state(true)
  line = $state<string | null>(null)
  private readonly read = door(async () => {
    this.on = await invoke<boolean>('gpu_chosen')
    this.line = await invoke<string | null>('gpu_line')
  })
  ask(): Promise<void> {
    return this.read().catch(() => undefined)
  }
  async set(on: boolean) {
    try {
      await invoke('gpu_choose', { on })
      this.on = on
    } catch (error) {
      sayNotice(String(error))
      return
    }
    const now = await prompt.confirm({
      title: `Restart Orden?`,
      confirmLabel: 'Restart now',
    })
    if (now) await restartToUpdate(false)
  }
}
export const gpu = new Gpu()
