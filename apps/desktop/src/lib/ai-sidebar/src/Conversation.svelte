<script lang="ts">
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import RotateCcwClock from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs'
  import { tick, untrack } from 'svelte'
  import { shownPath } from '@orden/markdown/shown'
  import Thinking from './Thinking.svelte'
  import { Attached } from '../../chat-kit/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { EditWords } from '../../ui-controls/src/api'
  import { dur, fade, fly } from '../../platform/src/api'
  import type { Place } from '../../windows/src/api'
  import { hear, scrollbar } from '../../ui-kit/src/api'
  import { settingsWindow } from '@orden/contracts'
  import { enlarge } from './enlarge'
  import type { ThreadHead, Turn } from '../../ai-providers/src/api'
  import { askingUnder, ordered } from '../../ai-providers/src/api'
  import Acts from './Acts.svelte'
  import { hasChatMenu, showChatMenu } from './chat-menu'
  import { type Act, copies, hasSaidMenu } from './said-menu'
  import { asksIn, chat, sourcesFor } from './chat-parts'
  import ChatRow from './ChatRow.svelte'
  import ChatWindow from './ChatWindow.svelte'
  import { hostHere } from './host'
  import Branches from './review/Branches.svelte'
  import ChangesCard from './review/ChangesCard.svelte'
  import Reply from './Reply.svelte'
  import Held from './Held.svelte'
  import HelperAsks from './HelperAsks.svelte'
  import Mark from './Mark.svelte'
  import { rise } from './motion'
  import Near from './Near.svelte'
  import Queue from './Queue.svelte'
  import { keepsSize, measureAgain } from './kept-size'
  import Sideways from './Sideways.svelte'
  import type { Told } from './told'
  import { unfolds } from './unfolds'
  import { pictureSrc } from './enlarge'
  import { EDIT } from './paths'
  import Waiting from './review/Waiting.svelte'

  const { ready }: { ready: boolean } = $props()
  let talk = $state<HTMLElement>()
  let lines = $state<HTMLElement>()
  let atEnd = $state(true)
  let seen = 0
  let aim = Infinity
  let tall = 0
  let unfolded = false
  const turns = $derived(chat.turns)
  const thread = $derived(chat.head ? chat.thread : null)
  const id = $derived(chat.head?.id ?? '')
  const running = $derived(chat.running.includes(id))
  const pending = $derived(chat.pending[id])
  const steering = $derived(chat.steering[id] ?? [])
  const last = $derived(turns.map((one) => one.role).lastIndexOf('model'))
  const asked = $derived(turns.filter((one) => one.role === 'you').length)
  const working = $derived(chat.working(id))
  const helpers = $derived(id ? askingUnder(chat.every, chat.states, id) : [])
  const hello = $derived(ready && !turns.length && pending === undefined && !running && !working)
  const chats = $derived(ordered(chat.heads, chat.states, chat.unread))
  let all = $state(false)
  let pointed = $state(-1)
  const recent = $derived(all ? chats : chats.slice(0, 3))
  let landed = $state('')
  function goTo(one: string) {
    landed = one
    return chat.openThread(one, false)
  }
  const here = hostHere()
  const parent = $derived.by(() => {
    const above = chat.head?.parent
    if (!above) return null
    const title = chat.threadOf(above)?.title ?? chat.every.find((one) => one.id === above)?.title
    return title === undefined ? null : { id: above, title }
  })
  function attachedOf(draft: Turn['draft']) {
    return (draft?.attachments ?? [])
      .filter((one) => !('cite' in one) && one.label !== 'selection')
      .map((one) => ({ label: shownPath(one.label), src: one.image ? pictureSrc(one.image) : null }))
  }
  const onWay = (words: string) => hasSaidMenu(() => ({ acts: words ? [copies(() => words)] : [], root: chat.root }))
  const REWIND = 'M2.4 6.5a4.1 4.1 0 1 0 1.2-2.9M2.4 2v2.6H5M6.5 4.4v2.3l1.6 1'
  function actsOn({ id, steered }: Turn, words: string): Act[] {
    if (!thread) return []
    return [
      ...(words ? [copies(() => words)] : []),
      ...(running || steered
        ? []
        : [
            { label: 'Edit', icon: Pencil, path: EDIT, run: () => chat.startEdit(id) },
            { label: 'Rewind', icon: RotateCcwClock, path: REWIND, run: () => chat.rewind(id) },
          ]),
    ]
  }
  const follows = (..._values: unknown[]) => undefined
  const FIRST_TURNS = 40
  const MORE_TURNS = 20
  const NEAR_TOP = 600
  const WIDTH_SETTLES = 200
  const starts: Record<string, number> = {}
  let moved = $state(0)
  const from = $derived.by(() => {
    follows(moved)
    const held = starts[id]
    if (held !== undefined && held < turns.length) return held
    if (!turns.length) return 0
    const start = Math.max(0, turns.length - FIRST_TURNS)
    starts[id] = start
    return start
  })
  const shown = $derived(from ? turns.slice(from) : turns)
  const asks = $derived(asksIn(id, shown))
  const told = $derived<Told>({ id, thread, turns, last, answer: chat.head?.answer, asks })
  let reaching = false
  async function earlier(box: HTMLElement) {
    if (!from || reaching) return
    reaching = true
    const below = box.scrollHeight - box.scrollTop
    starts[id] = Math.max(0, from - MORE_TURNS)
    moved++
    await tick()
    box.scrollTop = box.scrollHeight - below
    reaching = false
  }
  function toEnd(box: HTMLElement) {
    box.scrollTop = box.scrollHeight
    seen = box.scrollTop
  }
  function onScroll() {
    const box = talk
    if (!box || hello || box.scrollHeight < tall || (unfolded && box.scrollTop === seen)) return
    const top = box.scrollTop
    const left = box.scrollHeight - top - box.clientHeight
    const up = top < seen
    if (up) {
      unfolded = false
      aim = Infinity
    }
    if (left < 2 || top >= aim || (top > seen && left < 24)) atEnd = true
    else if (up) atEnd = false
    seen = top
    if (atEnd) aim = Infinity
    if (atEnd && left >= 24) toEnd(box)
    if (from && box.scrollTop < NEAR_TOP) void earlier(box)
  }
  function down() {
    if (!talk) return
    aim = talk.scrollHeight - talk.clientHeight - 24
    talk.scrollTo({ top: talk.scrollHeight, behavior: 'smooth' })
  }
  $effect(() => {
    follows(id)
    atEnd = true
    seen = 0
    aim = Infinity
    unfolded = false
    const box = talk
    const greeted = untrack(() => hello)
    void tick().then(() => {
      if (box && box === talk && !greeted) toEnd(box)
    })
  })
  $effect(() => {
    follows(asked, pending)
    if (unfolded) atEnd = true
    unfolded = false
  })
  function onUnfold(event: Event) {
    if (hello || !atEnd || !unfolds(event)) return
    atEnd = false
    unfolded = true
  }
  $effect(() => {
    const box = talk
    if (!box || !lines) return
    let shown = box.clientHeight > 0
    let followed = untrack(() => atEnd)
    let wide = box.clientWidth
    let again: ReturnType<typeof setTimeout> | undefined
    const sized = new ResizeObserver(() => {
      const now = box.clientHeight > 0
      const shrank = box.scrollHeight < tall
      tall = box.scrollHeight
      if (now && shown && shrank && tall - box.scrollTop - box.clientHeight < 2) atEnd = true
      if (!now && shown) followed = atEnd
      if (now && !hello && (shown ? atEnd : followed)) {
        toEnd(box)
        atEnd = true
      }
      shown = now
      if (now && box.clientWidth !== wide) {
        wide = box.clientWidth
        clearTimeout(again)
        again = setTimeout(() => measureAgain(box), WIDTH_SETTLES)
      }
    })
    sized.observe(box)
    sized.observe(lines)
    const unheard = hear(lines, { click: onUnfold }, true)
    return () => {
      unheard()
      sized.disconnect()
      clearTimeout(again)
    }
  })
  let looked = $state(0)
  $effect(() => {
    follows(looked, turns)
    if (!id || !chat.unread.has(id) || !atEnd) return
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return
    if (talk?.checkVisibility && !talk.checkVisibility()) return
    void chat.saw(id)
  })
</script>

<svelte:window onfocus={() => looked++} />
<svelte:document onvisibilitychange={() => looked++} />

{#snippet tools(acts: Act[])}
  {#if acts.length}
    <span class="tools"><Acts {acts} /></span>
  {/if}
{/snippet}

{#snippet said(turn: Turn, index: number, of: Told)}
  {#if turn.role === 'you'}
    {@const words = turn.draft?.text ?? ''}
    {@const editing = of.thread && !running && chat.editing?.id === turn.id ? chat.editing : null}
    {@const attached = attachedOf(turn.draft)}
    {@const acts = editing ? [] : of.id === id ? actsOn(turn, words) : []}
    <div
      class="said"
      class:steered={turn.steered}
      class:editing
      in:fly={landed === of.id ? { duration: 0 } : rise()}
      {@attach keepsSize}
      {@attach hasSaidMenu(() => ({ acts, root: chat.root }))}
    >
      {#if attached.length}
        <Held bare>
          <Attached mine items={attached} onopen={enlarge} />
          {#if !words}{@render tools(acts)}{/if}
        </Held>
      {/if}
      {#if editing}
        <EditWords
          roomy
          label="Send"
          text={editing.text}
          ontype={(text: string) => chat.saidEdit.type(id, text)}
          onsend={(text: string) => chat.resend(text)}
          oncancel={() => chat.saidEdit.end(id)}
        />
      {:else if words || !attached.length}
        <Held>
          <p class="bubble" dir="auto">{words}</p>
          {@render tools(acts)}
        </Held>
      {/if}
      {#if of.thread && !turn.steered && !editing}
        <Branches thread={of.thread} turn={turn.id} panel={chat} />
      {/if}
    </div>
  {:else}
    <Reply
      {turn}
      sources={sourcesFor(of.turns, index)}
      last={index === of.last}
      live={turn.id === of.answer}
      asks={of.asks}
    />
  {/if}
{/snippet}

{#snippet near(one: string)}
  <div class="talk is-near"><div class="lines"><Near id={one} {said} /></div></div>
{/snippet}

<div class="room">
  <Sideways {id} {chats} open={goTo} {near}>
    <div
      class="talk"
      class:following={atEnd}
      tabindex="-1"
      bind:this={talk}
      use:scrollbar
      onscroll={onScroll}
      {@attach (node: HTMLElement) => hear(node, { contextmenu: (event) => showChatMenu(event, id) })}
    >
      <div class="lines" bind:this={lines}>
        {#if !ready}
          <p class="empty-text">
            Add an AI provider in Settings first.
            <button class="orden-text is-link" onclick={() => settingsWindow().show('ai')}>Settings › AI</button>
          </p>
        {/if}
        {#if parent}
          <button
            class="orden-row is-short up"
            {@attach hasChatMenu(() => parent.id)}
            onclick={() => void chat.openThread(parent.id)}
          >
            <span class="orden-row-label">↰ {parent.title || 'Untitled'}</span>
          </button>
        {/if}
        {#if hello && !recent.length && !parent}
          <div class="nothing" in:fade={{ duration: dur(150) }}>
            <Mascot mood="sleepy" size={32} />
            <p class="empty-text">No chats yet.</p>
          </div>
        {/if}
        {#if hello && recent.length}
          <div class="home" in:fade={{ duration: dur(150) }}>
            <h2 class="heading">Chats</h2>
            <ul class="recent orden-plain-list" onpointerleave={() => (pointed = -1)}>
              <ChatWindow heads={recent}>
                {#snippet row(one: ThreadHead, index: number, place: Place)}
                  <ChatRow {place} head={one} lit={index === pointed} onpoint={() => (pointed = index)} />
                {/snippet}
              </ChatWindow>
              {#if here === 'side' && !all && chats.length > recent.length}
                <li>
                  <button class="orden-row is-short all" onclick={() => (all = true)}>
                    <span class="orden-row-label">Show all</span>
                    <span class="orden-row-meta">{chats.length}</span>
                  </button>
                </li>
              {/if}
            </ul>
          </div>
        {/if}
        {#each shown as turn, at (turn.id)}
          {@render said(turn, from + at, told)}
        {/each}
        {#each asks.filter((one) => !one.part) as { ask } (ask.id)}
          <Waiting {ask} />
        {/each}
        {#if thread && !running}
          <ChangesCard {thread} />
        {/if}
        {#if pending !== undefined}
          {@const sending = attachedOf(pending)}
          <div class="said is-pending" {@attach onWay(pending.text)}>
            {#if sending.length}
              <Held bare><Attached mine items={sending} onopen={enlarge} /></Held>
            {/if}
            {#if pending.text}<p class="bubble" dir="auto">{pending.text}</p>{/if}
          </div>
        {/if}
        {#each steering as words, at (at)}
          <div class="said steered is-pending" {@attach onWay(words)}><p class="bubble" dir="auto">{words}</p></div>
        {/each}
        {#each helpers as helper (helper)}
          <HelperAsks id={helper} />
        {/each}
        {#if working}
          <Thinking {id} />
        {/if}
        <Queue />
        {#if chat.trouble}
          <p class="wrong">{chat.trouble}</p>
        {/if}
      </div>
    </div>
  </Sideways>
  {#if !atEnd && turns.length}
    <button
      class="orden-press down orden-layer"
      title="Scroll to the end"
      aria-label="Scroll to the end"
      onclick={down}
      transition:fly={rise(6, 130)}
    >
      <Mark path="M6.5 2.4v8M3.2 7.1l3.3 3.3 3.3-3.3" size="14px" />
    </button>
  {/if}
</div>

<style>
  .room {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow-x: clip;
  }
  .talk {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    touch-action: pan-x pan-y;
    display: flex;
    flex-direction: column;
    padding-block: var(--space-2) var(--space-4);
    padding-inline: max(calc(var(--space-1) + var(--row-pad)), calc((100% - var(--column, 100%)) / 2 + var(--space-4)));
    mask-image: linear-gradient(to bottom, #000 calc(100% - var(--space-4)), transparent);
  }
  .talk.is-near {
    flex-direction: column-reverse;
    overflow: hidden;
  }
  .talk.following {
    overflow-anchor: none;
  }
  .lines {
    flex: 1 0 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .nothing {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    text-align: center;
  }
  .home {
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    margin-inline: calc(var(--row-pad) * -1);
  }
  .heading {
    margin: 0;
    padding: 0 var(--row-pad) var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-row);
  }
  .all .orden-row-label {
    color: var(--muted);
  }
  .up {
    flex: none;
    color: var(--muted);
  }
  .said {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-1);
    min-width: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
    contain-intrinsic-block-size: auto 44px;
  }
  :global([data-skips-unseen]) .said:global(.kept-size) {
    content-visibility: auto;
    flex-shrink: 0;
    padding-inline: var(--space-2);
    margin-inline: calc(var(--space-2) * -1);
  }
  .said > .bubble {
    max-width: min(70%, 36rem);
    min-width: 0;
  }
  .bubble {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--ink-wash);
    color: var(--text-strong);
    font-size: var(--text-row);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .said.editing {
    align-items: stretch;
  }
  .said.steered .bubble {
    box-shadow: inset 0 0 0 1px var(--accent-line);
  }
  .said.is-pending {
    opacity: 0.6;
  }
  .down {
    position: absolute;
    bottom: var(--space-2);
    left: 50%;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin-left: -14px;
    padding: 0;
    border-radius: 50%;
    box-shadow: var(--shadow-md);
    color: var(--text);
  }
  .empty-text,
  .wrong {
    margin: 0;
    font-size: var(--text-row);
    color: var(--muted);
  }
  .wrong {
    color: var(--danger-word);
  }
  :global([data-touch]) .bubble,
  :global([data-touch]) .empty-text,
  :global([data-touch]) .wrong {
    font-size: var(--text-base);
  }
</style>
