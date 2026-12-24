<script lang="ts">
  import type { Scheme } from '@orden/contracts'
  import { tokensOn } from '../gallery/css'

  interface Props {
    css: string
    sides: readonly { scheme: Scheme; worn: Readonly<Record<string, string>> }[]
    pictured?: boolean
  }
  const { css, sides, pictured = false }: Props = $props()
  const card = $props.id()
  const styled = (worn: Readonly<Record<string, string>>) =>
    Object.entries(worn)
      .map(([name, value]) => `${name}: ${value}`)
      .join('; ')
</script>

<span class="mini" class:pictured aria-hidden="true">
  <svelte:element this={"style"}>{tokensOn(`.${card}`, css)}</svelte:element>
  {#each sides as { scheme, worn }, index (scheme)}
    <span class="look orden-look {card}" data-palette={card} data-theme={scheme} style={styled(worn)}>
      <span class="window" class:second={index > 0}>
        <span class="bar"><span class="tab"></span></span>
        <span class="side">
          <span class="row open"><span class="dot"></span></span>
          <span class="row"></span>
          <span class="row short"></span>
        </span>
        <span class="note">
          <span class="head"></span>
          <span class="line"></span>
          <span class="line"><span class="link"></span></span>
        </span>
      </span>
    </span>
  {/each}
</span>

<style>
  .mini {
    position: relative;
    display: block;
    aspect-ratio: 16 / 10;
    border-radius: var(--radius-sm);
    overflow: hidden;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 12%, transparent);
  }
  .look {
    display: contents;
  }
  .window {
    position: absolute;
    inset: 0;
    z-index: var(--z-base);
    display: grid;
    grid-template-columns: 30% 1fr;
    grid-template-rows: 17% 1fr;
    background: var(--bg);
  }
  .second {
    clip-path: polygon(100% 0, 100% 100%, 0 100%);
  }
  .bar {
    grid-column: 1 / -1;
    display: flex;
    align-items: flex-end;
    padding-inline-start: 34%;
    background: var(--tab-frame);
    border-bottom: 1px solid var(--line);
  }
  .tab {
    width: 30%;
    height: 72%;
    border-radius: 3px 3px 0 0;
    background: var(--bg);
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: 7px 6px;
    background: var(--side-bar-bg-color);
    border-inline-end: 1px solid var(--line);
  }
  .row {
    height: 3px;
    width: 80%;
    border-radius: 2px;
    background: var(--muted);
    opacity: 0.55;
  }
  .row.short {
    width: 55%;
  }
  .row.open {
    display: flex;
    align-items: center;
    width: 100%;
    height: 8px;
    margin-inline-start: -3px;
    padding-inline-start: 3px;
    border-radius: 3px;
    background: var(--surface-selected);
    opacity: 1;
  }
  .dot {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--accent);
  }
  .note {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 9px 10px;
  }
  .head {
    width: 48%;
    height: 5px;
    border-radius: 2px;
    background: var(--text);
  }
  .line {
    display: flex;
    justify-content: flex-end;
    width: 86%;
    height: 3px;
    border-radius: 2px;
    background: var(--muted);
  }
  .line + .line {
    width: 68%;
  }
  .link {
    width: 34%;
    height: 100%;
    border-radius: 2px;
    background: var(--accent);
  }
  .pictured .window {
    background:
      var(
          --wallpaper-picture,
          radial-gradient(110% 90% at 0% 0%, color-mix(in srgb, var(--accent) 40%, transparent), transparent 62%)
        )
        center / cover no-repeat,
      var(--bg);
  }
  .pictured .bar,
  .pictured .side {
    border-color: transparent;
    background:
      linear-gradient(
        color-mix(in srgb, var(--wallpaper-scrim) var(--orden-dim), transparent),
        color-mix(in srgb, var(--wallpaper-scrim) var(--orden-dim), transparent)
      ),
      linear-gradient(
        color-mix(in srgb, var(--wallpaper-scrim) var(--wallpaper-floor), transparent),
        color-mix(in srgb, var(--wallpaper-scrim) var(--wallpaper-floor), transparent)
      );
  }
  .pictured .note {
    background: var(--bg);
  }
</style>
