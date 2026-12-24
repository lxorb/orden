<script lang="ts">
  import { onMount } from 'svelte'
  import { invoke, region, whenBack, windows } from '../../platform/src/api'
  import { hear, together } from '../../ui-kit/src/api'
  import { quickAdd } from './asked.svelte'
  import type { Entry } from './entry'
  import QuickAdd from './QuickAdd.svelte'
  import { sent } from './sent'

  let shown = $state(0)
  const hide = (raise = false) => void invoke('quick_add_hide', { raise }).catch(() => undefined)
  let sending = 0
  let failed = false
  async function added(entry: Entry, open: boolean): Promise<boolean> {
    sending++
    try {
      const ok = await sent(entry, open)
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
    windows.say('hello')
    const again = () => {
      if (!sending && !failed) shown++
    }
    if (document.visibilityState === 'visible') again()
    const stopBack = whenBack(again)
    return together(stopBack, hear(window, { blur: () => hide() }))
  })
</script>

<main>
  {#key shown}
    <QuickAdd
      langs={[region()]}
      smart={quickAdd.smart.on}
      dictates={false}
      onsubmit={added}
      ondone={hide}
      onclose={closed}
      onpicking={(open: boolean) => void invoke('quick_add_tall', { tall: open }).catch(() => undefined)}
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
