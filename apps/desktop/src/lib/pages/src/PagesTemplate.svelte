<script lang="ts">
  import { type PageNode, type Pattern, PATTERNS, rulingStep, type Spacing, SPACINGS } from '@orden/markdown/canvas'
  import { tick } from '../../ui-controls/src/api'
  import { segmented } from '../../ui-kit/src/api'
  import { rulingCss } from './ruling'
  import { PATTERN_WORDS, SPACING_WORDS } from './templates'

  const { page, onchange }: { page: PageNode; onchange: (change: { pattern?: Pattern; spacing?: Spacing }) => void } =
    $props()
  const SHOWN_AT = 0.5
  const spacing = $derived(page.spacing ?? 'medium')
  const ink = 'color-mix(in srgb, var(--text) 30%, transparent)'
  function look(pattern: Pattern) {
    const step = rulingStep(pattern, spacing) * SHOWN_AT
    return {
      image: rulingCss(pattern, step, ink),
      size: pattern === 'dots' ? `${String(step)}px ${String(step)}px` : 'auto',
    }
  }
  function choose(change: { pattern?: Pattern; spacing?: Spacing }) {
    tick()
    onchange(change)
  }
</script>

<div class="template">
  <div class="kinds">
    {#each PATTERNS as pattern (pattern)}
      {@const shown = look(pattern)}
      <button
        type="button"
        class="kind"
        class:on={page.pattern === pattern}
        title={PATTERN_WORDS[pattern]}
        aria-label={PATTERN_WORDS[pattern]}
        aria-pressed={page.pattern === pattern}
        onclick={() => choose({ pattern })}
      >
        <span class="sheet" style:background-image={shown.image} style:background-size={shown.size}></span>
        <span class="word">{PATTERN_WORDS[pattern]}</span>
      </button>
    {/each}
  </div>

  <div class="orden-segmented" class:off={page.pattern === 'blank'} role="group" aria-label="Size" use:segmented>
    {#each SPACINGS as one (one)}
      <button
        type="button"
        class:on={spacing === one}
        title={SPACING_WORDS[one]}
        aria-label={SPACING_WORDS[one]}
        aria-pressed={spacing === one}
        disabled={page.pattern === 'blank'}
        onclick={() => choose({ spacing: one })}
      >
        {SPACING_WORDS[one]}
      </button>
    {/each}
  </div>
</div>

<style>
  .template {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .kinds {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-2);
  }
  .kind {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1);
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    cursor: default;
  }
  @media (hover: hover) {
    .kind:hover:not(.on) {
      background: var(--surface-hover);
    }
  }
  .sheet {
    box-sizing: border-box;
    width: 100%;
    aspect-ratio: 3 / 4;
    border-radius: 3px;
    background-color: var(--surface);
    background-repeat: repeat;
    box-shadow: inset 0 0 0 1px var(--line-strong);
  }
  .kind.on {
    color: var(--accent);
  }
  .kind.on .sheet {
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 0 0 2px var(--surface-3),
      0 0 0 4px var(--accent);
  }
  .off {
    opacity: 0.5;
  }
  :global([data-touch]) .kind {
    font-size: var(--touch-text);
  }
</style>
