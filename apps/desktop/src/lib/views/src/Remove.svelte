<script lang="ts">
  import { Cross } from '../../ui-kit/src/api'

  const { onclick }: { onclick: () => void } = $props()
</script>

<button type="button" class="orden-glyph" title="Remove" aria-label="Remove" {onclick}><Cross small /></button>
