<script lang="ts">
  import { hasChatMenu } from './chat-menu'
  import { chat } from './chat-parts'
  import StateMark from './StateMark.svelte'

  const { threads }: { threads: readonly string[] } = $props()
  const MOST = 3
  let all = $state(false)
  const rows = $derived(
    threads.flatMap((id) => {
      const title = chat.threadOf(id)?.title ?? chat.every.find((one) => one.id === id)?.title
      return title === undefined ? [] : [{ id, title }]
    }),
  )
  const shown = $derived(all ? rows : rows.slice(0, MOST))
</script>

{#if rows.length}
  <ul class="spawned">
    {#each shown as one (one.id)}
      <li>
        <button
          class="orden-row is-short"
          {@attach hasChatMenu(() => one.id)}
          onclick={() => void chat.openThread(one.id)}
        >
          <span class="orden-row-label">{one.title || 'Untitled'}</span>
          {#if chat.states.get(one.id) === 'needs-input'}<StateMark state="needs-input" />
          {:else if chat.states.get(one.id) === 'running'}<span class="dot"></span>{:else}<span class="orden-row-meta"
              >Open</span
            >{/if}
        </button>
      </li>
    {/each}
    {#if shown.length < rows.length}
      <li>
        <button class="orden-row is-short" aria-expanded="false" onclick={() => (all = true)}>
          <span class="orden-row-label">Show all</span>
          <span class="orden-row-meta">{rows.length}</span>
        </button>
      </li>
    {/if}
  </ul>
{/if}

<style>
  .spawned {
    display: flex;
    flex-direction: column;
    margin: var(--space-half) 0 var(--space-half) 13px;
    padding: 0;
    list-style: none;
  }
  .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border: 1.5px solid var(--accent);
    border-radius: 50%;
  }
</style>
