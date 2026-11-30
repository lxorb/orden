<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLTextareaAttributes } from 'svelte/elements'
  import Hint from './Hint.svelte'

  const {
    label,
    hint,
    end,
    ontext,
    ...field
  }: HTMLTextareaAttributes & {
    label: string
    hint?: string
    end?: Snippet
    ontext?: (text: string) => void
  } = $props()
  const id = $props.id()
</script>

<div class="orden-setting stacked">
  <label class="name" for={id}
    ><span class="orden-named"
      >{label}{#if hint}<Hint text={hint} />{/if}</span
    ></label
  >
  {#if end}{@render end()}{/if}
  <textarea {...field} {id} class="orden-field" oninput={(event) => ontext?.(event.currentTarget.value)}></textarea>
</div>

<style>
  .stacked {
    row-gap: var(--space-1);
  }
  textarea {
    flex: 1 0 100%;
    min-height: 4.5rem;
    padding: var(--space-1) var(--row-pad);
    line-height: 1.45;
    resize: vertical;
  }
</style>
