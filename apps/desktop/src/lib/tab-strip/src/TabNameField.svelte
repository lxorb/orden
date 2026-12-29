<script lang="ts">
  import { tabKindLoaded } from '@orden/contracts'
  import { selectAll } from '../../ui-kit/src/api'
  import type { Tab } from '../../documents/src/api'

  const { tab }: { tab: Tab } = $props()
  // svelte-ignore state_referenced_locally
  const was = tab.shown
  let typed = $state(was)
  let settled = false
  function leave(commit: boolean) {
    if (settled) return
    settled = true
    tab.naming = false
    if (commit && typed.trim() !== was.trim()) void rename(typed)
  }
  async function rename(name: string) {
    const { id, kind } = tab
    await (await tabKindLoaded(kind)).rename?.(id, name)
  }
</script>

<input
  class="field"
  bind:value={typed}
  spellcheck="false"
  autocapitalize="off"
  autocorrect="off"
  enterkeyhint="done"
  aria-label="Name"
  use:selectAll
  onblur={() => leave(true)}
  onpointerdown={(event) => event.stopPropagation()}
  onkeydown={(event) => {
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      leave(true)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      leave(false)
    } else if (event.key === 'Tab') {
      event.preventDefault()
    }
  }}
/>

<style>
  .field {
    position: absolute;
    top: var(--tab-top, 5px);
    bottom: var(--tab-top, 5px);
    inset-inline: calc(3px + 8px + var(--icon-md) + 6px) calc(3px + 8px + 16px + 4px);
    margin: auto 0;
    height: 1.6em;
    min-width: 0;
    padding: 0 var(--space-half);
    border: none;
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-row);
  }
</style>
