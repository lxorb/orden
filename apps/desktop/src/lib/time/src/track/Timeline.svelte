<script lang="ts">
  import { PhonePage } from '../../../phone-kit/src/api'
  import TimelineView from '../TimelineView.svelte'

  const { day, title, now }: { day: number; title: string; now: number } = $props()
</script>

<PhonePage data-track-timeline {title} name="timeline">
  <TimelineView {day} {now} />
</PhonePage>
