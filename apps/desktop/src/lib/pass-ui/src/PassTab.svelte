<script lang="ts">
  import { blank } from '@orden/pass/envelope'
  import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
  import KeyRound from 'lucide/dist/esm/icons/key-round.mjs'
  import { onMount, type Snippet, tick, untrack } from 'svelte'
  import { BackLayer, reloading, tabKeys } from '../../ui-kit/src/api'
  import { dur, fade } from '../../platform/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import type { Tab } from '../../documents/src/api'
  import Act from './Act.svelte'
  import AdoptSheet from './AdoptSheet.svelte'
  import { asked, pass, PassUi, flagName } from '../../pass-sync/src/api'
  import ChangePassword from './ChangePassword.svelte'
  import Gate from './Gate.svelte'
  import Generator from './Generator.svelte'
  import Glyph from './Glyph.svelte'
  import HistorySheet from './HistorySheet.svelte'
  import ItemEdit from './ItemEdit.svelte'
  import ItemView from './ItemView.svelte'
  import LinkSheet from './LinkSheet.svelte'
  import LinksPage from './LinksPage.svelte'
  import Monitor from './Monitor.svelte'
  import MoveSheet from './MoveSheet.svelte'
  import PassList from './PassList.svelte'
  import PassLock from './PassLock.svelte'
  import PassSettings from './PassSettings.svelte'
  import PassSide from './PassSide.svelte'
  import RecoveryKit from './RecoveryKit.svelte'
  import Setup from './Setup.svelte'
  import ShareSheet from './ShareSheet.svelte'
  import VaultSheet from './VaultSheet.svelte'

  const { tab, focused = false, corner }: { tab: Tab | null; focused?: boolean; corner?: Snippet<[PassUi]> } = $props()
  const ui = new PassUi(untrack(() => tab))
  let width = $state(1200)
  let recovery = $state<string | null>(null)
  const columns = $derived(width >= 900 ? 3 : width >= 600 ? 2 : 1)
  const page = $derived(ui.view.page)
  const flagged = $derived(page === 'monitor' && ui.flag !== null)
  const wide = $derived((page === 'monitor' && !flagged) || page === 'settings' || page === 'links')
  const item = $derived(ui.shownItem)
  onMount(() => {
    void pass.start()
    const free = reloading.holds(() => ui.unsaved)
    return () => {
      free()
      ui.gone()
    }
  })
  $effect(() => {
    if (pass.state === 'locked') recovery = null
  })
  $effect(() => {
    if (pass.state === 'open') ui.sealing = pass.sealer()
  })
  $effect(() => {
    const isOpen = pass.state === 'open'
    const { waiting } = ui
    untrack(() => (isOpen ? ui.unlocked(waiting) : ui.locked()))
  })
  $effect(() => {
    if (pass.state !== 'open') return
    const intent = asked.intent
    if (intent === null) return
    untrack(() => {
      asked.take()
      if (intent === 'new-login') void ui.newItem(blank('login'))
      else ui.sheet = { kind: 'generator', use: null }
    })
  })
  $effect(() => {
    if (pass.state !== 'open' || !pass.conflict) return
    untrack(() => {
      ui.sheet ??= { kind: 'adopt' }
    })
  })
  async function search() {
    if (wide) await ui.goTo('items')
    else if (columns < 3 && step !== 'list') await ui.toList()
    await tick()
    ui.searchField?.focus()
  }
  function onkey(event: KeyboardEvent) {
    if (event.defaultPrevented || pass.state !== 'open' || recovery !== null) return
    if (shortcuts.pressed('pass.search', event)) {
      event.preventDefault()
      void search()
    } else if (shortcuts.pressed('pass.new-login', event)) {
      event.preventDefault()
      void ui.newItem(blank('login'))
    }
  }
  const step = $derived.by(() => {
    if (ui.editing) return 'item'
    return ui.column === 'item' && (wide || !item) ? 'list' : ui.column
  })
  const home = $derived(page === 'items' && ui.view.scope.kind === 'all')
  const goesBack = $derived.by(() => {
    if (columns < 3 && step === 'item') return () => ui.toList()
    if (ui.picked !== null && shows.list) return () => (ui.picked = null)
    if (flagged && (columns > 1 || step !== 'side')) return () => ui.leaveFlag()
    if (columns > 1 || (step === 'list' && home)) return null
    if (page !== 'items') return () => ui.goTo('items')
    if (step !== 'list') return () => (ui.column = 'list')
    return () => ui.choose({ kind: 'all' })
  })
  const shows = $derived.by(() => {
    if (columns === 3) return { side: true, list: !wide, item: true }
    if (columns === 2) return { side: true, list: step !== 'item' && !wide, item: step === 'item' || wide }
    return {
      side: step === 'side',
      list: step === 'list' && !wide,
      item: step === 'item' || (wide && step === 'list'),
    }
  })
</script>

{#snippet itemColumn()}
  {#if ui.editing}
    {#key ui.editing}
      <ItemEdit {ui} />
    {/key}
  {:else if item && (page === 'items' || flagged)}
    {#key item.id}
      <ItemView {ui} {item} stepped={columns < 3} />
    {/key}
  {:else}
    <div class="blank" in:fade={{ duration: dur(120) }}>
      <Glyph icon={KeyRound} />
    </div>
  {/if}
{/snippet}

{#snippet wideColumn()}
  {#if page === 'settings'}
    <PassSettings {ui} />
  {:else if page === 'links'}
    <LinksPage />
  {:else}
    <Monitor {ui} />
  {/if}
{/snippet}

<BackLayer open={goesBack !== null} onback={() => goesBack?.()}>
  <div
    class="pass"
    bind:clientWidth={width}
    data-region="editor"
    data-columns={columns}
    {@attach tabKeys(() => focused, onkey)}
  >
    {#if pass.state === 'locked'}
      <PassLock {focused} />
    {:else if recovery !== null}
      <RecoveryKit code={recovery} ondone={() => (recovery = null)} />
    {:else if pass.state === 'loading'}
      <div class="blank"></div>
    {:else if pass.state === 'new'}
      <Setup onmade={(code: string) => (recovery = code)} />
    {:else if pass.mustChangePassword}
      <Gate icon={KeyRound} title="Choose a new Pass password" line="You opened Pass with your recovery key.">
        <ChangePassword ondone={() => undefined} />
      </Gate>
    {:else}
      <div class="columns">
        {#if shows.side}
          <aside class="column side">
            <PassSide {ui} {corner} />
          </aside>
        {/if}
        {#if shows.list}
          <div class="column list" class:is-flagged={flagged}>
            {#if flagged && ui.flag}
              <PassList {ui} heading={{ title: flagName(ui.flag), ids: ui.flagged }} />
            {:else}
              <PassList {ui} stepped={columns === 1} />
            {/if}
          </div>
        {/if}
        {#if shows.item}
          <main class="column item" class:is-wide={wide}>
            {#if wide && columns === 1}
              <div class="wide-column">
                <Act icon={ArrowLeft} label="Back" onclick={() => (ui.column = 'side')} />
                <div class="wide-body">{@render wideColumn()}</div>
              </div>
            {:else if wide}
              {@render wideColumn()}
            {:else}
              {@render itemColumn()}
            {/if}
          </main>
        {/if}
      </div>
    {/if}
  </div>
</BackLayer>

{#if pass.state === 'open'}
  <Generator {ui} />
  <VaultSheet {ui} />
  <MoveSheet {ui} />
  <HistorySheet {ui} />
  <ShareSheet {ui} />
  <LinkSheet {ui} />
  <AdoptSheet {ui} />
{/if}

<style>
  .pass {
    position: relative;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--page-ground, var(--bg));
  }
  .pass :global([data-scrolls] > *) {
    flex-shrink: 0;
  }
  :global(main:has(.fab)) .pass :global([data-scrolls]),
  :global(main:has(.fab)) .pass :global(.side .foot) {
    padding-bottom: calc(var(--float-room) + var(--inset-bottom));
  }
  .columns {
    display: flex;
    height: 100%;
    min-height: 0;
  }
  .column {
    min-width: 0;
    height: 100%;
    overflow: hidden;
  }
  .side {
    flex: none;
    width: 236px;
    background: var(--page-ground, var(--surface));
    border-inline-end: 1px solid var(--line);
  }
  .list {
    flex: none;
    width: clamp(280px, 32%, 380px);
    border-inline-end: 1px solid var(--line);
  }
  .item {
    flex: 1;
  }
  [data-columns='2'] .list,
  [data-columns='1'] .list,
  [data-columns='1'] .side {
    flex: 1;
    width: auto;
    border-inline-end: none;
  }
  [data-columns='2'] .side {
    width: 208px;
    border-inline-end: 1px solid var(--line);
    flex: none;
  }
  .blank {
    height: 100%;
    display: grid;
    place-items: center;
    color: var(--surface-3);
  }
  .blank :global(.glyph) {
    width: 64px;
    height: 64px;
    stroke-width: 1.25;
  }
  .wide-column {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .wide-column > :global(.orden-glyph) {
    flex: none;
    margin: var(--space-2) var(--space-2) 0;
  }
  .wide-body {
    flex: 1;
    min-height: 0;
  }
  .pass :global([dir='auto']) {
    text-align: -webkit-match-parent;
    text-align: match-parent;
  }
  :global(.pass-card > .orden-section) {
    margin: 0;
    padding: var(--space-3) var(--space-3) var(--space-1);
  }
  :global(.pass-card),
  :global(.pass-stack) {
    border-radius: var(--radius-md);
    background: var(--surface-2);
    overflow: hidden;
  }
  :global(.pass-stack) {
    display: flex;
    flex-direction: column;
  }
  :global(.pass-stack.is-divided > :not(:first-child)),
  :global(.pass-line + .pass-line),
  :global(.pass-row + .pass-row) {
    border-top: 1px solid var(--line);
  }
  :global(.pass-stack.is-padded) {
    padding: var(--space-2) var(--space-3);
  }
  :global(.pass-line) {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--row-height);
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-row);
  }
  :global(.orden-setting.pass-row) {
    padding: var(--space-1) var(--space-3);
  }
  :global(.orden-setting.pass-row.is-roomy) {
    padding: var(--space-2) var(--space-3);
  }
  :global(.pass-form) {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  :global(.pass-form.is-sheet) {
    padding: 0 var(--space-2) var(--space-2);
  }
  :global(.pass-label) {
    font-size: var(--text-xs);
    color: var(--muted);
  }
</style>
