<script lang="ts">
  import { closeOnBack } from '../../ui-kit/src/api'

  const { open, onback }: { open: boolean; onback: () => void } = $props()
  let backs = $state(0)
  $effect.pre(() => {
    void backs
    return closeOnBack(open, () => {
      onback()
      backs += 1
    })
  })
</script>
