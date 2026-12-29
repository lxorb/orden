<script lang="ts">
  import { CanvasColours, CanvasKey } from '../../ui-controls/src/api'
  import CanvasDial from './CanvasDial.svelte'
  import { MARKS, PEN_ICONS, PEN_NAMES } from './glyphs'
  import { INK_TOOLS } from '@orden/markdown/canvas'
  import { hand } from './hand.svelte'
  import { INK_STYLES, DEFAULT_INK, shownInk } from '../../plane/src/api'
  import { samplePath } from './nibs'
  import { LEAST_WIDTH, MOST_WIDTH, type Nib, nibFor, pens } from './pens.svelte'

  const { nib }: { nib: Nib } = $props()
  const WIDE = 288
  const TALL = 62
  const line = $derived(samplePath(nib, WIDE, TALL))
  const ink = $derived(shownInk(nib.colour))
  const multiply = $derived(INK_STYLES[nib.tool].multiply)
  const shown = $derived(nib.colour === 'ink' ? null : nib.colour)
</script>

<div class="pen">
  <div class="sample" style:--ink={ink}>
    <svg viewBox="0 0 {WIDE} {TALL}" aria-hidden="true">
      <path
        d={line}
        fill="var(--ink)"
        fill-opacity={nib.opacity}
        style:mix-blend-mode={multiply ? 'multiply' : undefined}
      />
    </svg>
  </div>

  <div class="kinds">
    {#each INK_TOOLS as tool (tool)}
      <CanvasKey
        kind="row"
        name={PEN_NAMES[tool]}
        icon={PEN_ICONS[tool]}
        on={nib.tool === tool}
        onpress={() => pens.set(nibFor(tool, nib.colour))}
      />
    {/each}
  </div>

  <CanvasDial
    value={nib.size}
    least={LEAST_WIDTH}
    most={MOST_WIDTH}
    step={0.5}
    label="Width"
    reading={String(nib.size)}
    onvalue={(size: number) => pens.set({ size })}
  />

  <CanvasDial
    value={nib.opacity}
    least={0.05}
    most={1}
    step={0.05}
    label="Opacity"
    reading="{Math.round(nib.opacity * 100)}%"
    onvalue={(opacity: number) => pens.set({ opacity })}
  />

  <CanvasColours
    colour={shown}
    recent={pens.held.recent}
    bare={{ css: 'var(--text-strong)', title: 'The ink of the page' }}
    oncolour={(colour: string | null, kept: boolean) => pens.set({ colour: colour ?? DEFAULT_INK }, kept)}
  />

  <div class="rest">
    <CanvasKey
      kind="row"
      name="Straighten"
      icon={MARKS.straight}
      on={pens.held.straighten}
      onpress={() => pens.keep({ straighten: !pens.held.straighten })}
    />

    {#if hand.penSeen}
      <CanvasKey
        kind="row"
        name="Finger draws"
        icon={MARKS.finger}
        on={hand.fingerDraws}
        onpress={() => hand.toggleFinger()}
      />
    {/if}
  </div>
</div>

<style>
  .pen {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .sample {
    height: 62px;
    border-radius: var(--radius-md);
    background: var(--bg);
    box-shadow: inset 0 0 0 1px var(--line);
    overflow: hidden;
  }
  .sample svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .kinds {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
  }
  .rest {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    gap: 1px;
  }
</style>
