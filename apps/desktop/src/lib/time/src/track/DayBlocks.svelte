<script lang="ts">
  import Blocks from '../Blocks.svelte'
  import { spanAt } from '../days'
  import { watchedMinutes } from '../watched.svelte'

  const {
    now,
    day,
    lands = false,
    onmanage,
  }: { now: number; day: string; lands?: boolean; onmanage: () => void } = $props()
  const span = $derived(spanAt('day', day))
  const minutes = watchedMinutes(() => span)
</script>

<Blocks from={span[0]} to={span[1]} {now} minutes={minutes.list} untracked single phone {lands} {onmanage} />
