import { accelerator } from '../../ui-controls/src/api'
import { heldForLife, invoke, quietly, windows } from '../../platform/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { quickAdd } from './asked.svelte'
import type { Sent } from './sent'
import { addTask } from './write'

const hold = (key: string | null) => void invoke('quick_add_key', { key }).catch(quietly)
export function listen(): () => void {
  const stopping = new AbortController()
  const answering = () => {
    const unheard = windows.answers(
      'quick-add',
      async ({ entry, open }: Sent, id) => (await addTask(entry, { open, id })) !== null,
    )
    const letKeyGo = $effect.root(() => {
      $effect(() =>
        hold(quickAdd.anywhere.on ? accelerator(shortcuts.keyFor('app.quick-add'), shortcuts.platform) : null),
      )
    })
    return new Promise<void>((resolve) =>
      stopping.signal.addEventListener('abort', () => {
        letKeyGo()
        unheard()
        hold(null)
        resolve()
      }),
    )
  }
  heldForLife('orden-quick-add-answering', answering, stopping.signal)
  return () => stopping.abort()
}
