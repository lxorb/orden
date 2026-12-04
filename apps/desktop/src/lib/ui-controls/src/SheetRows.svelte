<script lang="ts">
  import { DIVIDER, type MenuEntry, type MenuItem } from '../../ui-kit/src/api'

  const { items, onpick }: { items: readonly MenuEntry[]; onpick: (item: MenuItem) => void } = $props()
</script>

<div class="rows" role="menu" data-sheet-menu>
  {#each items as item, at (at)}
    {#if item === DIVIDER}
      <hr />
    {:else}
      <button
        type="button"
        class="orden-row row"
        class:is-danger={item.danger}
        role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={item.checked}
        disabled={item.disabled}
        onclick={() => onpick(item)}
      >
        {#if item.icon?.length}
          <svg class="mark" viewBox="0 0 24 24" aria-hidden="true" style:color={item.tint}>
            {#each item.icon as [tag, attrs], index (index)}
              <svelte:element this={tag} {...attrs} />
            {/each}
          </svg>
        {/if}
        {#if item.dot}<span class="dot" style:background={item.dot} aria-hidden="true"></span>{/if}
        <span class="label"
          >{item.label}{#if item.detail}<small class="detail">{item.detail}</small>{/if}</span
        >
        {#if item.checked}<span class="tick" aria-hidden="true">✓</span>{/if}
        {#if item.more}
          <svg class="more" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5l4.5 4.5L6 12.5" /></svg>
        {/if}
      </button>
    {/if}
  {/each}
</div>

<style>
  .rows {
    display: flex;
    flex-direction: column;
  }
  .row {
    min-height: var(--touch-target);
    justify-content: space-between;
    text-align: start;
  }
  .mark {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    margin-inline-end: var(--space-3);
    color: var(--muted);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .row:global(.is-danger) .mark {
    color: inherit;
  }
  .more {
    flex: none;
    width: var(--icon-sm);
    height: var(--icon-sm);
    color: var(--muted);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
  }
  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    margin-inline-end: var(--space-3);
    border-radius: 50%;
  }
  .label {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-wrap: anywhere;
  }
  .detail {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  hr {
    width: 100%;
    margin: var(--space-1) 0;
    border: none;
    border-top: 1px solid var(--line);
  }
</style>
