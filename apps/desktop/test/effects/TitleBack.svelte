<script lang="ts">
  import { BackButton, BackLayer } from '../../src/lib/ui-kit/src/api'

  const { onback }: { onback: () => void } = $props()
</script>

<BackLayer {onback} under>
  <BackButton />
</BackLayer>
