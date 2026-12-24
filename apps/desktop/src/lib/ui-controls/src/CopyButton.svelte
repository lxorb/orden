<script lang="ts">
  import { Copied } from './copied.svelte'

  const {
    value,
    wide = false,
  }: {
    value: string
    wide?: boolean
  } = $props()
  const said = new Copied()
  $effect(() => () => said.stop())
</script>

<button class="copy" class:wide class:done={said.what} onclick={() => void said.copy(value, true)}>
  {said.what ? 'Copied' : 'Copy'}
</button>

<style>
  .copy {
    flex: none;
    min-width: 4.4rem;
    padding: 6px 10px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  .copy.wide {
    align-self: flex-start;
    min-width: 6rem;
  }
  .copy.done {
    border-color: var(--success);
    color: var(--success);
  }
  @media (hover: hover) {
    .copy:hover:not(.done) {
      border-color: var(--accent);
      color: var(--accent);
    }
  }
  .copy:active {
    background: var(--press);
  }
  .copy:focus-visible {
    outline-offset: 2px;
  }
</style>
