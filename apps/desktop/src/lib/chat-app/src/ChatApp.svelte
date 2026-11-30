<script lang="ts">
  import type { Component } from 'svelte'
  import { account } from '../../accounts/src/api'
  import { Avatar } from '../../faces/src/api'
  import { BottomSheet, Select, SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { closeOnBack } from '../../ui-kit/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { type ChatNav, spaceGroups, WIDE } from './nav.svelte'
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
      ChatsPanel: Component
      ChatTab: Component<{ chat: string; message?: string | null }>
      SignIn: Component<{ name: string; alone: boolean; onsignedin: () => void }>
    }
  } = $props()
  const { Blocked, ChatsPanel, ChatTab, SignIn } = $derived(parts)
  let wide = $state(0)
  let settings = $state(false)
  const beside = $derived(wide >= WIDE)
  const me = $derived({
    name: account.name ?? '',
    avatar: account.user?.avatar ?? null,
    ...(account.user ? { key: account.user.id } : {}),
  })
  $effect(() => {
    nav.beside = beside
  })
  const signed = $derived(account.token !== null && account.guest === null)
  const groups = $derived(spaceGroups(account.spaces))
  const spaces = $derived(groups.flat())
  $effect(() => {
    if (signed) nav.settle(spaces.map((one) => one.id))
  })
  $effect(() => closeOnBack(signed && nav.deep && !beside && !settings, () => void nav.back()))
</script>

<svelte:window bind:innerWidth={wide} />

{#if !signed}
  <SignIn name="Orden Chat" alone={false} onsignedin={() => account.settled()} />
{:else}
  <div class="chat-app" class:beside data-chat-app={nav.chat === null ? 'list' : 'chat'}>
    {#if beside || nav.chat === null}
      <section class="list" data-chat-pane="list">
        <div class="space">
          <Select
            plain
            label="Space"
            value={nav.space ?? ''}
            options={spaces.map((space) => ({
              value: space.id,
              label: space.name,
              divided: groups[0].length > 0 && space === groups[1][0],
            }))}
            onchange={(next: string) => nav.show(next)}
          />
          <button
            type="button"
            class="me"
            aria-label="Settings"
            aria-haspopup="dialog"
            data-chat-settings-open
            onclick={() => (settings = true)}><Avatar face={me} size={32} /></button
          >
        </div>
        <ChatsPanel />
      </section>
    {/if}
    {#if nav.chat !== null}
      <main class="open" data-chat-pane="chat">
        {#key nav.chat}
          <ChatTab chat={nav.chat} message={nav.message} />
        {/key}
      </main>
    {/if}
    <OwnUndo />
  </div>
  <BottomSheet open={settings} label="Settings" onclose={() => (settings = false)}>
    <Settings {quiet} {Blocked} onclose={() => (settings = false)} />
  </BottomSheet>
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
  .open {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .beside .list {
    flex: 0 0 320px;
    border-inline-end: 1px solid var(--line);
  }
  .space {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: var(--touch-row, 56px);
    padding: 0 var(--space-1) 0 var(--space-3);
    font-size: var(--text-head, 1.125rem);
    font-weight: var(--weight-strong);
  }
  .me {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: inherit;
  }
</style>
