<script lang="ts">
  const {
    corner = false,
    onIcon = false,
    ringed = onIcon,
    hollow = false,
  }: { corner?: boolean; onIcon?: boolean; ringed?: boolean; hollow?: boolean } = $props()
</script>

<span class="unread" class:corner class:on-icon={onIcon} class:ringed class:hollow aria-hidden="true"></span>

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
  }
  .hollow {
    background: none;
    border: 1.5px solid var(--accent);
  }
  .ringed {
    outline: 1.5px solid var(--bg);
  }
</style>
