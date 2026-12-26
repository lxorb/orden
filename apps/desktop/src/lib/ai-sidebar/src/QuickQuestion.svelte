<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'
  import { cubicOut } from 'svelte/easing'
  import AnswerText from './AnswerText.svelte'
  import { type ContextKind, quick as sheet } from './chat-parts'
  import { dollarMaths } from '@orden/markdown/streamed'
  import Go from './Go.svelte'
  import Mark from './Mark.svelte'
  import { rise } from './motion'
  import { unfolds } from './unfolds'
  import { COPY, DONE, INSERT, NOTE } from './paths'
  import Waiting from './review/Waiting.svelte'
  import Thinking from './Thinking.svelte'
  import { Cross, enterSends, hear, layer, scrollbar, together } from '../../ui-kit/src/api'
  import { Copied, longPaste, trap, writeField } from '../../ui-controls/src/api'
  import { dur, fade, fly, LAYER, scale } from '../../platform/src/api'
  import { workspace } from '../../workspace/src/api'
  import { settingsWindow } from '@orden/contracts'
  import { grow } from './grow'
  import { DictateButton, dictating, showsDictateButton } from '../../dictation/src/api'
  import type { Dictates } from '../../dictation/src/api'

  const { quick = sheet, docked = false }: { quick?: typeof sheet; docked?: boolean } = $props()
  let talk = $state<HTMLElement>()
  let lines = $state<HTMLElement>()
  let field = $state<HTMLTextAreaElement>()
  const now = $derived(quick.now)
  const voiceField: Dictates = {
    field: () => field,
    words: () => (now.context ? [now.context.name] : []),
  }
  const turns = $derived(quick.turns)
  const last = $derived(turns.at(-1))
  const done = $derived(last?.role === 'model' && !quick.running ? last : null)
  $effect.pre(() => writeField(field, now.question))
  $effect(() => layer(quick.open && !docked, () => quick.close()))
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
  function onKey(event: KeyboardEvent) {
    if (docked && event.key === 'Escape') {
      event.preventDefault()
      quick.close()
      return
    }
    if (!enterSends(event)) return
    event.preventDefault()
    void quick.ask()
  }
  const root = $derived(workspace.activeSpace?.root ?? null)
  const pictures = new SvelteSet<string>()
  const copied = new Copied()
  const MARKS: Record<ContextKind, string> = {
    note: NOTE,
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

{#snippet drop(title: string, label: string, run: () => void)}
  <button class="orden-glyph drop" {title} aria-label={label} onclick={run}><Cross small /></button>
{/snippet}

{#snippet chip(name: string, kind: ContextKind, remove: () => void, quoted = kind === 'selection')}
  <span class="chip" class:quoted title={name}>
    <Mark path={MARKS[kind]} size="12px" weight={1.3} />
    <span class="what" dir="auto">{name}</span>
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
        square={5}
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
        class="orden-text link"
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
              <p class="said" dir="auto" in:fly={rise(6)}>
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
          <Waiting {part} thread={now.thread} />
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
    </div>
  {/if}
{/snippet}

{#if quick.open && docked}
  <section class="side" data-chat-view aria-label="Side chat" transition:fly={rise()}>
    <header class="head">
      <span class="name">Side chat</span>
      {@render drop('Hide', 'Hide the side chat', () => quick.close())}
    </header>
    {@render body()}
  </section>
{:else if docked && quick.of}
  <div class="tucked" transition:fade={{ duration: dur(120) }}>
    <button class="orden-chip" onclick={() => (quick.open = true)}>Side chat</button>
    {@render drop('End', 'End the side chat', () => quick.end())}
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
    --go: 28px;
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
    font-size: var(--text-base);
    line-height: 1.4;
    resize: none;
    field-sizing: content;
  }
  .voice {
    flex: none;
    display: grid;
    margin: 0 2px calc(var(--go-inset) + 2px) 0;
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
    font-size: var(--text-xs);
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
  .link {
    color: var(--accent);
    text-underline-offset: auto;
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
    color: var(--danger);
  }
  .side {
    --quick-inset: var(--space-2);
    --go: 28px;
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
