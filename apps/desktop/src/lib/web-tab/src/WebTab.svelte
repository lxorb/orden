<script module lang="ts">
  const privatePart = onceLoaded(() => import('./private'))
  const notesPart = onceLoaded(() => import('./web-notes'))
</script>

<script lang="ts">
  import { inkOf } from '../../glyphs/src/api'
  import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
  import ArrowRight from 'lucide/dist/esm/icons/arrow-right.mjs'
  import { onceLoaded, whenLoaded, settingsWindow, pressLoaded } from '@orden/contracts'
  import {
    dropOver,
    Cross,
    hear,
    overlays,
    menu,
    fullscreen,
    Door,
    keyElsewhere,
    together,
    Unloaded,
    held,
    Standing,
    toastDoor,
  } from '../../ui-kit/src/api'
  import { onMount, untrack } from 'svelte'
  import { agentMarks, workspace, tabAsk, type TabAsk } from '../../workspace/src/api'
  import { dur, fade, invoke, isDesktop, loadedFor, openExternal } from '../../platform/src/api'
  import { chrome, landed } from '../../theme/src/api'
  import { startup } from '../../launch/src/api'
  import { hiddenKinds, passOn } from '../../gates/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { emptySurface, findBar, passFill, takeoverBar } from '../../surfaces/src/api'
  import type { Tab } from '../../documents/src/api'
  import { favicon, plainOrigin } from '@orden/scan/web-address'
  import { isOwnPage } from '@orden/scan/own-pages'
  import { searchEngine } from './search-engine.svelte'
  import { unopened, upgradeOf, webAddress } from '@orden/scan/typed'
  import { unfill } from './unfill'
  import { type Look, showing } from './failed'
  import { Mascot } from '../../mascot/src/api'
  import type { ZoomStep } from './bar-keys'
  import { droppedOnPage, leftPage, overPage } from './carry-in'
  import { filling } from './filling.svelte'
  import { ALLOW, SANDBOX } from './frame'
  import { openHistory } from './history-open'
  import { keepNow, keepPage } from './keep'
  import { stepsTo, trailSteps, webRows, zoomed, type WebActions } from './menu'
  import { mute, muteSite } from './mute'
  import { zoomTo as zoomPageTo } from './zoom'
  import { hostOf, shownAddress } from '@orden/scan/visits'
  import { pages, siteMark, type Page, type Step } from './pages.svelte'
  import { seek, shut, sought } from './seek'
  import { focusOn } from './surface'
  import { siteOf } from './permissions.svelte'
  import { asideFor, isMuted, zoomOf } from './sites'
  import { movedOn } from './used'
  import { visited } from './visited'
  import { apartOf } from '@orden/scan/shortcut'
  import { clearingAsked } from './clearing-asked.svelte'
  import { passBubbles } from '../../pass-sync/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import WebBar from './WebBar.svelte'
  import WebDownloads from './WebDownloads.svelte'
  import WebExtensionPopup from './WebExtensionPopup.svelte'
  import WebExtensions from './WebExtensions.svelte'
  import { extensions, type Extension } from './extensions.svelte'
  import WebSite from './WebSite.svelte'
  import WebAsks from './WebAsks.svelte'
  import { handAppKeys } from './app-keys.svelte'
  import { cameFromAfter, focusBeside } from './keys'

  const { tab: given, focused, shown = true }: { tab: Tab; focused: boolean; shown?: boolean } = $props()
  const tab = untrack(() => given)
  const page = $derived(pages.of(tab.id))
  const locked = $derived(pageLock.state(tab.path))
  const still = new Standing<string>({ ms: 500 })
  untrack(() => page.live && page.shot && still.say(page.shot))
  let hole = $state<HTMLElement>()
  let broken = $state<string | null>(null)
  const holds = (node: HTMLElement) =>
    untrack(() => {
      hole = node
      const gone = page.standIn(node)
      return () => {
        hole = undefined
        gone()
      }
    })
  function keyboardInto(last: boolean) {
    workspace.activate(tab.id)
    focusOn(page.stance)
    void invoke('keyboard_into', { tab: tab.id, last }).catch(() => undefined)
  }
  $effect(() => {
    const slot = hole
    if (!slot) return
    slot.tabIndex = page.live && !card ? 0 : -1
    const into = (event: FocusEvent) => {
      if (!slot.matches(':focus-visible')) return
      keyboardInto(cameFromAfter(slot, event.relatedTarget))
    }
    return hear(slot, { focus: into })
  })
  const worn = $derived(agentMarks.on[tab.id] ?? null)
  let ready = $state(false)
  $effect(() => {
    if (page.life.at !== 'over' || page.load?.at !== 'failed' || page.load.why !== 'offline') return
    return hear(window, { online: () => void pages.step(tab.id, 'reload') })
  })
  const up = $derived(ready && shown ? hole : undefined)
  $effect(() => {
    const slot = up
    if (!slot) return
    untrack(() => {
      if (!page.live) page.own = apart
      void pages.show(tab.id, address)
    })
    return () => pages.hide(tab.id, slot)
  })
  $effect(() => {
    if (up && page.life.at === 'none') untrack(() => void pages.show(tab.id, address))
  })
  $effect(() => {
    if (!shown) untrack(left)
  })
  function left() {
    const held = pages.peek(tab.id)
    pages.typing(tab.id, false)
    closePopup()
    if (held) leave(held)
  }
  const layered = () => overlays.layers > 0 && !menu.open
  function leave(one: Page) {
    if (!one.filling) return
    one.filling = false
    unfill(tab.id)
    void filling.give(tab.id)
  }
  const address = $derived(page.url ?? tab.address ?? workspace.webAddressOf(tab) ?? '')
  const seen = $derived(isDesktop && page.load ? showing(page.load, plainOrigin(address)) : null)
  const card = $derived(seen?.as === 'card' ? seen : null)
  $effect(() => {
    const covered = card !== null
    untrack(() => page.put({ covered }))
  })
  const own = $derived(isOwnPage(address))
  const choosing = $derived(workspace.isNewTab(tab))
  $effect(() => {
    if (!own) return
    untrack(() => {
      page.url = address
      page.title = 'History'
      page.icon = null
    })
  })
  const apart = $derived(apartOf(tab))
  $effect(() => {
    const now = apart
    untrack(() => pages.keepsOwn(tab.id, now))
  })
  onMount(() => {
    handAppKeys()
    let unheard: (() => void) | null = null
    let gone = false
    if (isDesktop) {
      void extensions.start()
      void import('../../windows/src/api')
        .then(({ hearHere }) =>
          Promise.all([
            hearHere('orden://keyboard-left-page', (said) => {
              if (said.tab !== tab.id) return
              if (page.filling) keyboardInto(!said.next)
              else if (hole) focusBeside(hole, said.next)
            }),
            hearHere('orden://extension-key', ({ tab: over, id, command }) => {
              const one = over === tab.id && extensions.list.find((each) => each.id === id)
              if (!one) return
              if (command === '_execute_action') void pressExtension(one, null)
              else void extensions.command(id, over, command)
            }),
          ]),
        )
        .then((stop) => {
          if (gone) together(...stop)()
          else unheard = together(...stop)
        })
        .catch(() => undefined)
    }
    void startup.turn('rooms').then(() => (ready = isDesktop && !gone))
    const unwatch = overlays.watch(() => {
      if (layered()) leave(page)
    })
    return () => {
      gone = true
      unheard?.()
      unwatch()
      if (tab.path !== null) keepNow(tab.path)
      left()
    }
  })
  $effect(() => {
    const said = page.notice
    if (said === null) return
    const gone = setTimeout(() => {
      if (page.notice === said) page.notice = null
    }, 4000)
    return () => clearTimeout(gone)
  })
  const way = new Standing<string>({ ms: 5000 })
  const tellWay = () => way.say(`${hostOf(address) ?? 'This page'} is full screen. Hold Esc to leave.`)
  $effect(() => {
    const on = page.filling
    untrack(() => {
      if (on) {
        void toastDoor.ask()
        tellWay()
      }
      if (on && layered()) return leave(page)
      void (on ? filling.take(tab.id) : filling.give(tab.id))
    })
    if (!on) return
    const escaped = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || overlays.depth > 0) return
      event.preventDefault()
      event.stopPropagation()
      leave(page)
      workspace.activate(tab.id)
    }
    return hear(window, { keydown: escaped }, true)
  })
  let whole = false
  $effect(() => {
    const on = fullscreen.on
    if (whole && !on) untrack(() => leave(page))
    whole = on
  })
  $effect(() => {
    const here = site
    if (!page.live || page.loading || !here) return
    untrack(() => {
      const aside = asideFor(tab.id, page)
      page.zoom = zoomOf(here, aside)
      void pages.zoom(tab.id, page.zoom)
      mute(tab.id, page, isMuted(here, aside))
    })
  })
  $effect(() => {
    if (page.url !== null && page.url !== tab.address) workspace.webWalked(tab, page.url)
  })
  $effect(() => {
    if (movedOn(page.landed, page.url)) untrack(() => workspace.keep(tab.id))
  })
  $effect(() => {
    const title = page.title
    untrack(() => workspace.webNamed(tab, title))
  })
  $effect(() => {
    page.path = tab.path
  })
  $effect(() => {
    const url = page.url
    const icon = page.kept
    const path = tab.path
    if (url === null || path === null || locked !== null) return
    untrack(() =>
      keepPage({
        path,
        text: () => tab.doc,
        url,
        icon,
      }),
    )
  })
  type Sheet = 'site' | 'downloads' | 'extensions'
  let sheet = $state<Sheet | null>(null)
  function closePopup() {
    if (extensions.popped?.tab === tab.id) extensions.close()
  }
  function show(next: Sheet | null) {
    closePopup()
    sheet = next
  }
  const turn = (one: Sheet) => show(sheet === one ? null : one)
  $effect(() => {
    if (extensions.shownIn !== tab.id) return
    untrack(() => {
      extensions.shownIn = null
      const anchor = root?.querySelector<HTMLElement>('[data-opens="extensions"]')
      hangs = anchor ? under(anchor) : 0
      show('extensions')
    })
  })
  let hangs = $state(0)
  let opener = $state<HTMLElement | null>(null)
  let head = $state<HTMLElement>()
  let root = $state<HTMLElement>()
  const store = loadedFor(
    () => (isDesktop && page.url ? page.url : null),
    (url) => extensions.named(url),
  )
  const onStore = $derived(store.now?.value ?? null)
  const addable = $derived(
    onStore !== null && !extensions.list.some((one) => one.id === onStore || one.addon === onStore) ? onStore : null,
  )
  $effect(() => {
    if (isDesktop && passOn())
      return whenLoaded(
        () => import('../../pass-sync/src/api'),
        ({ autofill }) => void autofill.start(),
      )
  })
  const passBubble = $derived(passOn() ? passBubbles.of(tab.id) : null)
  function under(anchor: HTMLElement): number {
    const bar = head?.getBoundingClientRect()
    const button = anchor.getBoundingClientRect()
    return bar ? Math.max(0, bar.right - button.right) : 0
  }
  async function pressExtension(one: Extension, anchor: HTMLElement | null) {
    sheet = null
    if (one.popup) {
      if (anchor) hangs = under(anchor)
      opener = anchor ?? head?.querySelector<HTMLElement>(`[data-extension="${CSS.escape(one.id)}"]`) ?? null
      extensions.open(one.id, tab.id)
      return
    }
    const options = await extensions.press(one, tab.id)
    if (options) workspace.openPage(options, 'front', tab.id)
  }
  const site = $derived(siteOf(page.url))
  const takeover = $derived(agentMarks.takeovers[tab.id] ?? null)
  $effect(() => {
    if (!page.find.asked || page.loading) return
    untrack(() => seek(tab.id, page, page.find.query, 'fresh'))
  })
  function onKeydown(event: KeyboardEvent) {
    if (!focused || !isDesktop || !page.live) return
    if (event.defaultPrevented || keyElsewhere(event, root)) return
    const either = (id: string) => shortcuts.pressed(id, event) || shortcuts.pressed(`${id}.alt`, event)
    const look = shortcuts.pressed('edit.find', event)
      ? 'find'
      : either('edit.find-next')
        ? 'next'
        : either('edit.find-previous')
          ? 'previous'
          : null
    if (look) {
      event.preventDefault()
      sought(tab.id, page, look)
    } else if (either('web.devtools')) {
      event.preventDefault()
      void invoke('web_devtools', { tab: tab.id }).catch(() => undefined)
    } else if (shortcuts.pressed('web.mute', event)) {
      event.preventDefault()
      void muteSite(tab.id, !page.muted)
    }
  }
  async function showTrail(forward: boolean, event: MouseEvent) {
    event.preventDefault()
    const { urls, at } = await pages.trail(tab.id)
    const rows = trailSteps(urls, at, forward).map(({ url, by }) => ({
      label: visited.titleOf(url) || shownAddress(url),
      icon: forward ? ArrowRight : ArrowLeft,
      run: () => void walkTo(url, forward ? at + by : at - by),
    }))
    menu.show('outside', event, rows, { title: forward ? 'Forward' : 'Back' })
  }
  async function walkTo(url: string, place: number) {
    const { urls, at } = await pages.trail(tab.id)
    const by = stepsTo(urls, at, url, place)
    if (by !== 0) await pages.step(tab.id, by > 0 ? 'forward' : 'back', Math.abs(by))
  }
  function zoomTo(factor: number) {
    zoomPageTo(tab.id, page, factor)
  }
  const actions: WebActions = {
    newTab: () => workspace.newTab(tab.paneId),
    get newPrivate() {
      return hiddenKinds.offers('private')
        ? () => void pressLoaded(privatePart).then(({ openPrivate }) => openPrivate())
        : undefined
    },
    history: () => openHistory(tab),
    clearData: () => (clearingAsked.tab = tab.id),
    bookmarks: () => workspace.showPanel('tree'),
    zoom: (factor: number) => {
      zoomTo(factor)
      menu.replace(webRows(page, factor, actions))
    },
    fullScreen: () => {
      workspace.activate(tab.id)
      void fullscreen.toggle(workspace.panes)
    },
    print: () => void pages.print(tab.id),
    find: isDesktop ? () => (page.find.asked = {}) : undefined,
    get lock() {
      const path = tab.path
      if (path === null || locked === 'archived' || (locked === null && !pageLock.lockable(path))) return undefined
      const on = locked === 'locked'
      const turned = () => menu.replace(webRows(page, page.zoom, actions))
      return {
        locked: on,
        run: () => {
          if (on) void pageLock.unlock(path).then(turned)
          else {
            pageLock.lock(path)
            turned()
          }
        },
      }
    },
    settings: () => settingsWindow().show(),
  }
  const webClear = held(() => import('./WebClear.svelte'))
  const webHistory = held(() => import('./WebHistory.svelte'))
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet acts(look: Look, small: boolean)}
  {#each look.acts as act (act)}
    <button class="orden-button" class:is-quiet={small || act === 'stop'} onclick={() => void pages.step(tab.id, act)}>
      {act === 'stop' ? 'Stop' : 'Try again'}
    </button>
  {/each}
{/snippet}
{#snippet told(look: Look)}
  <div class="card">
    <Mascot mood={look.mood} />
    <p class="name">{look.line}</p>
    <p class="site">{address}</p>
    <div class="rows">{@render acts(look, false)}</div>
  </div>
{/snippet}

<div class="web" bind:this={root}>
  <div class="head" class:gone={fullscreen.hides} bind:this={head}>
    <WebBar
      {page}
      tab={tab.id}
      blank={address === ''}
      {shown}
      ground={chrome.barOf(tab.id)}
      theme={chrome.barTheme(tab.id)}
      {focused}
      onstep={(step: Step, press?: MouseEvent) => {
        const ask = press ? tabAsk(press) : 'plain'
        if (step === 'back') workspace.goBack(tab.id, ask)
        else if (step === 'forward') workspace.goForward(tab.id, ask)
        else if (step === 'reload' && ask !== 'plain' && page.url !== null) workspace.openPage(page.url, ask, tab.id)
        else void pages.step(tab.id, step)
      }}
      onhistory={showTrail}
      onaddress={(said: string, aside: boolean, typed: string) => {
        const url = webAddress(said, searchEngine.url)
        if (!url) {
          const why = unopened(said)
          if (why === 'own page') actions.history()
          else if (why === 'file') page.notice = 'That file could not be read'
          else if (why === 'link') page.notice = 'that link could not be followed'
          return
        }

        if (!page.inPrivate) visited.typed(url)
        const upgrade = upgradeOf(typed || said, url)
        if (aside) {
          const opened = workspace.openPage(url, 'front', tab.id)
          if (opened) pages.of(opened).upgrade = upgrade
          return
        }
        void pages.go(tab.id, url, upgrade)
        void workspace.webAimed(tab, url)
      }}
      {locked}
      onunlock={() => tab.path && void pageLock.unlock(tab.path, { ask: true })}
      onnote={(path: string) => void pressLoaded(notesPart).then((one) => one.openWebNote(workspace, tab, path))}
      onmenu={(event: MouseEvent) =>
        menu.show('outside', event, webRows(page, page.zoom, actions), { title: 'Website' })}
      onsite={() => turn('site')}
      ondownloads={() => turn('downloads')}
      ontyping={(on: boolean) => pages.typing(tab.id, on)}
      onzoom={(step: ZoomStep) => zoomTo(step === 'reset' ? 1 : zoomed(page.zoom, step === 'in'))}
      onbrowser={(which: 'history' | 'clear') => (which === 'history' ? actions.history() : actions.clearData())}
      extending={isDesktop
        ? {
            addable,
            open: extensions.popped?.tab === tab.id ? extensions.popped.id : null,
            onpress: (id: string, anchor: HTMLElement) => {
              const one = extensions.list.find((each) => each.id === id)
              if (one) void pressExtension(one, anchor)
            },
            onlist: (anchor: HTMLElement) => {
              hangs = under(anchor)
              turn('extensions')
            },
            onadd: () => {
              if (page.url) void extensions.installFrom(tab.id, page.url)
            },
          }
        : null}
    />

    {#if page.notice !== null}
      <p class="waiting orden-quiet" transition:fade={{ duration: dur(140) }}>
        {page.notice}
      </p>
    {/if}

    {#if seen?.as === 'note'}
      <div class="unplayable" role="status" transition:fade={{ duration: dur(140) }}>
        <p>{seen.line}</p>
        {@render acts(seen, true)}
      </div>
    {/if}
    {#snippet strip(said: string, label: string, open: () => void, close: () => void)}
      <div class="unplayable" role="status" transition:fade={{ duration: dur(140) }}>
        <p>{said}</p>
        <button class="orden-button is-quiet" onclick={open}>{label}</button>
        <button class="orden-glyph" aria-label="Close" title="Close" onclick={close}>
          <Cross small />
        </button>
      </div>
    {/snippet}
    {#if page.blocked}
      {@render strip(
        'Pop-up blocked',
        'Open',
        () => pages.openBlocked(tab.id),
        () => (page.blocked = null),
      )}
    {/if}
    {#if page.unplayable}
      {@render strip(
        "This media can't play here",
        'Open in the browser',
        () => void openExternal(page.at ?? address),
        () => (page.unplayable = false),
      )}
    {/if}

    {#if sheet === 'site' && page.url !== null}
      <WebSite url={page.url} {site} tab={tab.id} privately={page.inPrivate} onclose={() => (sheet = null)} />
    {:else if sheet === 'downloads'}
      <WebDownloads onclose={() => (sheet = null)} />
    {:else if extensions.popped?.tab === tab.id}
      {#key extensions.popped.id}
        <WebExtensionPopup popped={extensions.popped} right={hangs} from={opener} />
      {/key}
    {:else if sheet === 'extensions'}
      <WebExtensions
        right={hangs}
        onpress={(one: Extension) => void pressExtension(one, null)}
        onclose={() => (sheet = null)}
      />
    {:else}
      <Door open={passBubble !== null} load={() => passFill()}>
        {#snippet children(PassFill)}<PassFill tab={tab.id} {focused} />{/snippet}
      </Door>
    {/if}
  </div>

  {#if takeover}
    {#await takeoverBar() then TakeoverBar}
      <TakeoverBar id={takeover.id} reason={takeover.reason} />
    {:catch}
      <Unloaded />
    {/await}
  {/if}

  {#if page.find.asked}
    {#await findBar() then FindBar}
      <FindBar
        asked={page.find.asked}
        query={page.find.query}
        count={page.find.count}
        current={page.find.at}
        onstep={(by: number) => seek(tab.id, page, page.find.query, by > 0 ? 'next' : 'previous')}
        onclose={() => shut(tab.id, page)}
        onquery={(typed: string) => seek(tab.id, page, typed, 'fresh')}
      />
    {:catch}
      <Unloaded />
    {/await}
  {/if}

  {#if clearingAsked.tab === tab.id}
    {#await webClear() then WebClear}
      <WebClear apart={pages.apart()} onclose={() => (clearingAsked.tab = null)} />
    {:catch}
      <Unloaded />
    {/await}
  {/if}

  {#if choosing}
    {#await emptySurface() then NewHere}
      <NewHere paneId={tab.paneId} chosenOn={tab.id} />
    {:catch}
      <Unloaded />
    {/await}
  {:else if own}
    {#await webHistory() then WebHistory}
      <WebHistory
        {focused}
        {shown}
        onopen={(url: string, ask: TabAsk) => {
          if (ask === 'plain') void pages.go(tab.id, url)
          else workspace.openPage(url, ask, tab.id)
        }}
        onclear={() => (clearingAsked.tab = tab.id)}
      />
    {:catch}
      <Unloaded />
    {/await}
  {:else if card && page.life.at === 'over'}
    {@render told(card)}
  {:else if isDesktop}
    <div
      class="hole"
      role="presentation"
      data-web-tab={tab.id}
      data-entry={page.live ? '' : undefined}
      class:acted={worn !== null}
      class:resting={worn?.stopped}
      style:--agent={worn?.colour}
      class:filling={page.filling}
      class:covered={card !== null}
      {@attach holds}
      onfocusin={() => {
        if (!focused) workspace.activate(tab.id)
      }}
      onmousedown={(event) => {
        event.preventDefault()
        workspace.activate(tab.id)
      }}
      use:dropOver={(event) => hole && overPage(tab.id, hole, event, page.zoom)}
      ondragleave={() => leftPage(tab.id)}
      ondrop={(event) => hole && droppedOnPage(tab.id, hole, event, page.zoom)}
    >
      {#if still.now}<img src={still.now} alt="" decoding="sync" draggable="false" {@attach still.card} />{/if}
      {#if card}{@render told(card)}{/if}
      {#if page.filling}
        {@const Toast = toastDoor.one}
        <div class="edge" role="presentation" onpointerenter={tellWay}></div>
        {#if Toast && way.now}
          <div class="way" {@attach way.card}><Toast words={way.now} at="center" role="status" /></div>
        {/if}
      {/if}
      {#if workspace.panes.dragging}<div class="cover"></div>{/if}
    </div>
    <WebAsks tab={tab.id} {focused} />
  {:else if page.framing === 'frame' && address}
    <iframe
      class="framed"
      data-web-tab={tab.id}
      onload={() => landed(tab.id)}
      class:acted={worn !== null}
      class:resting={worn?.stopped}
      style:--agent={worn?.colour}
      title={page.title || plainOrigin(address)}
      src={address}
      sandbox={SANDBOX}
      allow={ALLOW}
      referrerpolicy="origin"
    ></iframe>
  {:else}
    <div class="card" class:acted={worn !== null} class:resting={worn?.stopped} style:--agent={worn?.colour}>
      {#if address}
        {@const mark = siteMark(page.icon, address) ?? favicon(address)}
        {#if mark && mark !== broken}
          <img
            class="mark"
            src={mark}
            data-ink={inkOf(mark, !page.inPrivate)}
            alt=""
            draggable="false"
            onerror={() => (broken = mark)}
          />
        {/if}
        <p class="name">{page.title || plainOrigin(address)}</p>
        <p class="site">{address}</p>

        <div class="rows">
          <button class="orden-button" onclick={() => (page.framing = 'frame')}> Show it here </button>
          <button class="orden-button is-quiet" onclick={() => void openExternal(address)}>
            Open in the browser
          </button>
        </div>
      {:else}
        <p class="site">Address</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .web {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .head {
    position: relative;
    z-index: var(--z-raised);
    flex: none;
  }
  .head.gone {
    display: none;
  }
  .hole {
    position: relative;
    isolation: isolate;
    background: var(--bg);
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .waiting {
    padding: var(--space-1) var(--space-3);
    font-family: var(--font-ui);
  }
  .unplayable {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-bottom: 1px solid var(--line);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .unplayable p {
    flex: 1;
    min-width: 0;
    margin: 0;
    color: var(--muted);
  }
  .hole.filling {
    position: fixed;
    inset: 0;
    z-index: var(--z-stage);
  }
  .hole > :global(embed) {
    display: block;
    width: 100%;
    height: 100%;
    outline: none;
  }
  .hole.covered > :global(embed) {
    position: absolute;
    inset: 0;
  }
  .cover {
    position: absolute;
    inset: 0;
  }
  .hole > img {
    position: absolute;
    z-index: var(--z-under);
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .edge,
  .way {
    position: absolute;
    inset: 0 0 auto;
  }
  .edge {
    height: 2px;
  }
  .way {
    top: var(--space-6);
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    pointer-events: none;
  }
  .framed {
    flex: 1;
    min-height: 0;
    width: 100%;
    border: none;
    background: var(--bg);
  }
  .hole,
  .framed,
  .card {
    outline: 2px solid transparent;
    outline-offset: -2px;
    transition: outline-color var(--dur-base) var(--ease-out);
  }
  .acted {
    outline-color: var(--agent);
  }
  .acted.resting {
    outline-color: var(--muted);
  }
  .card {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
    color: var(--muted);
    font-family: var(--font-ui);
    text-align: center;
  }
  .mark {
    width: calc(var(--icon-lg) * 2);
    height: calc(var(--icon-lg) * 2);
    border-radius: var(--radius-row);
  }
  .name {
    margin: 0;
    color: var(--text-strong);
    font-size: var(--text-row);
  }
  .rows {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    justify-content: center;
  }
  .site {
    margin: 0;
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
</style>
