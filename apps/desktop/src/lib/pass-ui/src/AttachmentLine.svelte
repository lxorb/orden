<script lang="ts">
  import Paperclip from 'lucide/dist/esm/icons/paperclip.mjs'
  import type { Snippet } from 'svelte'
  import { readableSize } from '../../accounts/src/api'
  import Glyph from './Glyph.svelte'

  const { name, size, children }: { name: string; size: number; children: Snippet } = $props()
</script>

<div class="orden-setting" data-file={name}>
  <Glyph icon={Paperclip} />
  <span class="name"><span class="orden-named">{name}</span></span>
  <span class="orden-acts is-beside">
    <span class="orden-quiet">{readableSize(size)}</span>
    {@render children()}
  </span>
</div>
