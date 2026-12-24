<script lang="ts">
  import Paperclip from 'lucide/dist/esm/icons/paperclip.mjs'
  import type { Snippet } from 'svelte'
  import { readableSize } from '../../accounts/src/api'
  import Glyph from './Glyph.svelte'

  const { name, size, children }: { name: string; size: number; children: Snippet } = $props()
</script>

<div class="line pass-line" data-file={name}>
  <Glyph icon={Paperclip} />
  <span class="name orden-one-line">{name}</span>
  <span class="orden-quiet">{readableSize(size)}</span>
  {@render children()}
</div>

<style>
  .line {
    padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3);
    color: var(--text);
  }
  .name {
    flex: 1;
  }
</style>
