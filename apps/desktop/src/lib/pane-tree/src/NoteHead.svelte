<script lang="ts">
  import { type EditorView, intoText } from '@orden/editor'
  import { type Tab, UNTITLED } from '../../documents/src/api'
  import { Icon } from '../../glyphs/src/api'
  import { iconChoice } from '../../icon-picker/src/api'
  import { chosenIcon, chosenTint } from '../../marks/src/api'
  import { modes } from '../../modes/src/api'
  import { faultSaid, nameFault, nameOf, shownName } from '../../platform/src/api'
  import { canWriteIn } from '../../sharing/src/api'
  import { readIcon } from '../../ui-kit/src/api'
  import { titleOf, workspace } from '../../workspace/src/api'

  const { tab, view }: { tab: Tab; view: EditorView } = $props()
  const path = $derived(tab.note.path)
  const title = $derived(
    path === null ? (tab.note.name === UNTITLED ? '' : shownName(tab.note.name)) : titleOf(path),
  )
  const editable = $derived(!modes.readOnly && canWriteIn(tab.note))
  const icon = $derived(path === null ? null : readIcon(chosenIcon(path)))
  const tint = $derived(path === null ? null : chosenTint(path))
  let field = $state<HTMLElement>()
  let editing = $state(false)
  let said = $state<string | null>(null)
  let draft = $state('')
  $effect(() => {
    if (!editing) draft = title
  })
  $effect(() => {
    const asked = workspace.titling
    if (!field || path === null || asked !== path) return
    workspace.titling = null
    field.focus()
    const range = document.createRange()
    range.selectNodeContents(field)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  })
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
  function refuse(event: Event) {
    if (!editable) event.preventDefault()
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
      intoText(view)
    }
  }
</script>

<div class="head">
  {#if path !== null && (icon !== null || editable)}
    <button
      type="button"
      class="icon"
      class:bare={icon === null}
      onclick={() => iconChoice.file(path)}
      aria-label={icon === null ? 'Add icon' : 'Change icon'}
    >
      {#if icon !== null}
        <span class="worn"><Icon {icon} {tint} /></span>
      {:else}
        <span class="add">Add icon</span>
      {/if}
    </button>
  {/if}
  <div
    class="title"
    bind:this={field}
    data-title
    data-placeholder="Untitled"
    contenteditable="plaintext-only"
    bind:textContent={draft}
    aria-readonly={!editable}
    spellcheck="false"
    dir="auto"
    role="textbox"
    aria-label="Title"
    aria-invalid={said !== null}
    tabindex={editable ? 0 : -1}
    oninput={input}
    onbeforeinput={refuse}
    ondrop={refuse}
    onkeydown={key}
    onblur={() => void commit()}
  ></div>
  {#if said}
    <p class="said" role="status">{said}</p>
  {/if}
</div>

<style>
  .head {
    padding: 0 0 var(--space-3);
    cursor: auto;
  }
  .icon {
    display: flex;
    align-items: center;
    padding: 0;
    margin: 0 0 var(--space-1);
    border: 0;
    background: none;
    color: var(--muted);
    cursor: pointer;
    border-radius: var(--radius-md);
  }
  .worn {
    display: block;
    width: 3.4rem;
    height: 3.4rem;
    font-size: 3.4rem;
    line-height: 1;
    stroke: currentColor;
    stroke-width: 1.4;
    color: var(--text-strong);
  }
  .bare {
    height: 1.6rem;
    opacity: 0;
    transition: opacity var(--dur-base) var(--ease-out);
  }
  .head:hover .bare,
  .bare:focus-visible {
    opacity: 1;
  }
  .add {
    font: 500 var(--text-sm) / 1 var(--font-ui);
    padding: var(--space-1) var(--space-2);
    margin-inline-start: calc(-1 * var(--space-2));
    border-radius: var(--radius-sm);
  }
  .bare:hover .add {
    background: var(--surface-hover);
    color: var(--text);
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
  .said {
    margin: var(--space-1) 0 0;
    font: var(--text-sm) / 1.4 var(--font-ui);
    color: var(--danger);
  }
</style>
