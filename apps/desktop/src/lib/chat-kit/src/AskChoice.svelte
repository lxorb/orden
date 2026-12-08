<script lang="ts">
  const {
    label,
    description,
    on,
    disabled,
    onpick,
  }: { label: string; description: string; on: boolean; disabled: boolean; onpick: () => void } = $props()
</script>

<button type="button" class="choice" aria-pressed={on} {disabled} onclick={onpick}>
  <span dir="auto">{label}</span>
  {#if description}<span class="about" dir="auto">{description}</span>{/if}
</button>

<style>
  .choice {
    display: flex;
    flex-direction: column;
    min-height: var(--row-height);
    justify-content: center;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    background: none;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: start;
    overflow-wrap: anywhere;
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  .about {
    color: var(--muted);
    font-size: var(--text-xs);
  }
  @media (hover: hover) {
    .choice:hover:not(:disabled, [aria-pressed='true']) {
      background: var(--surface-hover);
    }
  }
  .choice:active:not(:disabled) {
    background: var(--surface-press);
  }
  .choice[aria-pressed='true'] {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  :global([data-touch]) .choice {
    min-height: var(--touch-target);
    font-size: var(--touch-text);
  }
</style>
