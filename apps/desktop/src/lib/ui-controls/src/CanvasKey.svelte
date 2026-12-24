<script lang="ts">
  import type { IconNode } from 'lucide'
  import type { Attachment } from 'svelte/attachments'
  import Glyph from './Glyph.svelte'
  import { tick } from './tick'

  const {
    kind,
    name,
    icon,
    text,
    look = '',
    ink,
    on,
    pressed = on,
    disabled,
    hint,
    onpress,
  }: {
    kind: 'bar' | 'over' | 'row'
    name: string
    icon?: IconNode
    text?: string
    look?: string
    ink?: string
    on?: boolean
    pressed?: boolean | undefined
    disabled?: boolean
    hint?: Attachment<HTMLElement>
    onpress: (event: MouseEvent) => void
  } = $props()
</script>

<button
  type="button"
  class={[`key-${kind}`, look, { on }]}
  title={hint ? undefined : name}
  {@attach hint}
  aria-label={name}
  aria-pressed={pressed}
  {disabled}
  style:--ink={ink}
  onclick={(event) => {
    tick()
    onpress(event)
  }}
>
  {#if icon}
    <Glyph node={icon} />
  {/if}
  {#if kind === 'row'}
    <span>{name}</span>
  {:else}
    {text}
  {/if}
</button>

<style>
  button {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    min-width: 32px;
    min-height: 32px;
    padding: 0;
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--muted-strong);
    cursor: default;
    transition:
      background var(--dur-instant) var(--ease-out),
      color var(--dur-instant) var(--ease-out);
  }
  .key-bar,
  .key-row {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .key-over {
    flex-shrink: 1;
    width: 32px;
    min-width: 0;
  }
  .key-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: auto;
    min-height: 34px;
    padding: 0 var(--space-2);
    text-align: start;
  }
  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  button:active:not(:disabled, .on, .gone) {
    background: var(--press);
  }
  button.on {
    background: var(--accent-soft);
    color: var(--accent);
  }
  @media (hover: hover) {
    .key-bar:hover:not(:disabled):not(.on) {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  .key-bar:active:not(:disabled) {
    background: var(--surface-press);
  }
  .deeper::before {
    content: '';
    position: absolute;
    right: 3px;
    bottom: 3px;
    border: 3px solid transparent;
    border-right-color: currentColor;
    border-bottom-color: currentColor;
    border-radius: 1px;
  }
  .pen::after {
    content: '';
    position: absolute;
    left: 20%;
    right: 20%;
    bottom: 4px;
    height: 2.5px;
    border-radius: var(--radius-md);
    background: var(--ink);
    box-shadow: var(--ring-pen);
  }
  .swatch::after {
    content: '';
    display: block;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--ink);
    box-shadow: var(--ring-dot);
  }
  .swatch.bare::after {
    box-shadow: var(--ring-none);
  }
  .key-bar.swatch::after {
    transition: scale var(--dur-fast) var(--ease-spring);
  }
  .key-bar.swatch:active::after {
    scale: 1.08;
  }
  .actual {
    min-width: 0;
    padding-inline: var(--space-2);
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .tab {
    min-width: 58px;
  }
  .size {
    font: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }
  .gone {
    color: var(--danger);
  }
  .gone:active {
    background: var(--danger-soft);
  }
  :global([data-touch]) button {
    --mark: var(--touch-icon);
    min-width: var(--touch-target);
    min-height: var(--touch-target);
  }
  :global([data-touch]) .key-row {
    min-width: auto;
  }
  :global([data-touch]) .key-over {
    width: var(--touch-target);
    min-width: 0;
  }
  :global([data-touch]) :is(.key-bar, .key-row) {
    font-size: var(--touch-text);
  }
  :global([data-touch]) .swatch::after {
    width: var(--touch-icon);
    height: var(--touch-icon);
  }
</style>
