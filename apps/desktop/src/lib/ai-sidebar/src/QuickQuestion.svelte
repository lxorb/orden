<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'
  import { cubicOut } from 'svelte/easing'
  import AnswerText from './AnswerText.svelte'
  import { type ContextKind, quick as sheet } from './chat-parts'
  import { dollarMaths } from '@orden/markdown/streamed'
  import { COPY, DONE, INSERT, SEND } from './paths'
  import Waiting from './review/Waiting.svelte'
  import Thinking from './Thinking.svelte'
  import { closeOnBack, Cross, overlays, scrollbar } from '../../ui-kit/src/api'
  import { Copied, longPaste, trap } from '../../ui-controls/src/api'
  import { dur, fade, fly, LAYER, scale } from '../../platform/src/api'
  import { workspace } from '../../workspace/src/api'
  import { settingsWindow } from '@orden/contracts'
  import { grow } from './grow'
  import { DictateButton, dictating, showsDictateButton } from '../../dictation/src/api'
  import type { Dictates } from '../../dictation/src/api'

  const { quick = sheet, docked = false }: { quick?: typeof sheet; docked?: boolean } = $props()
  let talk = $state<HTMLElement>()
  let field = $state<HTMLTextAreaElement>()
  const voiceField: Dictates = {
    field: () => field,
    words: () => (quick.context ? [quick.context.name] : []),
  }
  const turns = $derived(quick.turns)
  const last = $derived(turns.at(-1))
  const done = $derived(last?.role === 'model' && !quick.running ? last : null)
  $effect(() => (quick.open && !docked ? overlays.show(() => quick.close()) : undefined))
  $effect(() => closeOnBack(quick.open && !docked, () => quick.close()))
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
    follows(last?.text.length, quick.working, quick.asked.length, quick.trouble)
    const box = talk
    if (box && atEnd) box.scrollTop = box.scrollHeight
  })
  function onPaste(event: ClipboardEvent) {
    const text = longPaste(event)
    if (text === null) return
    if (text.length > 2_000_000) quick.refuse('Text was not added: a chat takes pictures, and text files up to 2 MB.')
    else quick.take('Text', text)
  }
  function onKey(event: KeyboardEvent) {
    if (docked && event.key === 'Escape') {
      event.preventDefault()
      quick.close()
      return
    }
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    void quick.ask()
  }
  const root = $derived(workspace.activeSpace?.root ?? null)
  const pictures = new SvelteSet<string>()
  const copied = new Copied()
  const MARKS: Record<ContextKind, string> = {
    note: 'M7.5 1.8H3.6a1 1 0 0 0-1 1v7.4a1 1 0 0 0 1 1h5.8a1 1 0 0 0 1-1V4.7zM7.5 1.8v2.9h2.9',
    selection: 'M2.5 3.5h8M2.5 6.5h8M2.5 9.5h5',
    thread: 'M2.5 3.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H6l-2.5 2v-2h0a1 1 0 0 1-1-1z',
    page: 'M6.5 1.8a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 1 0 0-9.4zM1.8 6.5h9.4M6.5 1.8c1.3 1.3 1.9 2.9 1.9 4.7s-.6 3.4-1.9 4.7c-1.3-1.3-1.9-2.9-1.9-4.7s.6-3.4 1.9-4.7z',
  }
</script>

{#snippet act(label: string, path: string, run: () => Promise<unknown>)}
  <button class="orden-glyph act" title={label} aria-label={label} onclick={() => void run()}>
    <svg viewBox="0 0 13 13"><path d={path} /></svg>
  </button>
{/snippet}

{#snippet onward()}
  {@render act(docked ? 'Continue as its own chat' : 'Continue in the panel', MARKS.thread, () =>
    quick.continueInPanel(),
  )}
{/snippet}

{#snippet chip(name: string, kind: ContextKind, drop: () => void, quoted = kind === 'selection')}
  <span class="chip" class:quoted title={name}>
    <svg viewBox="0 0 13 13"><path d={MARKS[kind]} /></svg>
    <span class="what" dir="auto">{name}</span>
    <button
      class="drop"
      title="Remove"
      aria-label="Remove"
      onclick={() => {
        drop()
        field?.focus()
      }}
    >
      <Cross small />
    </button>
  </span>
{/snippet}

{#snippet body()}
  {#if quick.ready}
    <div class="field orden-field">
      <textarea
        bind:this={field}
        bind:value={quick.question}
        use:grow={quick.question}
        use:dictating={voiceField}
        data-lands
        rows="1"
        placeholder="Ask"
        aria-label={docked ? 'Side question' : 'Quick question'}
        spellcheck="false"
        onpaste={onPaste}
        onkeydown={onKey}></textarea>
      {#if showsDictateButton()}
        <span class="voice"><DictateButton owner={voiceField} below /></span>
      {/if}
      {#if quick.running}
        <button class="go" title="Stop" aria-label="Stop" onclick={() => quick.stop()}>
          <svg viewBox="0 0 13 13"><rect class="square" x="4" y="4" width="5" height="5" rx="0.8" /></svg>
        </button>
      {:else}
        <button
          class="go"
          title="Ask"
          aria-label="Ask"
          disabled={!quick.question.trim() && !quick.texts.length}
          onclick={() => void quick.ask()}
        >
          <svg viewBox="0 0 13 13"><path d={SEND} /></svg>
        </button>
      {/if}
    </div>
    {#if quick.context !== null || quick.texts.length > 0}
      <div class="chips" transition:fade={{ duration: dur(120) }}>
        {#if quick.context}
          {@render chip(quick.context.name, quick.context.kind, () => quick.drop())}
        {/if}
        {#each quick.texts as one (one.id)}
          {@render chip(one.label, 'selection', () => quick.dropText(one.id), false)}
        {/each}
      </div>
    {/if}
  {:else}
    <p class="empty-text">
      Add an AI provider in Settings first.
      <button
        class="link"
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
      {#each turns as turn, at (at)}
        {#if turn.role === 'you'}
          {#if turn.text}
            <p class="said" dir="auto" in:fly={{ y: 6, duration: dur(150), easing: cubicOut }}>
              {turn.text}
            </p>
          {/if}
        {:else}
          <AnswerText
            text={turn.text}
            live={quick.running && at === turns.length - 1}
            {root}
            {pictures}
            onleave={() => quick.close()}
          />
        {/if}
      {/each}
      {#if quick.working}
        <Thinking />
      {/if}
      {#each quick.asked as part (part.id)}
        <Waiting {part} thread={quick.thread} />
      {/each}
      {#if quick.asked.length && workspace.offers('ask')}
        <div class="acts" in:fade={{ duration: dur(120) }}>
          {@render onward()}
        </div>
      {/if}
      {#if quick.trouble}
        <p class="wrong">{quick.trouble}</p>
      {/if}
      {#if done}
        <div class="acts" in:fade={{ duration: dur(120) }}>
          {#if !docked}
            {@render act('Add to note', INSERT, () => quick.addToNote(dollarMaths(done.text)))}
          {/if}
          {@render act('Copy', copied.what ? DONE : COPY, () => copied.copy(dollarMaths(done.text), true))}
          {#if workspace.offers('ask')}
            {@render onward()}
          {/if}
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

{#if quick.open && docked}
  <section
    class="side"
    data-chat-view
    aria-label="Side chat"
    transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}
  >
    <header class="head">
      <span class="name">Side chat</span>
      <button class="drop" title="Hide" aria-label="Hide the side chat" onclick={() => quick.close()}>
        <Cross small />
      </button>
    </header>
    {@render body()}
  </section>
{:else if docked && quick.of}
  <div class="tucked" transition:fade={{ duration: dur(120) }}>
    <button class="orden-chip" onclick={() => (quick.open = true)}>Side chat</button>
    <button class="drop" title="End" aria-label="End the side chat" onclick={() => quick.end()}>
      <Cross small />
    </button>
  </div>
{:else if quick.open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="orden-scrim scrim" transition:fade={{ duration: LAYER.fade }} onclick={() => quick.close()}></div>
  <div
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
    --go-inset: calc((var(--text-base) * 1.4 + 2 * var(--space-3) - 28px) / 2);
    z-index: var(--z-screen);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .field {
    flex: none;
    align-items: flex-end;
    min-height: 0;
    width: calc(100% - 2 * var(--quick-inset));
    margin: var(--quick-inset) var(--quick-inset) 0;
    padding: 0 var(--go-inset) 0 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  .field:last-child {
    margin-bottom: var(--quick-inset);
  }
  textarea {
    min-height: 0;
    max-height: 9rem;
    padding: var(--space-3);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    line-height: 1.4;
    resize: none;
    field-sizing: content;
  }
  textarea::placeholder {
    color: var(--muted);
  }
  .voice {
    flex: none;
    display: grid;
    margin: 0 2px calc(var(--go-inset) + 2px) 0;
  }
  .go {
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin-bottom: var(--go-inset);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--text-strong);
    color: var(--bg);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      scale var(--dur-fast) var(--ease-out);
  }
  .go:disabled {
    background: var(--surface-hover);
    color: var(--muted);
  }
  .go:active:not(:disabled) {
    scale: 0.92;
  }
  .go svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .go .square {
    fill: currentColor;
    stroke: none;
  }
  .act svg,
  .chip svg {
    stroke-width: 1.3;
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
    gap: 4px;
    min-width: 0;
    max-width: 100%;
    padding: 1px 1px 1px 6px;
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
  }
  .chip svg {
    flex: none;
    width: 12px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .what {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chip.quoted .what::before {
    content: '\201C';
  }
  .chip.quoted .what::after {
    content: '\201D';
  }
  .drop {
    flex: none;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .drop :global(svg) {
    width: 8px;
    height: 8px;
    stroke-width: 1.4;
  }
  @media (hover: hover) {
    .drop:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  .drop:active {
    background: var(--surface-press);
  }
  .talk {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--quick-inset);
  }
  .said {
    align-self: flex-end;
    max-width: 85%;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--ink-wash);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .acts {
    display: flex;
    margin: calc(var(--space-2) * -1) 0 0 -6px;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    cursor: default;
  }
  @media (hover: hover) {
    .link:hover {
      text-decoration: underline;
    }
  }
  .empty-text,
  .wrong {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-row);
    color: var(--muted);
  }
  .empty-text {
    padding: var(--space-4);
  }
  .wrong {
    color: var(--danger);
  }
  .side {
    --quick-inset: var(--space-2);
    --go-inset: calc((var(--text-base) * 1.4 + 2 * var(--space-3) - 28px) / 2);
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
    font-family: var(--font-ui);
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
    gap: 2px;
    margin: 0 0 var(--space-2);
  }
  :global([data-touch]) .quick {
    padding-bottom: var(--touch-bottom);
  }
  :global([data-touch]) textarea,
  :global([data-touch]) .said,
  :global([data-touch]) .empty-text,
  :global([data-touch]) .wrong {
    font-size: var(--text-base);
  }
</style>
