<script lang="ts">
  import { enterSends } from '../../ui-kit/src/api'
  import { grow } from './grow'

  interface Props {
    text: string
    ontype: (text: string) => void
    onsend: (text: string) => void
    oncancel: () => void
    label?: string
    roomy?: boolean
  }
  const { text, ontype, onsend, oncancel, label = 'Save', roomy = false }: Props = $props()
  let words = $derived(text)
  const empty = $derived(!words.trim())
  function focused(field: HTMLTextAreaElement) {
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
    if (roomy) field.scrollIntoView({ block: 'nearest' })
  }
  function send() {
    if (!empty) onsend(words)
  }
  function onKey(event: KeyboardEvent) {
    if (enterSends(event)) {
      event.preventDefault()
      send()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      oncancel()
    }
  }
</script>

<div class="edit orden-field" class:roomy>
  <textarea
    bind:value={() => words, (next: string) => ontype((words = next))}
    use:grow={words}
    use:focused
    data-entry
    enterkeyhint="enter"
    rows="1"
    aria-label="Edit message"
    onkeydown={onKey}></textarea>
  <div class="orden-acts">
    <button type="button" class="orden-button is-quiet is-soft" onclick={oncancel}>Cancel</button>
    <button type="button" class="orden-button" disabled={empty} onclick={send}>{label}</button>
  </div>
</div>

<style>
  .edit {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    margin: var(--space-half) 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    cursor: text;
  }
  .roomy {
    margin: 0;
    border-radius: var(--radius-lg);
    background: var(--ink-wash);
  }
  textarea {
    width: 100%;
    max-height: 40vh;
    min-height: 0;
    resize: none;
    line-height: 1.45;
    field-sizing: content;
  }
  .roomy textarea {
    max-height: 50vh;
    line-height: 1.5;
  }
  :global([data-touch]) .roomy textarea {
    font-size: var(--text-base);
  }
</style>
