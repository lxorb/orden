<script lang="ts">
  import { DIVIDER, menu, type MenuItem } from '../../ui-kit/src/api'
  import BottomSheet from './BottomSheet.svelte'

  function chosen(item: MenuItem) {
    if (item.more) {
      void item.more().then((rows) => menu.replace(rows))
      return
    }
    if (!item.keep) menu.hide()
    item.run()
  }
</script>

<BottomSheet open={menu.open} label={menu.title ?? 'Menu'} onclose={() => menu.hide()}>
  {#if menu.title}<h2 class="title">{menu.title}</h2>{/if}
  <div class="rows" role="menu" data-sheet-menu>
    {#each menu.items as item, at (at)}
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
          onclick={() => chosen(item)}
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
</BottomSheet>

<style>
  .title {
    margin: 0 0 var(--space-2);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
  .rows {
    display: flex;
    flex-direction: column;
  }
  .row {
    min-height: var(--touch-target);
    justify-content: space-between;
    text-align: start;
  }
  .row:global(.is-danger) {
    color: var(--danger);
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
