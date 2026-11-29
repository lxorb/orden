<script lang="ts">
  import type { Snippet } from 'svelte'
  import PhoneHeader from './PhoneHeader.svelte'

  const {
    title,
    onback,
    onmore,
    actions,
    children,
    name = '',
  }: {
    title: string
    onback: () => void
    onmore?: ((from: HTMLElement) => void) | undefined
    actions?: Snippet | undefined
    children: Snippet
    name?: string
  } = $props()
</script>

<div class="page" data-phone-page={name || undefined}>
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
</style>
