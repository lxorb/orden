<script lang="ts">
  import BellIcon from 'lucide/dist/esm/icons/bell.mjs'
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import Pin from 'lucide/dist/esm/icons/pin.mjs'
  import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
  import Search from 'lucide/dist/esm/icons/search.mjs'
  import { host } from './host'
  import { may, type Message, type Notify } from '@orden/chats'
  import { LONGEST_TOPIC } from '@orden/chats/limits'
  import { localNumber } from '../../../platform/src/api'
  import { askToShow } from '../../../notify/src/api'
  import { type MenuEntry, menu, prompt, viewport } from '../../../ui-kit/src/api'
  import { bellRows } from '../bell'
  import { Avatar } from '../../../faces/src/api'
  import Bell from '../Bell.svelte'
  import { people } from '../../../accounts/src/api'
  import type { ChatPage } from './chat.svelte'
  import { Float, Glyph, type Box } from '../../../chat-kit/src/api'
  import { Mascot } from '../../../mascot/src/api'
  import ChatMark from './ChatMark.svelte'
  import { firstLine } from './body'
  import { accountOf, faceOf, nameOf } from './people'
  import { store } from './source.svelte'
  import { boxOf, tip } from './tips.svelte'

  const {
    page,
    space,
    named = null,
    membersOn = false,
    onmembers,
  }: {
    page: ChatPage
    space: string | null
    named?: string | null
    membersOn?: boolean
    onmembers: () => void
  } = $props()
  let writing = $state(false)
  let topic = $state('')
  let showing = $state<{ at: Box } | null>(null)
  let pinned = $state.raw<Message[]>([])
  let wide = $state(0)
  const TIGHT = 520
  const tight = $derived(viewport.touch && wide > 0 && wide < TIGHT)
  const meta = $derived(page.view.meta)
  const canTopic = $derived(may(page.view.role, 'topic', meta.posting))
  const ids = $derived(
    page.members.flatMap((one) => {
      const id = accountOf(one.who)
      return id ? [id] : []
    }),
  )
  const members = $derived(
    [...page.members].sort((a, b) => {
      const rank = (who: typeof a.who) => {
        const id = accountOf(who)
        const presence = id ? people.of(id)?.presence : undefined
        return presence === 'active' ? 0 : presence === 'away' ? 1 : 2
      }
      return (
        rank(a.who) - rank(b.who) ||
        nameOf(a.who, page.members, space).localeCompare(nameOf(b.who, page.members, space))
      )
    }),
  )
  $effect(() => {
    const list = ids
    return people.watch(() => list)
  })
  async function showPins(element: Element) {
    pinned = await page.pinned()
    showing = { at: boxOf(element) }
  }
  function startTopic() {
    if (!canTopic) return
    topic = meta.topic
    writing = true
  }
  async function pinnedRows(): Promise<MenuEntry[]> {
    const list = await page.pinned()
    if (!list.length) return [{ label: 'Nothing is pinned', icon: PinOff, disabled: true, run: () => undefined }]
    return list.map((one) => ({
      label: `${nameOf(one.author, page.members, space)}: ${firstLine(one.body) || '…'}`,
      icon: Pin,
      run: () => void page.jump(one.id),
    }))
  }
  async function askTopic() {
    const next = await prompt.ask({ title: 'Topic', value: meta.topic, confirmLabel: 'Save' })
    if (next !== null && next.trim() !== meta.topic) page.topic(next.trim())
  }
  function showMore(event: MouseEvent) {
    const entry = page.entry
    menu.show(event, [
      { label: 'Search this chat', icon: Search, run: () => page.search() },
      { label: 'Pinned', icon: Pin, run: () => undefined, more: pinnedRows },
      ...(entry
        ? [
            {
              label: 'Notifications',
              icon: BellIcon,
              run: () => undefined,
              more: () => {
                askToShow()
                return Promise.resolve(
                  bellRows(entry.notify, entry.mutedUntil, entry.members, Date.now(), (notify, mutedUntil) => {
                    void store().notifyFor(page.id, notify, mutedUntil)
                  }),
                )
              },
            },
          ]
        : []),
      ...(canTopic ? [{ label: 'Topic', icon: Pencil, run: () => void askTopic() }] : []),
    ])
  }
  function keepTopic() {
    writing = false
    if (topic.trim() !== meta.topic) page.topic(topic.trim())
  }
</script>

<header class="head" class:tight bind:clientWidth={wide}>
  {#if host().back?.shown()}
    <button type="button" class="orden-glyph back" aria-label="Back" data-chat-back onclick={() => host().back?.go()}
      ><Glyph name="left" /></button
    >
  {/if}
  <span class="mark"><ChatMark path={page.entry?.path} /></span>
  <h2 class="name">{page.entry?.name ?? named ?? ''}</h2>
  {#if tight}
    <span class="grow"></span>
  {:else if writing}
    <!-- svelte-ignore a11y_autofocus -->
    <input
      class="topic-field"
      bind:value={topic}
      maxlength={LONGEST_TOPIC}
      aria-label="Topic"
      autofocus
      onblur={() => {
        if (writing) keepTopic()
      }}
      onkeydown={(event) => {
        if (event.key === 'Enter') keepTopic()
        else if (event.key === 'Escape') {
          event.stopPropagation()
          writing = false
        }
      }}
    />
  {:else}
    <button type="button" class="topic" class:empty={!meta.topic} disabled={!canTopic} onclick={startTopic}
      >{meta.topic || (canTopic ? 'Topic' : '')}</button
    >
  {/if}
  {#if !tight}<span class="grow"></span>{/if}
  <button
    type="button"
    class="people"
    class:on={membersOn}
    aria-label="Members"
    aria-pressed={membersOn}
    {@attach host().keyTip('Members', 'chat.members')}
    onclick={onmembers}
  >
    <span class="faces" aria-hidden="true">
      {#each members.slice(0, 3) as one (one.who)}
        <span class="face"><Avatar face={faceOf(one.who, page.members, space)} size={20} /></span>
      {/each}
    </span>
    <span class="count">{localNumber(page.view.members.length)}</span>
  </button>
  {#if tight}
    <button
      type="button"
      class="orden-glyph"
      aria-label="More"
      aria-haspopup="menu"
      data-chat-head-more
      onclick={showMore}><Glyph name="more" /></button
    >
  {:else}
    <button
      type="button"
      class="orden-glyph"
      aria-label="Pinned"
      aria-haspopup="dialog"
      use:tip={() => 'Pinned'}
      onclick={(event) => void showPins(event.currentTarget)}><Glyph name="pin" /></button
    >
    <Bell
      notify={page.entry?.notify ?? null}
      mutedUntil={page.entry?.mutedUntil ?? null}
      members={page.entry?.members ?? page.members.length}
      onchange={(notify: Notify | null, mutedUntil: number | null) =>
        void store().notifyFor(page.id, notify, mutedUntil)}
    />
    <button
      type="button"
      class="orden-glyph"
      aria-label="Search this chat"
      {@attach host().keyTip('Search this chat', 'chat.search')}
      onclick={() => page.search()}><Glyph name="search" /></button
    >
  {/if}
</header>

<Float at={showing?.at ?? null} end width="280px" label="Pinned" onclose={() => (showing = null)}>
  <div class="list orden-scrolls">
    {#if showing}
      {#each pinned as one (one.id)}
        <button
          type="button"
          class="pin"
          onclick={() => {
            showing = null
            void page.jump(one.id)
          }}
        >
          <strong>{nameOf(one.author, page.members, space)}</strong>
          <span>{firstLine(one.body) || '…'}</span>
        </button>
      {:else}
        <div class="none">
          <Mascot mood="sleepy" size={32} />
          <p>Nothing pinned yet</p>
        </div>
      {/each}
    {/if}
  </div>
</Float>

<style>
  .head {
    --glyph-size: 16px;
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 44px;
    padding: 0 var(--space-2) 0 var(--space-4);
    border-bottom: 1px solid var(--line);
    font-family: var(--font-ui);
  }
  .head.tight {
    --glyph-size: 20px;
    gap: var(--space-1);
    padding-inline-start: var(--space-2);
  }
  .back {
    color: var(--text);
  }
  .tight .name {
    min-width: auto;
    overflow: visible;
    overflow-wrap: break-word;
    white-space: normal;
  }
  .mark {
    flex: none;
    color: var(--muted);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    margin: 0;
    color: var(--text-strong);
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
    white-space: nowrap;
  }
  .topic,
  .topic-field {
    min-width: 0;
    max-width: 50%;
    flex: 0 1 auto;
    padding: 2px var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-sm);
    text-align: start;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .topic-field {
    flex: 1;
    max-width: none;
    border-color: var(--accent-line);
    background: var(--bg);
    color: var(--text);
    outline: none;
  }
  @media (hover: hover) {
    .topic:hover:not(:disabled) {
      border-color: var(--line);
    }
  }
  .topic.empty {
    opacity: 0.6;
  }
  .grow {
    flex: 1;
  }
  .people {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    height: var(--row-height);
    padding: 0 var(--space-2);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    transition: background var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .people:hover,
    .pin:hover {
      background: var(--surface-hover);
    }
  }
  .people.on {
    background: var(--surface-selected);
    color: var(--text);
  }
  .faces {
    display: inline-flex;
  }
  .face {
    display: inline-flex;
    border-radius: 50%;
    box-shadow: 0 0 0 1.5px var(--bg);
  }
  .face + .face {
    margin-inline-start: -6px;
  }
  .list {
    overflow-y: auto;
    padding: var(--space-1);
  }
  .pin {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: var(--space-2);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    text-align: start;
  }
  .pin span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted-strong);
  }
  .none {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-4) var(--space-3);
  }
  .none p {
    margin: 0;
    color: var(--muted);
    text-align: center;
  }
</style>
