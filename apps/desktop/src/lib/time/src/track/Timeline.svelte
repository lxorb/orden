<script lang="ts">
  import { PhonePage } from '../../../phone-kit/src/api'
  import TimelineView from '../TimelineView.svelte'

  const { day, title, now, onback }: { day: number; title: string; now: number; onback: () => void } = $props()
</script>

<PhonePage data-track-timeline {title} {onback} name="timeline">
  <TimelineView {day} {now} />
</PhonePage>
