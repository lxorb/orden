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
  class={['orden-glyph', `key-${kind}`, look, { on }]}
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
  {#if icon}<Glyph node={icon} />{/if}
  {#if kind === 'row'}<span class="orden-one-line">{text ?? name}</span>{:else}{text}{/if}
</button>

<style>
  button {
    position: relative;
    width: auto;
    height: auto;
    min-width: 32px;
    min-height: 32px;
    border-radius: var(--radius-md);
    color: var(--muted-strong);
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
  button.on {
    --surface-hover: color-mix(in srgb, var(--accent) 20%, transparent);
    --surface-press: color-mix(in srgb, var(--accent) 28%, transparent);
    --lit: var(--accent-strong);
    background: var(--accent-soft);
    color: var(--accent-strong);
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
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--ink);
    box-shadow: var(--ring-dot);
  }
  .swatch.bare::after {
    box-shadow: var(--ring-none);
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
    font-weight: var(--weight-strong);
  }
  .gone {
    --surface-hover: color-mix(in srgb, var(--danger) 10%, transparent);
    --surface-press: color-mix(in srgb, var(--danger) 20%, transparent);
    --lit: var(--danger-word);
    color: var(--danger-word);
  }
  :global([data-touch]) button {
    --mark: var(--touch-icon);
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    font-size: var(--touch-text);
  }
  :global([data-touch]) .key-row {
    min-width: auto;
  }
  :global([data-touch]) .key-over {
    width: var(--touch-target);
    min-width: 0;
  }
  :global([data-touch]) .swatch::after {
    width: var(--touch-icon);
    height: var(--touch-icon);
  }
</style>
