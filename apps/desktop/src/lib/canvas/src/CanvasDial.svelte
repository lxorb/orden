<script lang="ts">
  import { CanvasKey } from '../../ui-controls/src/api'
  import { MARKS } from './glyphs'

  const {
    value,
    least,
    most,
    step,
    label,
    reading,
    onvalue,
  }: {
    value: number
    least: number
    most: number
    step: number
    label: string
    reading: string
    onvalue: (value: number) => void
  } = $props()
  const fill = $derived(((value - least) / (most - least)) * 100)
  function by(steps: number) {
    onvalue(Math.min(most, Math.max(least, Math.round((value + steps * step) / step) * step)))
  }
</script>

<div class="dial">
  <span class="reading">{reading}</span>

  <CanvasKey kind="bar" name="Less" icon={MARKS.zoomOut} disabled={value <= least} onpress={() => by(-1)} />

  <input
    class="orden-slider"
    type="range"
    min={least}
    max={most}
    {step}
    {value}
    aria-label={label}
    style:--fill="{fill}%"
    oninput={(event) => onvalue(Number(event.currentTarget.value))}
  />

  <CanvasKey kind="bar" name="More" icon={MARKS.zoomIn} disabled={value >= most} onpress={() => by(1)} />
</div>

<style>
  .dial {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .reading {
    flex: none;
    width: 3rem;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  input {
    flex: 1;
    min-width: 0;
  }
</style>
