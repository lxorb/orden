<script lang="ts">
  import { closeOnBack } from './backstack.svelte'

  const { open = true, onback, under = false }: { open?: boolean; onback: () => unknown; under?: boolean } = $props()
  $effect.pre(() => closeOnBack(open, () => onback(), under))
</script>
