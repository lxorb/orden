<span class="orden-pulse" aria-hidden="true"></span>

<style>
  .orden-pulse {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--text-strong);
    animation: orden-pulse calc(var(--dur-slow) * 3) var(--ease-in-out) infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    .orden-pulse {
      animation: none;
      opacity: 0.6;
    }
  }
</style>
