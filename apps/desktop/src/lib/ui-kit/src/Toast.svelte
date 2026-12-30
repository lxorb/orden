<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  import { backOut, cubicIn, cubicOut } from 'svelte/easing'
  import { dur, fly, platform, unturned } from '../../platform/src/api'
  import { drags, type Grip } from './drags'
  import { told } from './said.svelte'
  import { caught } from './settling'
  import Meter from './Meter.svelte'
  import Sweep from './Sweep.svelte'
  import { swipedAway, type ToastAction, toastForm } from './toast-form'
  import { viewport } from './viewport.svelte'

  interface Props extends HTMLAttributes<HTMLDivElement> {
    words: string
    said?: () => string
    actions?: ToastAction[]
    stacked?: boolean
    at?: 'start' | 'center'
    tone?: 'danger'
    share?: number | null
    ongone?: () => void
  }
  const { words, said, actions = [], stacked = false, at = 'start', tone, share, ongone, ...rest }: Props = $props()
  const form = $derived(
    toastForm(
      viewport.device,
      platform(),
      typeof navigator === 'undefined' ? '' : navigator.userAgent,
      share !== undefined,
    ),
  )
  let pulled = $state({ x: 0, y: 0 })
  const settle = () => (pulled = { x: 0, y: 0 })
  const sweeps: Grip = {
    takes: ({ target }) => form !== 'desktop' && !!ongone && !(target instanceof Element && target.closest('button')),
    lift(down, node) {
      const from = caught(node)
      const place = (to: PointerEvent) =>
        [from.x + to.clientX - down.clientX, from.y + to.clientY - down.clientY] as const
      pulled = from
      return {
        move(to) {
          const [x, y] = place(to)
          pulled = form === 'ios' ? { x: 0, y: Math.min(0, y) } : { x, y: from.y }
        },
        drop(at) {
          if (swipedAway(form, ...place(at))) ongone?.()
          else settle()
        },
        undone: settle,
      }
    },
  }
  function arriving(node: Element) {
    if (form === 'ios') return fly(node, { y: -64, duration: dur(420), easing: backOut, opacity: 0.2 })
    if (form === 'android') return fly(node, { y: 32, duration: dur(250), easing: cubicOut })
    return fly(node, { y: 12, duration: dur(220), easing: cubicOut })
  }
  function leaving(node: Element) {
    if (form === 'ios') return fly(node, { y: pulled.y - 80, duration: dur(220), easing: cubicIn })
    if (form === 'android')
      return pulled.x
        ? fly(node, { x: Math.sign(pulled.x) * 360, duration: dur(200), easing: cubicIn })
        : fly(node, { y: 24, duration: dur(150), easing: cubicIn })
    return fly(node, { y: 12, duration: dur(220), easing: cubicOut })
  }
</script>

<div
  {...rest}
  class="toast"
  class:desktop={form === 'desktop'}
  class:ios={form === 'ios'}
  class:android={form === 'android'}
  class:phone={form !== 'desktop'}
  class:stacked
  class:center={at === 'center'}
  class:lasting={share !== undefined}
  class:danger={tone === 'danger'}
  class:pulling={pulled.x !== 0 || pulled.y !== 0}
  style:translate={pulled.x || pulled.y ? `${pulled.x}px ${pulled.y}px` : null}
  in:arriving|global
  out:leaving|global
  use:drags={sweeps}
  {@attach told(said ? said() : words)}
>
  <p>{unturned(words)}</p>
  {#if actions.length}
    <div class="actions">
      {#each actions as action (action.label)}
        <button class="orden-text is-link orden-reach undo {action.look ?? 'strong'}" onclick={action.run}
          >{action.label}</button
        >
      {/each}
    </div>
  {/if}
  {#if share !== undefined}
    <div class="bar">
      {#if share === null}<Sweep />{:else}<Meter label={said?.() ?? words} {share} />{/if}
    </div>
  {/if}
</div>

<style>
  .toast {
    grid-column: 1;
    justify-self: start;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface-3);
    box-shadow: var(--shadow-lg);
  }
  .toast.stacked {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    max-width: 20rem;
  }
  .toast.center {
    grid-column: 2;
    justify-self: center;
    max-width: 24rem;
    border-color: var(--line);
  }
  .toast.lasting {
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    width: 18rem;
    max-width: 100%;
    font-variant-numeric: tabular-nums;
  }
  .bar {
    flex: 0 0 100%;
    height: 3px;
  }
  .bar > :global(.orden-meter) {
    height: 100%;
    background: var(--line-strong);
  }
  .toast.danger {
    border-color: var(--danger);
  }
  p {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text);
    overflow-wrap: break-word;
  }
  .actions {
    display: flex;
    gap: var(--space-3);
  }
  button {
    padding: 0;
    border: none;
    background: none;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .strong {
    color: var(--accent-strong);
    font-weight: var(--weight-strong);
  }
  .link {
    color: var(--accent-strong);
  }
  .quiet {
    color: var(--muted-strong);
  }
  .quieter {
    color: var(--muted);
  }
  :global([data-touch]) .toast.stacked:not(.center) {
    justify-self: stretch;
    max-width: none;
  }
  :global([data-touch]) button {
    min-height: var(--touch-target);
  }
  .toast.phone {
    grid-column: 1 / -1;
    justify-self: stretch;
    max-width: none;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }
  .toast.phone.lasting {
    row-gap: 0;
    width: auto;
    padding: var(--space-1) var(--space-4) var(--space-3);
  }
  .toast.phone.lasting button {
    margin-inline-end: calc(-1 * var(--space-3));
  }
  .toast.phone:not(.pulling) {
    transition: translate var(--dur-base) var(--ease-out);
  }
  .toast.ios {
    position: fixed;
    top: calc(var(--inset-top) + var(--space-2));
    inset-inline: max(var(--space-3), var(--inset-left)) max(var(--space-3), var(--inset-right));
    z-index: var(--z-notice);
    padding: var(--space-3) var(--space-4);
    border: none;
    border-radius: 18px;
    box-shadow: 0 8px 32px rgb(0 0 0 / 0.18);
  }
  .toast.android {
    margin-bottom: var(--keyboard);
    min-height: 48px;
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-4);
    border: none;
    border-radius: var(--radius-sm);
    box-shadow:
      0 3px 5px -1px rgb(0 0 0 / 0.2),
      0 6px 10px 0 rgb(0 0 0 / 0.14);
  }
  .toast.phone p {
    font-size: var(--text-base);
    line-height: 1.35;
  }
  .toast.phone .actions {
    gap: 0;
    margin-inline-start: auto;
  }
  .toast.phone.stacked .actions {
    justify-content: flex-end;
  }
  .toast.phone button {
    min-width: 44px;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    font-size: var(--text-base);
  }
  .toast.ios button {
    min-height: 44px;
  }
  .toast.android button {
    font-weight: var(--weight-strong);
  }
</style>
