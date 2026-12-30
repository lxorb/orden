<script lang="ts">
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
    hint?: string | undefined
    word?: string
    onedit?: (() => void) | undefined
  } = $props()
</script>

<Setting {label} {hint}>
  <span class="orden-setting-value end">
    <span class="text orden-one-line" class:empty={!value?.trim()}>{value?.trim() ? value : empty}</span>
    {#if onedit}
      <button class="orden-chip" aria-label="{word} {label.toLowerCase()}" onclick={onedit}>{word}</button>
    {/if}
  </span>
</Setting>

<style>
  .end {
    display: flex;
    align-items: center;
    gap: var(--space-3);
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
