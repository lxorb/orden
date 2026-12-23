<script lang="ts">
  import { pressLoaded } from '@orden/contracts'
  import { type EditorView, intoText } from '@orden/editor'
  import AddIcon from 'lucide/dist/esm/icons/face-slightly-smiling-plus.mjs'
  import AddCover from 'lucide/dist/esm/icons/image-plus.mjs'
  import { type Tab, UNTITLED } from '../../documents/src/api'
  import { Icon } from '../../glyphs/src/api'
  import { iconChoice } from '../../icon-picker/src/api'
  import { chosenIcon, chosenTint } from '../../marks/src/api'
  import { faultSaid, nameFault, nameOf, shownName } from '../../platform/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { readIcon } from '../../ui-kit/src/api'
  import { sharedWithYou } from '../../sharing/src/api'
  import { noteCovers, titleOf, workspace } from '../../workspace/src/api'

  const { tab, view }: { tab: Tab; view: EditorView | null } = $props()
  const path = $derived(tab.note.path)
  const title = $derived(path === null ? (tab.note.name === UNTITLED ? '' : shownName(tab.note.name)) : titleOf(path))
  const editable = $derived(view !== null && pageLock.editable(tab.note))
  const crumbs = $derived(tab.note.shared === null ? [] : sharedWithYou.crumbs(tab.note.shared))
  const icon = $derived(path === null ? null : readIcon(chosenIcon(path)))
  const tint = $derived(path === null ? null : chosenTint(path))
  let field = $state<HTMLElement>()
  let editing = $state(false)
  let said = $state<string | null>(null)
  let draft = $state('')
  $effect(() => {
    if (!editable) editing = false
  })
  $effect(() => {
    if (!editing) draft = title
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
  const typed = () => draft.replace(/\s+/g, ' ').trim()
  function faultOf(words: string): string | null {
    if (!words || words === title) return null
    const taken = path === null ? [] : workspace.namesBeside(path)
    const current = path === null ? undefined : nameOf(path)
    return faultSaid(nameFault({ typed: words, extension: '.md', taken, current }))
  }
  function input() {
    editing = true
    said = faultOf(typed())
  }
  let settling = false
  async function commit() {
    if (!editing || settling) return
    const words = typed()
    if (path === null) {
      if (!words) tab.note.name = UNTITLED
      else if (faultOf(words) === null) tab.note.name = words
      said = null
      editing = false
      return
    }
    settling = true
    const refused = await workspace.retitle(path, words).finally(() => (settling = false))
    editing = false
    said = refused
    if (refused) setTimeout(() => (said = said === refused ? null : said), 4000)
  }
  function revert() {
    editing = false
    said = null
  }
  function key(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'Escape') {
      event.preventDefault()
      if (event.key === 'Escape') revert()
      else void commit()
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
          <button type="button" class="crumb orden-one-line" onclick={() => void sharedWithYou.openIn(id)}
            >{crumb.name}</button
          >
        {/if}
      {/each}
    </nav>
  {/if}
  {#if path !== null && editable}
    <div class="adds">
      {#if icon === null}
        <button type="button" class="add" onclick={() => iconChoice.file(path)}>
          <span class="glyph"><Icon icon={null} fallback={AddIcon} /></span>Add icon
        </button>
      {/if}
      <button type="button" class="add cover" onclick={() => addCover(path)}>
        <span class="glyph"><Icon icon={null} fallback={AddCover} /></span>Add cover
      </button>
    </div>
    {#if icon !== null}
      <button type="button" class="icon" onclick={() => iconChoice.file(path)} aria-label="Change icon">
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
      data-title
      data-placeholder="Untitled"
      contenteditable="plaintext-only"
      bind:textContent={draft}
      spellcheck="false"
      dir="auto"
      role="textbox"
      aria-label="Title"
      aria-invalid={said !== null}
      tabindex="0"
      oninput={input}
      onkeydown={key}
      onblur={() => void commit()}
    ></div>
  {:else}
    <div class="title" data-title data-placeholder="Untitled" dir="auto" role="heading" aria-level="1">{title}</div>
  {/if}
  {#if said}
    <p class="said" role="status">{said}</p>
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
  @media (hover: hover) {
    button.crumb:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  button.crumb:active {
    background: var(--surface-press);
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
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted);
    font: 500 var(--text-sm) / 1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
  }
  @media (hover: hover) {
    .add:hover {
      background: var(--surface-hover);
      color: var(--text);
    }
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
    cursor: pointer;
  }
  .icon.shown {
    cursor: auto;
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
    color: var(--danger);
  }
</style>
