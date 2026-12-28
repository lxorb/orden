<script lang="ts">
  import type { Snippet } from 'svelte'

  const { label, share, said, top }: { label: string; share: number; said: string; top: Snippet } = $props()
</script>

<div class="screen" data-covers="all">
  <header>
    <div class="drag" data-tauri-drag-region></div>
    {@render top()}
  </header>
  <div class="middle">
    <p>{label}</p>
    <div
      class="orden-meter"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
    >
      <div class="orden-meter-fill" style:width="{share * 100}%"></div>
    </div>
    <p class="orden-quiet">{said || '\u00a0'}</p>
  </div>
</div>

<style>
  .screen {
    position: fixed;
    inset: 0;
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
