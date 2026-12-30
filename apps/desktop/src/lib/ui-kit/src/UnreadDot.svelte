<script lang="ts">
  const { corner = false, onIcon = false }: { corner?: boolean; onIcon?: boolean } = $props()
</script>

<span class="unread" class:corner class:on-icon={onIcon} aria-hidden="true"></span>

<style>
  .unread {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
  }
  .corner {
    position: absolute;
    top: 3px;
    inset-inline-end: 3px;
    pointer-events: none;
  }
  .on-icon {
    position: absolute;
    top: calc(-1 * var(--space-half));
    inset-inline-end: calc(-1 * var(--space-half));
    outline: 1.5px solid var(--bg);
  }
</style>
