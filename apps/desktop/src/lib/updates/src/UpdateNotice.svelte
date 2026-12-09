<script lang="ts">
  import { whenLoaded } from '@orden/contracts'
  import { cubicOut } from 'svelte/easing'
  import { Cross, retried } from '../../ui-kit/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { type Channel, restartToUpdate } from './updater'
  import { dur, fly, log } from '../../platform/src/api'
  import { told } from '../../ui-kit/src/api'

  const {
    version,
    managed = false,
    system = false,
    channel = 'stable',
    ondismiss,
  }: {
    version: string
    managed?: boolean
    system?: boolean
    channel?: Channel
    ondismiss: () => void
  } = $props()
  const news = $derived(managed && !system)
  let command = $state<string | null>(null)
  const STAYS = 6000
  let pointer = $state(false)
  let keys = $state(false)
  function heldBy(card: HTMLElement) {
    const on = {
      pointerenter: () => (pointer = true),
      pointerleave: () => (pointer = false),
      focusin: () => (keys = true),
      focusout: (event: Event) => {
        const to = (event as FocusEvent).relatedTarget
        if (!(to instanceof Node && card.contains(to))) keys = false
      },
    }
    for (const [type, run] of Object.entries(on)) card.addEventListener(type, run)
    return () => {
      for (const [type, run] of Object.entries(on)) card.removeEventListener(type, run)
    }
  }
  $effect(() => {
    if (!news || pointer || keys) return
    const timer = setTimeout(ondismiss, STAYS)
    return () => clearTimeout(timer)
  })
  let restarting = $state(false)
  let moving = $state(false)
  $effect(() => {
    if (managed) return
    return whenLoaded(
      () => import('./app-place'),
      ({ stuck }) => void stuck().then((answer) => (moving = answer)),
    )
  })
  async function restart() {
    restarting = true
    try {
      if (system) command = await (await import('./system-update')).updateBySystem(version, channel)
      else await (moving ? (await import('./app-place')).moveToApplications() : restartToUpdate())
    } catch (error) {
      log('error', `update: ${String(error)}`)
    }
    restarting = false
  }
  const controls = retried(() => import('../../ui-controls/src/api'))
</script>

<div
  class="notice"
  class:is-news={news}
  class:is-told={command !== null}
  transition:fly={{ y: 12, duration: dur(220), easing: cubicOut }}
  {@attach told(managed ? `Orden ${version} is available.` : `Orden ${version} is ready to install.`)}
  {@attach heldBy}
>
  {#if !command}
    <Mascot mood="excited" size={20} />
  {/if}
  {#if command}
    <p>To update, run this in a terminal:</p>
    {#await controls() then { Copyable }}
      <Copyable value={command} />
    {:catch}
      <code>{command}</code>
    {/await}

    <div class="actions">
      <button class="orden-button is-quiet" onclick={ondismiss}>Later</button>
    </div>
  {:else if system}
    <p>Orden {version} is available.</p>

    <div class="actions">
      <button class="orden-button is-quiet" onclick={ondismiss}>Later</button>
      <button class="orden-button" disabled={restarting} onclick={restart}>Update</button>
    </div>
  {:else if news}
    <p>Orden {version} is available.</p>
    <button class="orden-glyph shut" aria-label="Dismiss" title="Dismiss" onclick={ondismiss}>
      <Cross />
    </button>
  {:else}
    <p>Orden {version} is ready to install.</p>

    <div class="actions">
      <button class="orden-button is-quiet" onclick={ondismiss}>Later</button>
      <button class="orden-button" disabled={restarting} onclick={restart}
        >{moving ? 'Move to Applications' : 'Restart now'}</button
      >
    </div>
  {/if}
</div>

<style>
  .notice {
    grid-column: 3;
    justify-self: end;
    max-width: 26rem;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface-3);
    box-shadow: var(--shadow-lg);
  }
  p {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text);
  }
  .shut {
    margin-inline-end: calc(-1 * var(--space-2));
  }
  .notice.is-told {
    flex-direction: column;
    align-items: stretch;
  }
  .is-told .actions {
    justify-content: flex-end;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    flex: none;
  }
  .orden-button {
    padding: var(--space-1) var(--space-3);
    font-size: var(--text-sm);
  }
  :global([data-touch]) .notice {
    grid-column: 1;
    justify-self: stretch;
    max-width: none;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-3);
  }
  :global([data-touch]) .actions {
    justify-content: flex-end;
  }
  :global([data-touch]) .orden-button {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
  }
  :global([data-touch]) .notice.is-news {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
  :global([data-touch]) .shut {
    width: var(--touch-target);
    height: var(--touch-target);
  }
</style>
