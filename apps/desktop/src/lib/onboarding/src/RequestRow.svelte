<script module lang="ts">
  import { SvelteSet } from 'svelte/reactivity'

  const received = new SvelteSet<string>()
</script>

<script lang="ts">
  import { feedback } from '../../feedback/src/api'
  import Logo from './Logo.svelte'

  interface Props {
    name: string
    icon?: string | null
    colour?: string | null
  }
  const { name, icon = null, colour = null }: Props = $props()
  let sending = $state(false)
  async function ask() {
    const app = name
    sending = true
    try {
      await feedback.askFor(app)
      received.add(app)
    } catch {
      return
    } finally {
      sending = false
    }
  }
</script>

<div class="row">
  <Logo {name} {icon} {colour} size={28} />
  <span class="name">{name}</span>
  {#if received.has(name)}
    <span class="o-done" role="status" aria-label="Done">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
    </span>
  {:else}
    <button class="orden-chip o-end" type="button" disabled={sending} aria-busy={sending} onclick={() => void ask()}>
      Request
    </button>
  {/if}
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 13px 16px;
    font-size: 15px;
  }
  .name {
    font-weight: 600;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
