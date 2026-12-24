import { accelerator } from '../../ui-controls/src/api'
import { region, heldForLife, log, invoke } from '../../platform/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { quickAdd } from './asked.svelte'
import { addingOnce, ANSWERING, talking } from './channel'
import { addTask } from './write'

const hold = (key: string | null) => void invoke('quick_add_key', { key }).catch(() => undefined)
export function listen(): () => void {
  const stopping = new AbortController()
  const added = addingOnce(async (entry, open) => {
    try {
      return (await addTask(entry, { open })) !== null
    } catch (error) {
      log('error', `quick add: ${error instanceof Error ? error.message : String(error)}`)
      return false
    }
  })
  const answering = () => {
    const { say, close } = talking((said) => {
      if (said.kind === 'hello') say({ kind: 'world', lang: region(), smart: quickAdd.smart.on })
      if (said.kind === 'task')
        void added(said.id, said.entry, said.open).then((ok) => say({ kind: 'added', id: said.id, ok }))
    })
    const letKeyGo = $effect.root(() => {
      $effect(() =>
        hold(quickAdd.anywhere.on ? accelerator(shortcuts.keyFor('app.quick-add'), shortcuts.platform) : null),
      )
    })
    return new Promise<void>((resolve) =>
      stopping.signal.addEventListener('abort', () => {
        letKeyGo()
        close()
        hold(null)
        resolve()
      }),
    )
  }
  heldForLife(ANSWERING, answering, stopping.signal)
  return () => stopping.abort()
}
