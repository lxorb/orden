<script lang="ts">
  import type { Component } from 'svelte'
  import User from 'lucide/dist/esm/icons/user.mjs'
  import { account } from '../../accounts/src/api'
  import { EmptyState, PhoneHeader, PhonePage, PushStack } from '../../phone-kit/src/api'
  import { SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { closeOnBack, DIVIDER, menu, SHARED_MARK } from '../../ui-kit/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { type ChatNav, listWidth, type Place, spaceGroups, WIDE } from './nav.svelte'
  import Settings from './Settings.svelte'

  const {
    nav,
    quiet,
    parts,
  }: {
    nav: ChatNav
    quiet: {
      readonly previews: boolean
      readonly sound: boolean
      setPreviews(on: boolean): void
      setSound(on: boolean): void
    }
    parts: {
      Blocked: Component
      ChatsPanel: Component<{ phone?: { activity: () => void; saved: () => void } | null }>
      ChatTab: Component<{ chat: string; message?: string | null; framed?: boolean }>
      Kept: Component<{ which: Place; roomy?: boolean }>
      SignIn: Component<{ name: string; alone: boolean; onsignedin: () => void }>
    }
  } = $props()
  const { Blocked, ChatsPanel, ChatTab, Kept, SignIn } = $derived(parts)
  const PLACES: Record<Place, string> = { activity: 'Activity', saved: 'Saved' }
  const places = { activity: () => (nav.place = 'activity'), saved: () => (nav.place = 'saved') }
  let wide = $state(0)
  let settings = $state(false)
  const beside = $derived(wide >= WIDE)
  const here = $derived(account.spaces.find((one) => one.id === nav.space)?.name ?? 'Chats')
  function spacesFrom(from: HTMLElement) {
    const box = from.getBoundingClientRect()
    const at = new MouseEvent('contextmenu', { clientX: box.left, clientY: box.bottom })
    const [own, shared] = groups
    const row = (space: (typeof spaces)[number]) => ({
      label: space.name,
      icon: own.includes(space) ? User : SHARED_MARK,
      checked: space.id === nav.space,
      run: () => nav.show(space.id),
    })
    menu.show(at, [...own.map(row), ...(own.length && shared.length ? [DIVIDER] : []), ...shared.map(row)], {
      title: 'Spaces',
      opener: from,
    })
  }
  $effect(() => {
    nav.beside = beside
  })
  const signed = $derived(account.token !== null && account.guest === null)
  const groups = $derived(spaceGroups(account.spaces))
  const spaces = $derived(groups.flat())
  $effect(() => {
    if (signed) nav.settle(spaces.map((one) => one.id))
  })
  $effect(() => closeOnBack(signed && settings, () => (settings = false)))
  $effect(() => closeOnBack(signed && nav.place !== null, () => (nav.place = null)))
  $effect(() => closeOnBack(signed && beside && nav.chat !== null, () => void nav.back(), true))
</script>

<svelte:window bind:innerWidth={wide} />

{#snippet list()}
  <section class="list" data-chat-pane="list" style:flex-basis={beside ? `${listWidth(wide)}px` : undefined}>
    <PushStack shown={settings ? true : null} onback={() => (settings = false)} name="you">
      {#snippet under()}
        <PushStack shown={nav.place} onback={() => (nav.place = null)} name="kept">
          {#snippet under()}
            <PhoneHeader
              title={here}
              onswitch={spaces.length > 1 ? spacesFrom : undefined}
              onyou={() => (settings = true)}
            />
            <div class="rooms"><ChatsPanel phone={places} /></div>
          {/snippet}
          {#snippet over(place: Place)}
            <PhonePage title={PLACES[place]} onback={() => (nav.place = null)} name={place}>
              <Kept which={place} roomy />
            </PhonePage>
          {/snippet}
        </PushStack>
      {/snippet}
      {#snippet over()}
        <Settings {quiet} {Blocked} onclose={() => (settings = false)} />
      {/snippet}
    </PushStack>
  </section>
{/snippet}
{#snippet open(chat: string)}
  <main class="open" data-chat-pane="chat">
    {#key chat}
      <ChatTab {chat} message={nav.message} framed />
    {/key}
  </main>
{/snippet}

{#if !signed}
  <SignIn name="Orden Chat" alone={false} onsignedin={() => account.settled()} />
{:else}
  <div class="chat-app" class:beside data-chat-app={nav.chat === null ? 'list' : 'chat'}>
    {#if beside}
      <div class="pair">
        {@render list()}
        {#if nav.chat !== null}
          {@render open(nav.chat)}
        {:else}
          <main class="open none" data-chat-pane="none"><EmptyState mood="sleepy" words="No chat open" /></main>
        {/if}
      </div>
    {:else}
      <PushStack shown={nav.chat} onback={() => void nav.back()} name="chat">
        {#snippet under()}{@render list()}{/snippet}
        {#snippet over(chat: string)}{@render open(chat)}{/snippet}
      </PushStack>
    {/if}
    <OwnUndo />
  </div>
  <SheetMenu />
  <SheetPrompt />
{/if}

<style>
  .chat-app {
    position: fixed;
    inset: 0 0 var(--keyboard, 0px);
    display: flex;
    padding: var(--inset-top, 0px) var(--inset-right, 0px) var(--inset-bottom, 0px) var(--inset-left, 0px);
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-ui);
  }
  .list,
  .open,
  .pair {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .pair {
    flex-direction: row;
  }
  .rooms {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 0 var(--space-1) var(--space-4);
    overflow: hidden auto;
    overscroll-behavior: contain;
  }
  .beside .list {
    flex: none;
    border-inline-end: 1px solid var(--line);
  }
  .none {
    align-items: center;
    justify-content: center;
  }
</style>
