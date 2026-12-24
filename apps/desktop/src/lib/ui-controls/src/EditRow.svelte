<script lang="ts">
  import Hint from './Hint.svelte'
  import Setting from './Setting.svelte'

  const {
    label,
    value,
    empty = 'Not set',
    hint,
    word = 'Edit',
    onedit,
  }: {
    label: string
    value: string | null
    empty?: string
    hint?: string
    word?: string
    onedit?: (() => void) | undefined
  } = $props()
</script>

{#snippet named()}
  <span
    >{label}{#if hint}<Hint text={hint} />{/if}</span
  >
{/snippet}

<Setting label={named}>
  <span class="end">
    <span class="text orden-one-line" class:empty={!value?.trim()}>{value?.trim() ? value : empty}</span>
    {#if onedit}
      <button class="orden-chip" aria-label="{word} {label.toLowerCase()}" onclick={onedit}>{word}</button>
    {/if}
  </span>
</Setting>

<style>
  .end {
    display: flex;
    flex: 3 1 0;
    justify-content: flex-end;
    align-items: center;
    gap: var(--space-3);
    min-width: min(9rem, 100%);
  }
  :global([data-device='phone']) .end {
    flex: 1 0 100%;
    justify-content: space-between;
  }
  .end button {
    flex: none;
  }
  .text {
    color: var(--muted-strong);
  }
  .empty {
    color: var(--muted);
  }
</style>
