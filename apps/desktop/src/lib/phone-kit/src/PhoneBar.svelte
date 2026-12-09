<script lang="ts" generics="K extends string">
  import { viewport } from '../../ui-kit/src/api'
  import { ADD_MARK } from './marks'

  const {
    tabs,
    on,
    onpick,
    add = null,
    onadd,
  }: {
    tabs: readonly { id: K; label: string; mark: string; dot?: boolean }[]
    on: K | null
    onpick: (id: K) => void
    add?: string | null
    onadd?: (event: MouseEvent) => void
  } = $props()
</script>

{#if !viewport.typing}
  <div class="foot" data-phone-bar>
    {#if add && onadd}
      <button type="button" class="add" aria-label={add} data-phone-add data-float onclick={onadd}>
        <svg viewBox="0 0 13 13" aria-hidden="true"><path d={ADD_MARK} /></svg>
      </button>
    {/if}
    {#if tabs.length > 1}
      <nav class="bar" aria-label="Screens">
        {#each tabs as tab (tab.id)}
          <button
            type="button"
            class="tab"
            class:on={on === tab.id}
            aria-current={on === tab.id ? 'page' : undefined}
            data-tab={tab.id}
            onclick={() => onpick(tab.id)}
          >
            <span class="mark">
              <svg viewBox="0 0 13 13" aria-hidden="true"><path d={tab.mark} /></svg>
              {#if tab.dot}<span class="dot" aria-hidden="true"></span>{/if}
            </span>
            <span class="label">{tab.label}</span>
          </button>
        {/each}
      </nav>
    {/if}
  </div>
{/if}

<style>
  .foot {
    position: relative;
    flex: none;
  }
  .bar {
    display: flex;
    padding: var(--space-1) var(--space-2) max(0px, calc(var(--space-2) - var(--inset-bottom, 0px)));
    background: var(--bg);
    box-shadow: inset 0 1px var(--line);
  }
  .tab {
    flex: 1;
    min-width: 0;
    min-height: var(--touch-row);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    padding: 0;
    border: none;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-row);
    -webkit-tap-highlight-color: transparent;
    transition: color var(--dur-fast) var(--ease-out);
  }
  .tab.on {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .mark {
    position: relative;
    display: grid;
    place-items: center;
    width: var(--touch-row);
    height: var(--space-6);
    border-radius: calc(var(--space-6) * var(--radius-third));
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-spring);
  }
  .tab.on .mark {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .tab:active .mark {
    transform: scale(0.92);
  }
  .mark svg {
    width: var(--touch-icon);
    height: var(--touch-icon);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.1;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .dot {
    position: absolute;
    top: var(--space-1);
    inset-inline-end: var(--space-3);
    width: var(--space-2);
    height: var(--space-2);
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 2px var(--bg);
  }
  .label {
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .add {
    position: absolute;
    inset-inline-end: calc(var(--float-end) + var(--space-4));
    bottom: calc(100% + var(--space-4));
    z-index: var(--z-float);
    display: grid;
    place-items: center;
    width: var(--touch-row);
    height: var(--touch-row);
    border: none;
    border-radius: calc(var(--touch-row) * var(--radius-third));
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: var(--shadow-md);
    -webkit-tap-highlight-color: transparent;
    transition: transform var(--dur-fast) var(--ease-spring);
  }
  .add:active {
    transform: scale(0.92);
  }
  .add svg {
    width: var(--touch-icon);
    height: var(--touch-icon);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
  }
</style>
