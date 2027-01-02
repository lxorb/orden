<script lang="ts">
  import { Cross } from '../../../ui-kit/src/api'

  const {
    words = [],
    placeholder,
    parse,
    onadd,
    onremove,
  }: {
    words?: readonly string[]
    placeholder: string
    parse: (typed: string) => Promise<string | null>
    onadd: (word: string) => void
    onremove?: (word: string) => void
  } = $props()
  let refused = $state(false)
  async function add(field: HTMLInputElement) {
    const typed = field.value
    if (!typed.trim()) return
    const word = await parse(typed)
    refused = word === null
    if (word === null) return
    onadd(word)
    field.value = ''
  }
</script>

<div class="orden-setting words">
  {#if words.length}
    <div class="list">
      {#each words as word (word)}
        <button class="orden-tag" title="Remove" onclick={() => onremove?.(word)}>
          {word}<Cross small />
        </button>
      {/each}
    </div>
  {/if}
  <input
    class="orden-field is-value add"
    type="text"
    {placeholder}
    aria-label={placeholder}
    aria-invalid={refused}
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
    oninput={() => (refused = false)}
    onchange={(event) => void add(event.currentTarget)}
  />
</div>

<style>
  .words {
    row-gap: var(--space-2);
  }
  .list {
    flex: 1 0 100%;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .words > .add {
    flex: 1;
    inline-size: auto;
  }
</style>
