<script lang="ts">
  import { enterSends } from '../../../ui-kit/src/api'
  import { grow } from './grow'

  const {
    text,
    onkeep,
    onsend,
    oncancel,
  }: {
    text: string
    onkeep: (text: string) => void
    onsend: (text: string) => void
    oncancel: () => void
  } = $props()
  const empty = $derived(!text.trim())
  function focused(field: HTMLTextAreaElement) {
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }
  function send() {
    if (!empty) onsend(text)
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

<div class="edit orden-field">
  <textarea
    bind:value={() => text, onkeep}
    use:grow={text}
    use:focused
    data-entry
    enterkeyhint="enter"
    rows="1"
    aria-label="Edit message"
    onkeydown={onKey}></textarea>
  <div class="actions">
    <button type="button" class="orden-button is-quiet is-soft" onclick={oncancel}>Cancel</button>
    <button type="button" class="orden-button" disabled={empty} onclick={send}>Save</button>
  </div>
</div>

<style>
  .edit {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    margin: 2px 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    cursor: text;
  }
  textarea {
    width: 100%;
    max-height: 40vh;
    min-height: 0;
    resize: none;
    line-height: 1.45;
    field-sizing: content;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
