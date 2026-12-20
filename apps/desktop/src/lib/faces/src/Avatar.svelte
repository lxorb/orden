<script lang="ts">
  import type { Snippet } from 'svelte'
  import { accentFor, inkOn } from '../../theme/src/api'
  import { AVAILABILITY_INK, AVAILABILITY_MARKS, faceUrl } from '../../accounts/src/api'
  import { initial } from '../../ui-kit/src/api'
  import { theme } from '../../theme/src/api'
  import type { Availability, Face } from '../../accounts/src/api'
  import { followTextZoom } from './text-zoom'

  const {
    face,
    size = 24,
    status = null,
    mark,
    onpress,
    label,
    popup,
  }: {
    face: Face | null
    size?: 16 | 20 | 24 | 32 | 80 | 'row'
    status?: Availability | null
    mark?: Snippet
    onpress?: ((event: MouseEvent) => void) | undefined
    label?: string
    popup?: 'menu'
  } = $props()
  const url = $derived(face && faceUrl(size !== 'row' && size > 32 ? face.avatar?.l : face.avatar?.s))
  let failed = $state<string | null>(null)
  let loaded = $state<string | null>(null)
  const pictured = $derived(!!url && loaded === url && failed !== url)
  const fill = $derived(face && accentFor(face.key ?? face.name, theme.current))
  const ink = $derived(fill && inkOn(fill))
  $effect(followTextZoom)
</script>

<svelte:element
  this={onpress ? 'button' : 'span'}
  class="avatar"
  class:orden-picture={!!onpress}
  style:--size={size === 'row' ? 'var(--row-height-sm)' : `${String(size)}px`}
  style:--fill={fill}
  style:--ink={ink}
  {...onpress
    ? { type: 'button', 'aria-label': label ?? face?.name ?? '', 'aria-haspopup': popup, onclick: onpress }
    : { 'aria-hidden': 'true' }}
>
  <span class="face" class:plain={pictured || !face}>
    {#if !face}
      <svg viewBox="0 0 14 14"><circle cx="7" cy="4.6" r="2.8" /><path d="M1.6 13a5.4 5.4 0 0 1 10.8 0" /></svg>
    {/if}
    {#if url && failed !== url}
      <img
        src={url}
        alt=""
        draggable="false"
        class:shown={loaded === url}
        onload={() => (loaded = url)}
        onerror={() => (failed = url)}
      />
    {/if}
    {#if face && !pictured}
      <span class="initial">{initial(face.name)}</span>
    {/if}
  </span>
  {#if status}
    <span class="dot" data-status={status} style:color={AVAILABILITY_INK[status]}>
      <svg viewBox="3 3 18 18" aria-hidden="true">
        {#each AVAILABILITY_MARKS[status] as [tag, attrs], at (at)}
          <svelte:element this={tag} {...attrs} />
        {/each}
      </svg>
    </span>
  {/if}
  {#if mark}
    <span class="mark">{@render mark()}</span>
  {/if}
</svelte:element>

<style>
  .avatar {
    --reach: 0px;
    position: relative;
    flex: none;
    display: inline-grid;
    width: var(--size);
    height: var(--size);
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    font: inherit;
    line-height: 1;
  }
  :global([data-touch]) button.avatar {
    --reach: max(0px, calc((var(--touch-target) - var(--size)) / 2));
    box-sizing: content-box;
    padding: var(--reach);
    margin: calc(-1 * var(--reach));
  }
  .face {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 50%;
    background: var(--fill);
    color: var(--ink);
  }
  .face.plain {
    background: var(--surface-3);
    color: var(--muted-strong);
  }
  .face > * {
    grid-area: 1 / 1;
  }
  svg {
    width: calc(var(--size) * 0.58);
    height: calc(var(--size) * 0.58);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity var(--dur-base) var(--ease-out);
    user-select: none;
    -webkit-user-select: none;
  }
  img.shown {
    opacity: 1;
  }
  .initial {
    font-family: var(--font-ui);
    font-size: calc(var(--size) * 0.46 / var(--text-zoom, 1));
    font-weight: var(--weight-strong);
    user-select: none;
    -webkit-user-select: none;
  }
  .dot {
    position: absolute;
    inset-inline-end: calc(var(--reach) - 1px);
    bottom: calc(var(--reach) - 1px);
    width: max(6px, calc(var(--size) * 0.3));
    height: max(6px, calc(var(--size) * 0.3));
    border-radius: 50%;
    background: var(--avatar-ring, var(--surface));
    box-shadow: 0 0 0 2px var(--avatar-ring, var(--surface));
  }
  .dot svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .mark {
    position: absolute;
    inset-inline-start: calc(var(--reach) - 2px);
    bottom: calc(var(--reach) - 2px);
    display: grid;
    place-items: center;
    width: max(10px, calc(var(--size) * 0.45));
    height: max(10px, calc(var(--size) * 0.45));
    border-radius: 50%;
    background: var(--avatar-ring, var(--surface));
  }
  button:focus-visible {
    outline-offset: calc(2px - var(--reach));
  }
  button.avatar::after {
    inset: var(--reach);
  }
  @media (prefers-reduced-motion: reduce) {
    img {
      transition: none;
    }
  }
</style>
