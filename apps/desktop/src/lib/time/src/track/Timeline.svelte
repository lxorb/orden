<script lang="ts">
  import { PhonePage } from '../../../phone-kit/src/api'
  import TimelineView from '../TimelineView.svelte'

  const { day, title, now, onback }: { day: number; title: string; now: number; onback: () => void } = $props()
</script>

<div class="timeline" data-track-timeline>
  <PhonePage {title} {onback} name="timeline">
    <TimelineView {day} {now} />
  </PhonePage>
</div>

<style>
  .timeline {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
