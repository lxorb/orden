<script lang="ts">
  import { fullscreen } from '../../ui-kit/src/api'
</script>

<button
  class="orden-press leave"
  data-covers
  data-float
  class:idle={fullscreen.idle}
  title="Leave fullscreen"
  aria-label="Leave fullscreen"
  onclick={() => void fullscreen.leave()}
>
  <svg class="orden-stroked" viewBox="0 0 16 16">
    <path d="M6.5 2.5v4h-4M9.5 2.5v4h4M6.5 13.5v-4h-4M9.5 13.5v-4h4" />
  </svg>
</button>

<style>
  .leave {
    position: absolute;
    top: max(var(--space-2), var(--inset-top));
    inset-inline-end: max(var(--space-2), var(--inset-right));
    z-index: var(--z-float);
    display: grid;
    place-items: center;
    padding: 0;
    border: none;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--surface-3) 82%, transparent);
    color: var(--muted-strong);
    box-shadow: var(--shadow-sm);
    cursor: default;
    width: var(--leave-size);
    height: var(--leave-size);
    --moves: opacity var(--dur-slow) var(--ease-out);
    animation: arrive var(--dur-base) var(--ease-out);
  }
  :global([data-touch]) .leave {
    top: calc(var(--inset-top) + (var(--header-height) - var(--leave-size)) / 2);
  }
  @keyframes arrive {
    from {
      opacity: 0;
    }
  }
  .leave.idle {
    opacity: 0.22;
  }
  @media (hover: hover) {
    .leave:hover {
      opacity: 1;
    }
  }
  .leave:active {
    opacity: 1;
  }
  .leave:focus-visible {
    opacity: 1;
  }
  .leave svg {
    width: 16px;
    height: 16px;
    stroke-width: 1.4;
  }
  :global([data-touch]) .leave svg {
    width: var(--touch-icon);
    height: var(--touch-icon);
  }
</style>
