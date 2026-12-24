<script lang="ts">
  import { GLYPHS, type GlyphName } from './glyphs'

  const { name, filled = false }: { name: GlyphName; filled?: boolean } = $props()
</script>

<svg class="orden-stroked" viewBox="0 0 24 24" aria-hidden="true" class:filled><path d={GLYPHS[name]} /></svg>

<style>
  svg {
    width: var(--glyph-size, var(--icon-md));
    height: var(--glyph-size, var(--icon-md));
    flex: none;
    display: block;
    stroke-width: 2;
  }
  svg.filled {
    fill: currentColor;
  }
</style>
