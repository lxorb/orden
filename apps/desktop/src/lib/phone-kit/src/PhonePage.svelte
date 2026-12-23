<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import PhoneHeader from './PhoneHeader.svelte'

  const {
    title,
    onback,
    onmore,
    actions,
    children,
    name = '',
    ...rest
  }: {
    title: string
    onback: () => void
    onmore?: ((from: HTMLElement) => void) | undefined
    actions?: Snippet | undefined
    children: Snippet
    name?: string
  } & Omit<HTMLAttributes<HTMLDivElement>, 'title'> = $props()
</script>

<div class="page" data-phone-page={name || undefined} {...rest}>
  <PhoneHeader {title} {onback} {onmore} {actions} />
  <div class="body">{@render children()}</div>
</div>

<style>
  .page {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-2) var(--space-4) var(--space-6);
  }
  .body :global(.orden-section) {
    margin: var(--space-5) var(--space-1) var(--space-2);
  }
  .body > :global(.orden-section:first-child) {
    margin-top: var(--space-2);
  }
  .body :global(.card) {
    --radius-row: 0px;
    display: flex;
    flex-direction: column;
    border-radius: var(--card-radius);
    background: var(--surface);
    overflow: hidden;
  }
  .body :global(.card + .card) {
    margin-top: var(--space-5);
  }
  .body :global(.card:not(.who) > :not(:first-child)) {
    box-shadow: inset 0 1px var(--line);
  }
</style>
