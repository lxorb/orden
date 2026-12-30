<script lang="ts">
  import CopyButton from './CopyButton.svelte'

  const {
    value,
    label = '',
    plain = false,
  }: {
    value: string
    label?: string
    plain?: boolean
  } = $props()
</script>

<div class="copyable">
  {#if label}<span class="label">{label}</span>{/if}
  <code class="value orden-one-line" dir="ltr" class:plain>{value}</code>
  {#if !plain}<CopyButton copy={value} look="chip" />{/if}
</div>

<style>
  .copyable {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-width: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .label {
    flex: none;
    width: 5.5rem;
    color: var(--muted);
  }
  .value {
    flex: 1;
    align-self: stretch;
    align-content: center;
    padding: var(--space-and-half) var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--text-strong);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.6;
  }
  .value.plain {
    border-color: transparent;
    background: none;
    padding-inline-start: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  @media (max-width: 480px) {
    .copyable {
      flex-wrap: wrap;
    }
    .label {
      width: 100%;
    }
  }
</style>
