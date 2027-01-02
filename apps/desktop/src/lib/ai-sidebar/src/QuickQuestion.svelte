<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'
  import { cubicOut } from 'svelte/easing'
  import MessageSquare from 'lucide/dist/esm/icons/message-square.mjs'
  import Minus from 'lucide/dist/esm/icons/minus.mjs'
  import TextCursorInput from 'lucide/dist/esm/icons/text-cursor-input.mjs'
  import { type Act, copies, hasSaidMenu } from './said-menu'
  import AnswerText from './AnswerText.svelte'
  import { chat, type ContextKind, quick as sheet } from './chat-parts'
  import { dollarMaths } from '@orden/markdown/streamed'
  import Go from './Go.svelte'
  import Mark from './Mark.svelte'
  import { rise } from './motion'
  import { unfolds } from './unfolds'
  import { INSERT, NOTE } from './paths'
  import Waiting from './review/Waiting.svelte'
  import Thinking from './Thinking.svelte'
  import Tool from './Tool.svelte'
  import { Cross, enterSends, hear, layer, scrollbar, together } from '../../ui-kit/src/api'
  import { CopyButton, Glyph, grow, longPaste, trap, writeField } from '../../ui-controls/src/api'
  import { dur, fade, fly, LAYER, scale } from '../../platform/src/api'
  import { workspace } from '../../workspace/src/api'
  import { settingsWindow } from '@orden/contracts'
  import { DictateButton, dictating, showsDictateButton } from '../../dictation/src/api'
  import type { Dictates } from '../../dictation/src/api'

  const { quick = sheet, docked }: { quick?: typeof sheet; docked?: { focus: () => void } } = $props()
  let talk = $state<HTMLElement>()
  let lines = $state<HTMLElement>()
  let field = $state<HTMLTextAreaElement>()
  let scrim = $state<HTMLElement>()
  let sheetOver = $state<HTMLElement>()
  const now = $derived(quick.now)
  const voiceField: Dictates = {
    field: () => field,
    words: () => (now.context ? [now.context.name] : []),
  }
  const turns = $derived(quick.turns)
  const last = $derived(turns.at(-1))
  const done = $derived(last?.role === 'model' && !quick.running ? last : null)
  $effect.pre(() => writeField(field, now.question))
  $effect(() =>
    layer({ source: now.source, drawn: () => [scrim, sheetOver] }, quick.open && !docked, () => quick.close()),
  )
  $effect(() => {
    if (docked && quick.open) requestAnimationFrame(() => field?.focus())
  })
  const follows = (..._values: unknown[]) => undefined
  let atEnd = true
  function onScroll() {
    const box = talk
    if (box) atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 24
  }
  const asked = $derived(turns.filter((one) => one.role === 'you').length)
  $effect(() => {
    follows(asked)
    atEnd = true
  })
  $effect(() => {
    const box = talk
    if (!box || !lines) return
    const grown = new ResizeObserver(() => {
      if (atEnd) box.scrollTop = box.scrollHeight
    })
    grown.observe(box)
    grown.observe(lines)
    const unheard = hear(lines, { click: (event) => (atEnd &&= !unfolds(event)) }, true)
    return together(unheard, () => grown.disconnect())
  })
  function onPaste(event: ClipboardEvent) {
    const text = longPaste(event)
    if (text === null) return
    if (text.length > 2_000_000) now.failed = 'Text was not added: a chat takes pictures, and text files up to 2 MB.'
    else quick.take('Text', text)
  }
  function leave(how: 'close' | 'end' | 'continueInPanel') {
    docked?.focus()
    void quick[how]()
  }
  function onKey(event: KeyboardEvent) {
    if (docked && event.key === 'Escape') {
      event.preventDefault()
      leave('close')
      return
    }
    if (!enterSends(event)) return
    event.preventDefault()
    void quick.ask()
  }
  const root = $derived(docked ? chat.root : (workspace.activeSpace?.root ?? null))
  const pictures = new SvelteSet<string>()
  const MARKS: Record<ContextKind, string> = {
    note: NOTE,
    selection: 'M2.5 3.5h8M2.5 6.5h8M2.5 9.5h5',
    thread: 'M2.5 3.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H6l-2.5 2v-2h0a1 1 0 0 1-1-1z',
    page: 'M6.5 1.8a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 1 0 0-9.4zM1.8 6.5h9.4M6.5 1.8c1.3 1.3 1.9 2.9 1.9 4.7s-.6 3.4-1.9 4.7c-1.3-1.3-1.9-2.9-1.9-4.7s.6-3.4 1.9-4.7z',
  }
  const onward = $derived<Act[]>(
    workspace.offers('ask')
      ? [
          {
            label: docked ? 'Continue as its own chat' : 'Continue in the panel',
            icon: MessageSquare,
            path: MARKS.thread,
            run: () => leave('continueInPanel'),
          },
        ]
      : [],
  )
  function actsOn(turn: (typeof turns)[number]): Act[] {
    const text = () => (turn.role === 'you' ? turn.text : dollarMaths(turn.text))
    if (turn !== done) return [copies(text)]
    const add = { label: 'Add to note', icon: TextCursorInput, path: INSERT, run: () => quick.addToNote(text()) }
    return [...(docked ? [] : [add]), copies(text), ...onward]
  }
  const close = () => quick.close()
  const menuOf = (turn: (typeof turns)[number]) => hasSaidMenu(() => ({ acts: actsOn(turn), root, onleave: close }))
</script>

{#snippet acts(all: Act[])}
  <div class="acts" in:fade={{ duration: dur(120) }}>
    {#each all as { label, copy, path, run }, at (at)}
      {#if copy}
        <CopyButton {label} {copy} />
      {:else}
        <button class="orden-glyph act" title={label} aria-label={label} onclick={run}>
          <svg viewBox="0 0 13 13"><path d={path} /></svg>
        </button>
      {/if}
    {/each}
  </div>
{/snippet}

{#snippet drop(title: string, label: string, run: () => void)}
  <button class="orden-glyph orden-reach drop" {title} aria-label={label} onclick={run}><Cross small /></button>
{/snippet}

{#snippet chip(name: string, kind: ContextKind, remove: () => void, quoted = kind === 'selection')}
  <span class="chip" class:quoted title={name}>
    <Mark path={MARKS[kind]} size="12px" weight={1.3} />
    <span class="what orden-one-line" dir="auto">{name}</span>
    {@render drop('Remove', 'Remove', () => {
      remove()
      field?.focus()
    })}
  </span>
{/snippet}

{#snippet body()}
  {#if quick.ready}
    <div class="field orden-field">
      <textarea
        bind:this={field}
        bind:value={now.question}
        use:grow={now.question}
        use:dictating={voiceField}
        data-lands
        enterkeyhint="enter"
        rows="1"
        placeholder="Ask"
        aria-label={docked ? 'Side question' : 'Quick question'}
        spellcheck="false"
        onpaste={onPaste}
        onkeydown={onKey}></textarea>
      {#if showsDictateButton()}
        <span class="voice"><DictateButton owner={voiceField} below /></span>
      {/if}
      <Go
        label="Ask"
        stops={quick.running}
        disabled={!now.question.trim() && !now.texts.length}
        onstop={() => quick.stop()}
        onsend={() => void quick.ask()}
      />
    </div>
    {#if now.context !== null || now.texts.length > 0}
      <div class="chips" transition:fade={{ duration: dur(120) }}>
        {#if now.context}
          {@render chip(now.context.name, now.context.kind, () => (now.context = null))}
        {/if}
        {#each now.texts as one (one.id)}
          {@render chip(one.label, 'selection', () => (now.texts = now.texts.filter((held) => held !== one)), false)}
        {/each}
      </div>
    {/if}
  {:else}
    <p class="empty-text">
      Add an AI provider in Settings first.
      <button
        class="orden-text is-link"
        data-lands
        onclick={() => {
          quick.close()
          settingsWindow().show('ai')
        }}>Settings › AI</button
      >
    </p>
  {/if}
  {#if turns.length || quick.trouble}
    <div class="talk" bind:this={talk} use:scrollbar onscroll={onScroll}>
      <div class="lines" bind:this={lines}>
        {#each turns as turn, at (at)}
          {#if turn.role === 'you'}
            {#if turn.text}
              <p class="said" dir="auto" in:fly={rise(6)} {@attach menuOf(turn)}>
                {turn.text}
              </p>
            {/if}
          {:else}
            <div {@attach menuOf(turn)}>
              <AnswerText text={turn.text} live={!!turn.live} {root} {pictures} onleave={close} />
            </div>
          {/if}
        {/each}
        {#if quick.working}
          <Thinking id={quick.now.thread?.id ?? ''} />
        {/if}
        {#each quick.asked as { ask, part } (ask.id)}
          <Waiting {ask} {part} />
        {/each}
        {#if quick.asked.length && onward.length}
          {@render acts(onward)}
        {/if}
        {#if quick.trouble}
          <p class="wrong">{quick.trouble}</p>
        {/if}
        {#if done}
          {@render acts(actsOn(done))}
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

{#if quick.open && docked}
  <section class="side" data-chat-view aria-label="Side chat" transition:fly={rise()}>
    <header class="head">
      <span class="name">Side chat</span>
      <Tool title="Minimize" label="Minimize the side chat" onpress={() => leave('close')}><Glyph node={Minus} /></Tool>
      <Tool title="Close" label="Close the side chat" onpress={() => leave('end')}><Cross /></Tool>
    </header>
    {@render body()}
  </section>
{:else if docked && quick.of}
  <div class="tucked" transition:fade={{ duration: dur(120) }}>
    <button class="orden-chip" onclick={() => (quick.open = true)}>Side chat</button>
    {@render drop('Close', 'Close the side chat', () => leave('end'))}
  </div>
{:else if quick.open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    bind:this={scrim}
    class="orden-scrim scrim"
    transition:fade={{ duration: LAYER.fade }}
    onclick={() => quick.close()}
  ></div>
  <div
    bind:this={sheetOver}
    class="orden-screen quick"
    use:trap
    role="dialog"
    aria-modal="true"
    aria-label="Quick question"
    transition:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
  >
    {@render body()}
  </div>
{/if}

<style>
  .scrim {
    --scrim-z: var(--z-screen);
  }
  .quick {
    --screen-width: var(--screen-list);
    --quick-inset: var(--space-3);
    z-index: var(--z-screen);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .field {
    --go-line: calc(var(--text-base) * 1.4 + 2 * var(--space-3));
    flex: none;
    align-items: flex-end;
    min-height: 0;
    width: calc(100% - 2 * var(--quick-inset));
    margin: var(--quick-inset) var(--quick-inset) 0;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  .field:last-child {
    margin-bottom: var(--quick-inset);
  }
  textarea {
    min-height: 0;
    max-height: 9rem;
    padding: var(--space-3);
    font-size: var(--text-base);
    line-height: 1.4;
    resize: none;
    field-sizing: content;
  }
  .voice {
    flex: none;
    display: flex;
    align-items: center;
    height: var(--go-line);
  }
  .chips {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    padding: var(--space-2) var(--quick-inset) var(--quick-inset);
  }
  .chips + .talk {
    padding-top: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    max-width: 100%;
    padding: 1px 1px 1px var(--space-and-half);
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    color: var(--muted-strong);
    font-size: var(--text-xs);
  }
  .chip.quoted .what::before {
    content: '\201C';
  }
  .chip.quoted .what::after {
    content: '\201D';
  }
  .drop {
    width: 18px;
    height: 18px;
    border-radius: var(--radius-sm);
  }
  .drop :global(svg) {
    width: 8px;
    height: 8px;
  }
  .talk {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--quick-inset);
  }
  .lines {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .said {
    align-self: flex-end;
    max-width: 85%;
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
  .acts {
    display: flex;
    margin: calc(var(--space-2) * -1) 0 0 -6px;
  }
  .act svg {
    stroke-width: 1.3;
  }
  .empty-text,
  .wrong {
    margin: 0;
    font-size: var(--text-row);
    color: var(--muted);
  }
  .empty-text {
    padding: var(--space-4);
  }
  .wrong {
    color: var(--danger-word);
  }
  .side {
    --quick-inset: var(--space-2);
    flex: none;
    display: flex;
    flex-direction: column;
    align-self: center;
    width: calc(100% - 2 * var(--space-3));
    max-width: var(--column, 100%);
    max-height: 45%;
    margin: 0 0 var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--ground, var(--bg));
    overflow: hidden;
  }
  .side .head {
    flex: none;
    display: flex;
    align-items: center;
    padding: var(--space-1) var(--space-1) 0 var(--space-3);
  }
  .side .name {
    flex: 1;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .side .talk {
    order: 1;
    flex: 1;
  }
  .side .chips {
    order: 2;
    padding: var(--space-2) var(--quick-inset) 0;
  }
  .side .field {
    order: 3;
    margin-bottom: var(--quick-inset);
  }
  .tucked {
    flex: none;
    align-self: center;
    display: flex;
    align-items: center;
    gap: var(--space-half);
    margin: 0 0 var(--space-2);
  }
  :global([data-touch]) .quick {
    padding-bottom: var(--space-4);
  }
  :global([data-touch]) textarea,
  :global([data-touch]) .said,
  :global([data-touch]) .empty-text,
  :global([data-touch]) .wrong {
    font-size: var(--text-base);
  }
</style>
