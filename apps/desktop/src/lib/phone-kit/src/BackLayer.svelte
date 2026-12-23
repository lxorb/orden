<script lang="ts">
  import { closeOnBack } from '../../ui-kit/src/api'

  const { open, onback }: { open: boolean; onback: () => void } = $props()
  $effect.pre(() => closeOnBack(open, () => onback()))
</script>
