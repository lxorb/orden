<script lang="ts">
  import type { IconNode } from 'lucide'
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import Glyph from './Glyph.svelte'

  const { icon, label, title = label, ...rest }: { icon: IconNode; label: string } & HTMLButtonAttributes = $props()
</script>

<button class="orden-glyph" type="button" aria-label={label} {title} {...rest}><Glyph {icon} /></button>
