<script lang="ts">
  import Blocks from '../Blocks.svelte'
  import { daysAfter } from '../days'
  import { watchedMinutes } from '../watched.svelte'

  const {
    now,
    day,
    lands = false,
    onmanage,
  }: { now: number; day: number; lands?: boolean; onmanage: () => void } = $props()
  const to = $derived(daysAfter(day, 1))
  const minutes = watchedMinutes(() => [day, to])
</script>

<Blocks from={day} {to} {now} minutes={minutes.list} untracked single phone {lands} {onmanage} />
