<script lang="ts">
  import { keepFocus } from '../../ui-kit/src/api'
  import Mark from './Mark.svelte'
  import { SEND } from './paths'

  interface Props {
    label: string
    stops: boolean
    square: number
    disabled: boolean
    onstop: () => void
    onsend: () => void
  }
  const { label, stops, square, disabled, onstop, onsend }: Props = $props()
</script>

{#if stops}
  <button class="go" title="Stop" aria-label="Stop" onclick={onstop}>
    <svg viewBox="0 0 13 13" aria-hidden="true"
      ><rect x={6.5 - square / 2} y={6.5 - square / 2} width={square} height={square} rx={square * 0.17} /></svg
    >
  </button>
{:else}
  <button
    class="go"
    title={label}
    aria-label={label}
    {disabled}
    onpointerdown={keepFocus}
    onmousedown={keepFocus}
    onclick={onsend}
  >
    <Mark path={SEND} size="14px" />
  </button>
{/if}

<style>
  .go {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--go);
    height: var(--go);
    margin: 0;
    margin-block-end: var(--go-inset, 0);
    margin-inline-start: var(--go-gap, 0);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--text-strong);
    color: var(--bg);
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      scale var(--dur-fast) var(--ease-out);
  }
  .go:disabled {
    background: var(--surface-hover);
    color: var(--muted);
  }
  .go:active:not(:disabled) {
    scale: 0.92;
  }
  svg {
    width: 14px;
    height: 14px;
    fill: currentColor;
  }
</style>
