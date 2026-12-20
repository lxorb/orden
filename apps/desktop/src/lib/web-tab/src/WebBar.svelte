<script lang="ts">
  import { inkOf } from '../../glyphs/src/api'
  import Glyph from './Glyph.svelte'
  import { onMount, untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import ArrowDownToLine from 'lucide/dist/esm/icons/arrow-down-to-line.mjs'
  import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
  import ArrowRight from 'lucide/dist/esm/icons/arrow-right.mjs'
  import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import { LOCK_MARK } from '../../sharing/src/api'
  import { type PageState } from '../../page-lock/src/api'
  import RotateCw from 'lucide/dist/esm/icons/rotate-cw.mjs'
  import X from 'lucide/dist/esm/icons/x.mjs'
  import { middleOpens } from '../../workspace/src/api'
  import { longPress, overlays } from '../../ui-kit/src/api'
  import { dur, scale, invoke, isDesktop } from '../../platform/src/api'
  import { shortcuts, showTab } from '../../shortcuts/src/api'
  import AddressField from './AddressField.svelte'
  import PrivateMark from './PrivateMark.svelte'
  import ExtensionButtons from './ExtensionButtons.svelte'
  import { barKey, stops, type ZoomStep } from './bar-keys'
  import { watchRows } from './bar-rows'
  import { isOwnPage } from '@orden/scan/own-pages'
  import { MARKS } from '../../marks/src/api'
  import { isWebAddress } from '@orden/scan/web-address'
  import { meantBy, shownUrl } from '@orden/scan/idn'
  import { downloads, progressOf } from './downloads.svelte'
  import { addressing } from './passed.svelte'
  import { IN_A_PAGE } from '../../ui-controls/src/api'
  import { type Page, siteMark } from './pages.svelte'

  const {
    page,
    tab,
    focused,
    shown = true,
    book,
    onstep,
    onhistory,
    onaddress,
    onnote,
    onmenu,
    onsite,
    ondownloads,
    ontyping,
    onzoom,
    onbrowser,
    extending = null,
    locked = null,
    onunlock,
    blank = false,
    ground,
    theme,
  }: {
    page: Page
    tab: string
    locked?: PageState
    onunlock?: () => void
    blank?: boolean
    ground?: { colour: string } | undefined
    theme?: 'dark' | 'light' | undefined
    focused: boolean
    shown?: boolean
    book: string
    onstep: (step: 'back' | 'forward' | 'reload' | 'fresh' | 'stop', press?: MouseEvent) => void
    onhistory: (forward: boolean, event: MouseEvent) => void
    onaddress: (said: string, aside: boolean, typed: string) => void
    onnote?: (path: string) => void
    onmenu: (event: MouseEvent) => void
    onsite: () => void
    ondownloads: () => void
    ontyping: (on: boolean) => void
    onzoom: (step: ZoomStep) => void
    onbrowser: (which: 'history' | 'clear') => void
    extending?: {
      addable: string | null
      open: string | null
      onpress: (id: string, anchor: HTMLElement) => void
      onlist: (anchor: HTMLElement) => void
      onadd: (anchor: HTMLElement) => void
    } | null
  } = $props()
  const progress = $derived(progressOf(downloads.list))
  const RING = 2 * Math.PI * 10
  const mark = $derived(siteMark(page.icon, page.url))
  let marked = $state(true)
  $effect(() => {
    if (mark) marked = true
  })
  let field = $state<{ take(): void; keep(): void }>()
  const resting = $derived(shownUrl(page.url ?? ''))
  function arrive() {
    const was = page.keyboard
    page.keyboard = null
    if (focused && (was === 'address' || (blank && !page.seen))) take()
    else if (focused && !blank && isDesktop) void invoke('keyboard_back', { tab }).catch(() => undefined)
    page.seen = true
  }
  function leave() {
    field?.keep()
    if (focused && document.documentElement.hasAttribute(IN_A_PAGE)) page.keyboard = 'page'
  }
  let wasShown = untrack(() => shown)
  $effect(() => {
    const on = shown
    if (on === wasShown) return
    wasShown = on
    untrack(on ? arrive : leave)
  })
  onMount(() => {
    if (shown) arrive()
    const key = (event: KeyboardEvent) => {
      if (!focused || !shown || overlays.depth > 0) return
      const said = barKey(event, shortcuts)
      if (!said || (said.to === 'zoom' && !page.live)) return
      event.preventDefault()
      if (said.to === 'address') take()
      else if (said.to === 'history' || said.to === 'clear') onbrowser(said.to)
      else if (said.to === 'step') onstep(said.step)
      else if (said.to === 'zoom') onzoom(said.step)
      else showTab(said.at)
    }
    const escape = (event: KeyboardEvent) => {
      if (!focused || !shown || !stops(event, page.loading, shortcuts)) return
      event.preventDefault()
      onstep('stop')
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('keydown', escape)
    const root = document.documentElement
    const paged = new MutationObserver(() => {
      if (shown && focused && root.hasAttribute(IN_A_PAGE)) page.keyboard = 'page'
    })
    paged.observe(root, { attributes: true, attributeFilter: [IN_A_PAGE] })
    return () => {
      paged.disconnect()
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keydown', escape)
      if (shown && focused && document.documentElement.hasAttribute(IN_A_PAGE)) page.keyboard = 'page'
    }
  })
  function take() {
    field?.take()
  }
  const answered = untrack(() => addressing.asked)
  $effect(() => {
    const asked = addressing.asked
    if (asked && asked !== answered && asked.page === page) untrack(take)
  })
  let row = $state<HTMLElement>()
  let alone = $state(false)
  $effect(() => {
    if (!row) return
    return watchRows(row, (said) => (alone = said))
  })
</script>

<div
  class="webbar"
  class:alone
  bind:this={row}
  class:grounded={ground !== undefined}
  data-theme={theme}
  style:--web-ground={ground?.colour}
>
  <button
    class="orden-glyph"
    {@attach shortcuts.tip('Back', 'app.back')}
    aria-label="Back"
    disabled={!page.back}
    onclick={(event) => onstep('back', event)}
    use:middleOpens={(event) => onstep('back', event)}
    oncontextmenu={(event) => onhistory(false, event)}
    use:longPress={(event) => onhistory(false, event)}
  >
    <Glyph icon={ArrowLeft} />
  </button>

  <button
    class="orden-glyph"
    {@attach shortcuts.tip('Forward', 'app.forward')}
    aria-label="Forward"
    disabled={!page.forward}
    onclick={(event) => onstep('forward', event)}
    use:middleOpens={(event) => onstep('forward', event)}
    oncontextmenu={(event) => onhistory(true, event)}
    use:longPress={(event) => onhistory(true, event)}
  >
    <Glyph icon={ArrowRight} />
  </button>

  <button
    class="orden-glyph"
    {@attach page.loading ? shortcuts.tip('Stop', 'web.stop') : shortcuts.tip('Reload', 'web.reload')}
    aria-label={page.loading ? 'Stop' : 'Reload'}
    onclick={(event) => onstep(page.loading ? 'stop' : 'reload', event)}
    use:middleOpens={(event) => onstep('reload', event)}
  >
    {#key page.loading}
      <svg viewBox="0 0 24 24" aria-hidden="true" in:scale={{ start: 0.6, duration: dur(120), easing: cubicOut }}>
        {#each page.loading ? X : RotateCw as [tag, attrs], index (index)}
          <svelte:element this={tag} {...attrs} />
        {/each}
      </svg>
    {/key}
  </button>

  <button
    class="orden-glyph site"
    data-opens="site"
    title="Site information"
    aria-label="Site information"
    aria-haspopup="dialog"
    disabled={page.url === null || !isWebAddress(page.url)}
    onclick={onsite}
  >
    {#if mark && marked}
      <img
        class="mark"
        src={mark}
        data-ink={inkOf(mark, !page.inPrivate)}
        alt=""
        draggable="false"
        onerror={() => (marked = false)}
      />
    {:else}
      <Glyph icon={isOwnPage(page.url) ? MARKS.history : page.url?.startsWith('https:') ? LOCK_MARK : Globe} />
    {/if}
  </button>

  {#if page.inPrivate}
    <span class="privately"><PrivateMark large /></span>
  {/if}

  <AddressField
    bind:this={field}
    {resting}
    {book}
    address={resting}
    held={page}
    onenter={(said: string, aside: boolean, typed: string) => onaddress(meantBy(said, page.url), aside, typed)}
    onnote={page.inPrivate ? undefined : onnote}
    {ontyping}
  />

  {#if locked}
    <button class="held" title={locked === 'archived' ? 'Unarchive this page' : 'Unlock this page'} onclick={onunlock}>
      <Glyph icon={LOCK_MARK} />
      <span>{locked === 'archived' ? 'Archived' : 'Locked'}</span>
    </button>
  {/if}

  {#if extending}
    <ExtensionButtons {...extending} />
  {/if}

  {#if isDesktop}
    <button
      class="orden-glyph saving"
      data-opens="downloads"
      data-tab={tab}
      class:is-on={progress !== null}
      title="Downloads"
      aria-label="Downloads"
      aria-haspopup="dialog"
      onclick={ondownloads}
    >
      <Glyph icon={ArrowDownToLine} />
      {#if progress !== null}
        <svg class="ring" class:sweeping={progress === 'unknown'} viewBox="0 0 24 24" aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="10"
            stroke-dasharray={RING}
            stroke-dashoffset={RING * (1 - (progress === 'unknown' ? 0.25 : progress))}
          />
        </svg>
      {/if}
    </button>
  {/if}

  <button class="orden-glyph" title="More" aria-label="More" aria-haspopup="menu" onclick={onmenu}>
    <Glyph icon={Ellipsis} />
  </button>
</div>

<style>
  .held {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    font: var(--text-sm) / 1 var(--font-ui);
    color: var(--muted);
    cursor: default;
  }
  .held:hover {
    background: var(--surface-hover);
    color: var(--text);
  }
  .webbar {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    background: var(--web-ground, var(--surface));
    border-bottom: 1px solid var(--line);
    transition:
      background-color var(--dur-slow) var(--ease-out),
      border-color var(--dur-slow) var(--ease-out);
  }
  .webbar.alone {
    row-gap: 0;
  }
  .webbar.alone::before {
    content: '';
    order: 1;
    flex: 1 1 0;
  }
  .webbar.alone > :global(.field) ~ :global(*) {
    order: 2;
  }
  .webbar.alone::after {
    content: '';
    order: 3;
    flex-basis: 100%;
    height: var(--space-1);
  }
  .webbar.alone > :global(.field) {
    order: 4;
  }
  .webbar.grounded {
    border-bottom-color: transparent;
  }
  .site {
    margin-inline-start: var(--space-1);
  }
  .privately {
    flex: none;
    display: flex;
    align-items: center;
    color: var(--muted-strong);
  }
  .mark {
    width: var(--icon-md);
    height: var(--icon-md);
    border-radius: var(--radius-sm);
  }
  .saving {
    position: relative;
  }
  .orden-glyph > .ring {
    position: absolute;
    top: 2px;
    left: 2px;
    width: calc(100% - 4px);
    height: calc(100% - 4px);
    transform: rotate(-90deg);
  }
  .ring > circle {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    transition: stroke-dashoffset var(--dur-base) var(--ease-out);
  }
  .orden-glyph > .ring.sweeping {
    animation: turn 1s linear infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    .orden-glyph > .ring.sweeping {
      animation: none;
    }
  }
  @keyframes turn {
    to {
      transform: rotate(1turn);
    }
  }
</style>
