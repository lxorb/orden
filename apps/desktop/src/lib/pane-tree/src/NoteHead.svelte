<script lang="ts">
  import { pressLoaded } from '@orden/contracts'
  import { type EditorView, intoText } from '@orden/editor'
  import { keepsCaret } from '@orden/editor/caret'
  import AddIcon from 'lucide/dist/esm/icons/face-slightly-smiling-plus.mjs'
  import AddCover from 'lucide/dist/esm/icons/image-plus.mjs'
  import { type NoteDoc, type Tab, UNTITLED } from '../../documents/src/api'
  import { Icon } from '../../glyphs/src/api'
  import { iconChoice } from '../../icon-picker/src/api'
  import { chosenIcon, chosenTint } from '../../marks/src/api'
  import { faultSaid, nameFault, nameOf, shownName } from '../../platform/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { readIcon } from '../../ui-kit/src/api'
  import { sharedWithYou } from '../../sharing/src/api'
  import { noteCovers, titleOf, workspace } from '../../workspace/src/api'

  const { tab, view }: { tab: Tab; view: EditorView | null } = $props()
  const tidy = (words: string) => words.replace(/\s+/g, ' ').trim()
  class Naming {
    said = $state<string | null>(null)
    typed = $state<string | null>(null)
    left = false
    giving = false
    note: NoteDoc
    constructor(note: NoteDoc) {
      this.note = note
    }
    get title(): string {
      const { path, name } = this.note
      return path === null ? (name === UNTITLED ? '' : shownName(name)) : titleOf(path)
    }
    get words(): string {
      return this.typed ?? this.title
    }
    set words(typed: string) {
      this.typed = typed
      this.left = false
      this.said = this.faultOf(tidy(typed))
    }
    faultOf(words: string): string | null {
      const { path } = this.note
      if (!words || words === this.title) return null
      const taken = path === null ? [] : workspace.namesBeside(path)
      const current = path === null ? undefined : nameOf(path)
      return faultSaid(nameFault({ typed: words, extension: '.md', taken, current }))
    }
    drop() {
      this.typed = this.said = null
    }
    async leave(): Promise<void> {
      this.left = true
      if (this.giving || this.typed === null) return
      if (this.note.path === null) {
        const words = tidy(this.typed)
        if (this.faultOf(words) === null) this.note.name = words || UNTITLED
        this.drop()
        return
      }
      this.giving = true
      await workspace.whileHeld(this.note, () => this.give()).finally(() => (this.giving = false))
    }
    async give(): Promise<void> {
      while (this.left && this.typed !== null && this.note.path !== null) {
        const { typed } = this
        const refused = await workspace.retitle(this.note.path, tidy(typed))
        if (this.typed !== typed) continue
        this.typed = null
        this.said = refused
        if (refused) setTimeout(() => (this.said = this.said === refused ? null : this.said), 4000)
      }
    }
  }
  const path = $derived(tab.note.path)
  const naming = $derived(new Naming(tab.note))
  const editable = $derived(view !== null && pageLock.editable(tab.note))
  const crumbs = $derived(tab.note.shared === null ? [] : sharedWithYou.crumbs(tab.note.shared))
  const icon = $derived(path === null ? null : readIcon(chosenIcon(path)))
  const tint = $derived(path === null ? null : chosenTint(path))
  let field = $state<HTMLElement>()
  $effect(() => {
    if (!editable) naming.drop()
  })
  $effect(() => {
    const mine = naming
    return () => void mine.leave()
  })
  $effect(() => {
    const asked = workspace.titling
    if (!field || !editable || path === null || asked !== path) return
    workspace.titling = null
    field.focus()
    const range = document.createRange()
    range.selectNodeContents(field)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  })
  const addCover = (at: string) => void pressLoaded(noteCovers).then((one) => one.chooseCover(at))
  function key(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'Escape') {
      event.preventDefault()
      if (event.key === 'Escape') naming.drop()
      else void naming.leave()
      if (view) intoText(view)
    }
  }
</script>

<div class="head">
  {#if crumbs.length}
    <nav class="crumbs" aria-label="Path">
      {#each crumbs as crumb, index (index)}
        {#if index > 0}<span class="step" aria-hidden="true">›</span>{/if}
        {#if crumb.id === null}
          <span class="crumb orden-one-line" class:is-here={index === crumbs.length - 1}>{crumb.name}</span>
        {:else}
          {@const id = crumb.id}
          <button type="button" class="orden-press crumb orden-one-line" onclick={() => void sharedWithYou.openIn(id)}
            >{crumb.name}</button
          >
        {/if}
      {/each}
    </nav>
  {/if}
  {#if path !== null && editable}
    <div class="adds">
      {#if icon === null}
        <button type="button" class="orden-glyph is-worded add" onclick={() => iconChoice.file(path)}>
          <span class="glyph"><Icon icon={null} fallback={AddIcon} /></span>Add icon
        </button>
      {/if}
      <button type="button" class="orden-glyph is-worded add cover" onclick={() => addCover(path)}>
        <span class="glyph"><Icon icon={null} fallback={AddCover} /></span>Add cover
      </button>
    </div>
    {#if icon !== null}
      <button type="button" class="orden-press icon" onclick={() => iconChoice.file(path)} aria-label="Change icon">
        <span class="worn"><Icon {icon} {tint} /></span>
      </button>
    {/if}
  {:else if icon !== null}
    <span class="icon shown"><span class="worn"><Icon {icon} {tint} /></span></span>
  {/if}
  {#if editable}
    <div
      class="title"
      bind:this={field}
      use:keepsCaret
      data-title
      data-placeholder="Untitled"
      contenteditable="plaintext-only"
      bind:textContent={naming.words}
      spellcheck="false"
      dir="auto"
      role="textbox"
      aria-label="Title"
      aria-invalid={naming.said !== null}
      tabindex="0"
      onkeydown={key}
      onblur={() => void naming.leave()}
    ></div>
  {:else}
    <div class="title" data-title data-placeholder="Untitled" dir="auto" role="heading" aria-level="1">
      {naming.title}
    </div>
  {/if}
  {#if naming.said}
    <p class="said" role="status">{naming.said}</p>
  {/if}
</div>

<style>
  .head {
    position: relative;
    margin-bottom: 14px;
    cursor: text;
  }
  .crumbs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    margin: 0 0 var(--space-2) calc(-1 * var(--space-2));
    font-family: var(--font-ui);
  }
  .crumb {
    max-width: 16rem;
    padding: var(--space-1) var(--space-2);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted-strong);
    font: inherit;
    font-size: var(--text-sm);
    unicode-bidi: isolate;
  }
  .crumb.is-here {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .step {
    color: var(--faint);
  }
  .adds {
    position: absolute;
    bottom: 100%;
    inset-inline-start: calc(-1 * var(--space-2));
    display: flex;
    gap: var(--space-1);
    padding-bottom: var(--space-1);
    opacity: 0;
    transition: opacity var(--dur-base) var(--ease-out);
  }
  .head:hover .adds,
  .adds:focus-within {
    opacity: 1;
  }
  :global(:is(.orden-cover-block, .orden-cover) + .orden-note-head) .cover {
    display: none;
  }
  .add {
    gap: 0.35rem;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    font: 500 var(--text-sm) / 1 var(--font-ui);
    white-space: nowrap;
    height: auto;
  }
  .glyph {
    display: block;
    width: 1rem;
    height: 1rem;
    stroke: currentColor;
    stroke-width: 1.8;
  }
  .icon {
    position: relative;
    display: flex;
    align-items: center;
    width: fit-content;
    padding: 0;
    margin: 0 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    font: inherit;
  }
  :global(:is(.orden-cover-block, .orden-cover) + .orden-note-head) .icon {
    margin-top: calc(-1.8em - 3rem);
    padding: 0.35rem;
    margin-inline-start: -0.35rem;
    background: var(--bg);
  }
  .worn {
    display: block;
    width: 4.6rem;
    height: 4.6rem;
    overflow: hidden;
    font-size: 4.6rem;
    line-height: 1;
    stroke: currentColor;
    color: var(--text-strong);
  }
  .icon .worn :global(svg :is(path, rect, circle, ellipse, line, polyline, polygon)) {
    vector-effect: none;
    stroke-width: 1.6;
  }
  .worn :global(.emoji) {
    font-size: 0.78em;
  }
  .title {
    margin: 0;
    padding: 0;
    outline: none;
    font: 700 2.2em / 1.2 var(--font-ui);
    letter-spacing: -0.025em;
    color: var(--heading-1);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    cursor: text;
  }
  .title:empty::before {
    content: attr(data-placeholder);
    color: var(--muted);
    opacity: 0.6;
  }
  .title[aria-invalid='true'] {
    text-decoration: underline wavy var(--danger) 1px;
    text-underline-offset: 0.2em;
  }
  :global([data-touch]) button.crumb {
    min-width: var(--touch-target);
  }
  :global([data-touch]) button.crumb,
  :global([data-touch]) .icon,
  :global([data-touch]) .title {
    min-height: var(--touch-target);
  }
  :global([data-touch] .orden-note-head:first-child) .head {
    padding-top: var(--space-3);
  }
  :global([data-touch]) .adds {
    position: static;
    padding-bottom: var(--space-2);
    opacity: 1;
  }
  :global([data-touch]) .add {
    min-height: var(--touch-target);
  }
  .said {
    margin: var(--space-1) 0 0;
    font: var(--text-sm) / 1.4 var(--font-ui);
    color: var(--danger-word);
  }
</style>
