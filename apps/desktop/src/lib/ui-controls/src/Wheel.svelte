<script lang="ts">
  import { dur } from '../../platform/src/api'

  const {
    label,
    words,
    at,
    onpick,
  }: { label: string; words: readonly string[]; at: number; onpick: (at: number) => void } = $props()
  let list = $state<HTMLElement>()
  let lit = $state<number | null>(null)
  let resting: ReturnType<typeof setTimeout> | undefined
  const rowOf = () => list?.querySelector<HTMLElement>('[role=option]')?.offsetHeight ?? 0
  function centre(index: number, smooth: boolean) {
    const row = rowOf()
    if (!list || !row) return
    list.scrollTo({ top: index * row, behavior: smooth && dur(1) ? 'smooth' : 'instant' })
  }
  $effect(() => {
    const node = list
    const index = at
    const row = rowOf()
    if (node && row && Math.round(node.scrollTop / row) !== index) node.scrollTop = index * row
  })
  $effect(() => () => clearTimeout(resting))
  function scrolled() {
    clearTimeout(resting)
    lit ??= at
    resting = setTimeout(() => (lit = null), 90)
    const row = rowOf()
    if (!list || !row) return
    const index = Math.max(0, Math.min(words.length - 1, Math.round(list.scrollTop / row)))
    if (index !== at) onpick(index)
  }
  function chose(index: number) {
    lit = null
    centre(index, true)
    if (index !== at) onpick(index)
  }
  function keyed(event: KeyboardEvent) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = Math.max(0, Math.min(words.length - 1, at + step))
    chose(next)
    list?.querySelectorAll<HTMLElement>('[role=option]')[next]?.focus()
  }
</script>

<div class="wheel">
  <span class="band" aria-hidden="true"></span>
  <div
    class="turns"
    role="listbox"
    aria-label={label}
    tabindex="-1"
    data-wheel={label}
    bind:this={list}
    onscroll={scrolled}
    onkeydown={keyed}
  >
    {#each words as word, index (index)}
      <button
        type="button"
        role="option"
        class="orden-text is-quiet word"
        class:on={index === (lit ?? at)}
        aria-selected={index === at}
        tabindex={index === at ? 0 : -1}
        onclick={() => chose(index)}>{word}</button
      >
    {/each}
  </div>
</div>

<style>
  .wheel {
    --wheel-rows: 5;
    position: relative;
    flex: 1;
    min-width: 0;
    height: calc(var(--touch-target) * var(--wheel-rows));
  }
  @media (max-height: 520px) {
    .wheel {
      --wheel-rows: 3;
    }
  }
  .band {
    position: absolute;
    inset: calc(var(--touch-target) * (var(--wheel-rows) - 1) / 2) 0 auto;
    height: var(--touch-target);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    pointer-events: none;
  }
  .turns {
    position: relative;
    height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    scroll-snap-type: y mandatory;
    scrollbar-width: none;
    touch-action: pan-y;
    padding-block: calc(var(--touch-target) * (var(--wheel-rows) - 1) / 2);
    mask-image: linear-gradient(transparent, #000 35%, #000 65%, transparent);
  }
  .turns::-webkit-scrollbar {
    display: none;
  }
  .word {
    display: grid;
    place-items: center;
    width: 100%;
    height: var(--touch-target);
    padding: 0;
    border: none;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-row);
    font-variant-numeric: tabular-nums;
    scroll-snap-align: center;
    -webkit-tap-highlight-color: transparent;
    transition: color var(--dur-fast) var(--ease-out);
  }
  .word.on {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
</style>
