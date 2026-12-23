import { isBaseTarget } from '@orden/markdown/links'
import { untrack } from 'svelte'
import { rows } from '../../rows/src/api'
import { basesOn } from '../../gates/src/api'
import { workspace } from '../../workspace/src/api'
import { basesAre, heardChange, repeatTemplates } from './running'

$effect.root(() => {
  $effect(() => {
    const paths = basesOn() ? workspace.files.filter((one) => /\.base$/i.test(one.name)).map((one) => one.path) : []
    untrack(() => basesAre(paths))
  })
  $effect(() => {
    if (basesOn()) return
    const open = workspace.tabs.filter((one) => one.kind === 'view' && isBaseTarget(one.path ?? ''))
    untrack(() => {
      for (const tab of open) workspace.close(tab.id, false)
    })
  })
})
rows.watch(heardChange)
const repeat = () => void repeatTemplates().catch(() => undefined)
if (rows.ready) repeat()
else {
  const ready = rows.watch(() => {
    if (!rows.ready) return
    ready()
    repeat()
  })
}
setInterval(repeat, 30 * 60_000)
