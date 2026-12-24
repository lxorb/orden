import { isBaseTarget } from '@orden/markdown/links'
import { untrack } from 'svelte'
import { every, quietly } from '../../platform/src/api'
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
rows.watchOwn(heardChange)
const repeat = () => void repeatTemplates().catch(quietly)
void rows.whenRead().then(repeat)
every(repeat, 30 * 60_000)
