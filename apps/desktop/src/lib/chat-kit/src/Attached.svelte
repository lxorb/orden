<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'

  interface Item {
    label: string
    src: string | null
  }
  interface Props {
    items: readonly Item[]
    mine?: boolean
    onopen: (src: string, label: string) => void
  }
  const { items, mine = false, onopen }: Props = $props()
  const lost = new SvelteSet<string>()
  const pictures = $derived(items.flatMap(({ label, src }) => (src && !lost.has(src) ? [{ label, src }] : [])))
  const across = $derived(pictures.length === 2 || pictures.length === 4 ? 2 : 3)
  const named = $derived(items.filter(({ src }) => !src || lost.has(src)))
</script>

<div class="attached" class:mine>
  {#if pictures.length}
    <div class="went" class:several={pictures.length > 1} style:--across={across}>
      {#each pictures as { label, src }, at (at)}
        <button
          type="button"
          class="orden-shade shot"
          title={label}
          aria-label={label}
          onclick={() => onopen(src, label)}
        >
          <img alt="" draggable="false" {src} onerror={() => lost.add(src)} />
        </button>
      {/each}
    </div>
  {/if}
  {#if named.length}
    <div class="went">
      {#each named as { label }, at (at)}
        <span class="orden-one-line">{label}</span>
      {/each}
    </div>
  {/if}
</div>

<style>
  .attached {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-1);
    min-width: 0;
  }
  .went {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-1);
    max-width: 480px;
  }
  .mine {
    align-items: flex-end;
  }
  .mine .went {
    justify-content: flex-end;
  }
  .shot {
    max-width: 100%;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
    background: var(--surface-2);
    overflow: hidden;
    cursor: pointer;
  }
  .shot img {
    display: block;
    min-width: var(--space-7);
    max-width: 100%;
    min-height: var(--space-7);
    max-height: 400px;
    object-fit: cover;
  }
  .several {
    display: grid;
    grid-template-columns: repeat(var(--across), minmax(0, 160px));
  }
  .several .shot {
    aspect-ratio: 1;
    border-radius: var(--radius-md);
  }
  .several img {
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
  }
  span {
    max-width: 100%;
    padding: 1px var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
  }
</style>
