<script lang="ts">
  import { dur, fade, loadedFor } from '../../../platform/src/api'
  import { Avatar } from '../../../faces/src/api'
  import type { ChatPage } from './chat.svelte'
  import { store } from './source.svelte'
  import { tip } from './tips.svelte'

  const { page, path }: { page: ChatPage; path: string } = $props()
  const FACES = 5
  const read = loadedFor(
    () => path,
    (of) => store().noteReach(page.id, of),
  )
  const reach = $derived(read.now?.value)
  let sharing = $state(false)
  const names = $derived((reach?.missing ?? []).map((one) => one.name ?? page.nameOf(one.who)).join(', '))
  async function share() {
    const at = read.now
    if (!at) return
    sharing = true
    if (await store().shareNote(page.id, at.of)) at.value = null
    sharing = false
  }
</script>

{#if reach?.missing.length}
  <div class="reach" transition:fade={{ duration: dur(120) }}>
    <span class="faces" use:tip={() => names}>
      {#each reach.missing.slice(0, FACES) as one (one.who)}
        <span class="face"><Avatar face={page.faceOf(one.who)} size={20} /></span>
      {/each}
    </span>
    {#if reach.share}
      <button type="button" class="orden-button is-quiet" disabled={sharing} onclick={share}>Share</button>
    {/if}
  </div>
{/if}

<style>
  .reach {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-1);
    padding: 0 0 0 var(--space-3);
    border-inline-start: 2px solid var(--line-strong);
  }
  .faces {
    display: flex;
  }
  .face + .face {
    margin-inline-start: -6px;
  }
  .face {
    display: flex;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--surface);
  }
</style>
