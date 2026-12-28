<script lang="ts">
  import type { Snippet } from 'svelte'
  import { message } from '../../ui-kit/src/api'
  import Sheet from './Sheet.svelte'

  const {
    open,
    title,
    ready = true,
    word = 'Save',
    onsave,
    onclose,
    onsaved = onclose,
    children,
  }: {
    open: boolean
    title: string
    ready?: boolean
    word?: string
    onsave?: (() => unknown) | undefined
    onclose: () => void
    onsaved?: () => void
    children: Snippet<[act: (work: () => unknown) => void, busy: boolean]>
  } = $props()
  class Turn {
    busy = $state(false)
    wrong = $state<string | null>(null)
  }
  const turn = $derived(open ? new Turn() : null)
  const busy = $derived(turn?.busy ?? false)
  let form = $state<HTMLFormElement>()
  async function act(work: () => unknown, then: () => void) {
    const now = turn
    if (!now || now.busy) return
    now.busy = true
    now.wrong = null
    try {
      await work()
      if (turn === now) then()
    } catch (error) {
      now.wrong = message(error, 'that did not work')
    } finally {
      now.busy = false
    }
  }
</script>

<Sheet source="app" {open} {title} {onclose} width="420px">
  <form
    class="fields"
    bind:this={form}
    onsubmit={(event) => {
      event.preventDefault()
      if (ready && onsave) void act(onsave, onsaved)
    }}
  >
    {@render children((work) => void act(work, onclose), busy)}
    {#if turn?.wrong}<p class="wrong" role="alert">{turn.wrong}</p>{/if}
  </form>
  {#snippet foot()}
    <span class="gap"></span>
    <button class="orden-button is-quiet" type="button" onclick={onclose}>{onsave ? 'Cancel' : 'Done'}</button>
    {#if onsave}
      <button class="orden-button" type="button" disabled={!ready || busy} onclick={() => form?.requestSubmit()}
        >{word}</button
      >
    {/if}
  {/snippet}
</Sheet>

<style>
  .fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-2);
  }
  .gap {
    flex: 1;
  }
  .fields :global(label) {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: var(--text-sm);
    color: var(--muted-strong);
  }
</style>
