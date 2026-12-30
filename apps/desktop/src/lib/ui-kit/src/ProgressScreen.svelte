<script lang="ts">
  import type { Snippet } from 'svelte'
  import Meter from './Meter.svelte'

  const { label, share, said, top }: { label: string; share: number; said: string; top: Snippet } = $props()
</script>

<div class="orden-full screen" data-covers="all">
  <header>
    <div class="drag" data-tauri-drag-region></div>
    {@render top()}
  </header>
  <div class="middle">
    <p>{label}</p>
    <Meter {label} {share} />
    <p class="orden-quiet">{said || '\u00a0'}</p>
  </div>
</div>

<style>
  .screen {
    z-index: var(--z-cover);
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    text-align: center;
    user-select: none;
    -webkit-user-select: none;
  }
  header {
    flex: none;
    height: var(--titlebar-height);
    display: flex;
  }
  .drag {
    flex: 1;
  }
  .middle {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-3);
    width: min(20rem, 70vw);
    margin: 0 auto;
    padding-bottom: var(--titlebar-height);
  }
  p {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
</style>
