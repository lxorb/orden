<script lang="ts">
  import { toastDoor } from '../../../ui-kit/src/api'
  import { told } from './moderate.svelte'

  const { chat }: { chat: string } = $props()

  const Toast = $derived(toastDoor.one)
  $effect(() => {
    if (told.words) void toastDoor.ask()
  })
</script>

{#if told.words && told.chat === chat && Toast}
  <div class="told" data-chat-told data-covers>
    <Toast
      words={told.words}
      at="center"
      role="status"
      {...told.failed ? { tone: 'danger' as const } : {}}
      ongone={() => told.clear()}
    />
  </div>
{/if}

<style>
  .told {
    position: fixed;
    inset-inline: calc(var(--space-4) + var(--inset-left)) calc(var(--space-4) + var(--inset-right));
    bottom: calc(var(--keyboard, 0px) + var(--inset-bottom, 0px) + 88px);
    z-index: var(--z-bubble);
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    pointer-events: none;
  }
  .told > :global(*) {
    pointer-events: auto;
  }
</style>
