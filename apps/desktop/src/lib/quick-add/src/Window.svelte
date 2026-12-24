<script lang="ts">
  import { onMount } from 'svelte'
  import { invoke, region, whenBack } from '../../platform/src/api'
  import { asking, talking } from './channel'
  import type { Entry } from './entry'
  import QuickAdd from './QuickAdd.svelte'

  let langs = $state<string[]>([region()])
  let smart = $state(true)
  let shown = $state(0)
  const { say, close } = talking((said) => {
    if (said.kind === 'added') asked.answered(said.id, said.ok)
    if (said.kind === 'world') [langs, smart] = [[said.lang], said.smart]
  })
  const asked = asking(say, 10_000)
  const hide = (raise = false) => void invoke('quick_add_hide', { raise }).catch(() => undefined)
  let sending = 0
  let failed = false
  async function added(entry: Entry, open: boolean): Promise<boolean> {
    sending++
    try {
      const ok = await asked.ask(entry, open)
      failed = !ok
      return ok
    } finally {
      sending--
    }
  }
  function closed() {
    failed = false
    hide()
  }
  onMount(() => {
    const again = () => {
      if (!sending && !failed) shown++
      say({ kind: 'hello' })
    }
    if (document.visibilityState === 'visible') again()
    const stopBack = whenBack(again)
    const left = () => hide()
    window.addEventListener('blur', left)
    return () => {
      stopBack()
      window.removeEventListener('blur', left)
      close()
    }
  })
</script>

<main>
  {#key shown}
    <QuickAdd
      {langs}
      {smart}
      dictates={false}
      onsubmit={added}
      ondone={hide}
      onclose={closed}
      onpicking={(open) => void invoke('quick_add_tall', { tall: open }).catch(() => undefined)}
    />
  {/key}
</main>

<style>
  :global(html),
  :global(body) {
    height: 100%;
    margin: 0;
    overflow: hidden;
    background: var(--surface);
  }
  main {
    height: 100%;
  }
</style>
