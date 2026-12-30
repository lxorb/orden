<script lang="ts">
  import { whenLoaded } from '@orden/contracts'
  import { cubicOut } from 'svelte/easing'
  import { Cross, hear, retried } from '../../ui-kit/src/api'
  import { Mascot, type Mood } from '../../mascot/src/api'
  import { type Card, type Channel, DOWNLOAD_URL, restartToUpdate } from './updater'
  import { dur, fly, log, openExternal } from '../../platform/src/api'
  import { told } from '../../ui-kit/src/api'

  const {
    card,
    channel = 'stable',
    ondismiss,
  }: {
    card: Card
    channel?: Channel
    ondismiss: () => void
  } = $props()
  let moving = $state(false)
  const [mood, words, press] = $derived.by((): [Mood, string, string?] => {
    if (!('version' in card))
      return card.kind === 'latest'
        ? ['happy', 'Orden is up to date.']
        : ['offline', 'Could not look for a new version.']
    const available = `Orden ${card.version} is available.`
    return {
      unloaded: ['offline', `Could not load Orden ${card.version}.`],
      old: ['unsure', 'This version is too old to update itself. Download the newest one from orden.so.', 'Download'],
      news: ['excited', available],
      system: ['excited', available, 'Update'],
      loading: ['excited', available, 'Downloading'],
      ready: ['excited', `Orden ${card.version} is ready to install.`, moving ? 'Move to Applications' : 'Restart now'],
    }[card.kind] as [Mood, string, string?]
  })
  const own = $derived(card.kind === 'loading' || card.kind === 'ready')
  let command = $state<string | null>(null)
  const STAYS = 6000
  let pointer = $state(false)
  let keys = $state(false)
  const heldBy = (card: HTMLElement) =>
    hear(card, {
      pointerenter: () => (pointer = true),
      pointerleave: () => (pointer = false),
      focusin: () => (keys = true),
      focusout: ({ relatedTarget: to }) => {
        if (!(to instanceof Node && card.contains(to))) keys = false
      },
    })
  $effect(() => {
    if (press || pointer || keys) return
    const timer = setTimeout(ondismiss, STAYS)
    return () => clearTimeout(timer)
  })
  let restarting = $state(false)
  $effect(() => {
    if (!own) return
    return whenLoaded(
      () => import('./app-place'),
      ({ stuck }) => void stuck().then((answer) => (moving = answer)),
    )
  })
  async function act() {
    restarting = true
    const [asked, from] = [card, channel]
    try {
      if (asked.kind === 'old') {
        await openExternal(DOWNLOAD_URL)
        ondismiss()
      } else if (asked.kind === 'system')
        command = await (await import('./system-update')).updateBySystem(asked.version, from)
      else await (moving ? (await import('./app-place')).moveToApplications() : restartToUpdate(from))
    } catch (error) {
      log('error', `update: ${String(error)}`)
    }
    restarting = false
  }
  const controls = retried(() => import('../../ui-controls/src/api'))
</script>

<div
  class="notice"
  class:is-told={command !== null || card.kind === 'old'}
  transition:fly={{ y: 12, duration: dur(220), easing: cubicOut }}
  {@attach told(words)}
  {@attach heldBy}
>
  {#if command}
    <p>To update, run this in a terminal:</p>
    {#await controls() then { Copyable }}
      <Copyable value={command} />
    {:catch}
      <code>{command}</code>
    {/await}

    <div class="actions orden-acts is-beside">
      <button class="orden-button is-quiet" onclick={ondismiss}>Later</button>
    </div>
  {:else}
    <div class="said">
      <Mascot {mood} size={20} />
      <p>{words}</p>
    </div>
    {#if !press}
      <button class="orden-glyph shut" aria-label="Dismiss" title="Dismiss" onclick={ondismiss}>
        <Cross />
      </button>
    {:else}
      <div class="actions orden-acts is-beside">
        <button class="orden-button is-quiet" onclick={ondismiss}>Later</button>
        <button class="orden-button" disabled={restarting || card.kind === 'loading'} onclick={act}>{press}</button>
      </div>
    {/if}
  {/if}
</div>

<style>
  .notice {
    grid-column: 3;
    justify-self: end;
    max-width: 26rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface-3);
    box-shadow: var(--shadow-lg);
  }
  .said {
    flex: 1 1 10rem;
    display: flex;
    align-items: center;
    gap: var(--space-3);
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
  .is-told .said {
    flex: none;
  }
  .actions {
    margin-inline-start: auto;
  }
  .actions > :last-child {
    min-width: 7rem;
  }
  .orden-button {
    padding: var(--space-1) var(--space-3);
    font-size: var(--text-sm);
  }
  :global([data-touch]) .notice {
    grid-column: 1;
    justify-self: stretch;
    max-width: none;
  }
  :global([data-touch]) .orden-button {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
  }
  :global([data-touch]) .shut {
    width: var(--touch-target);
    height: var(--touch-target);
  }
</style>
