<script lang="ts">
  import CalendarDays from 'lucide/dist/esm/icons/calendar-days.mjs'
  import { setWeekStart } from '../../look-sync/src/api'
  import { menu } from '../../ui-kit/src/api'
  import { WEEK_CHOICES, weekChosen } from '../../week/src/api'
  import NextRow from './NextRow.svelte'

  const LABEL = 'First day of the week'
  const chosen = $derived(WEEK_CHOICES.find((one) => one.start === weekChosen())?.label ?? '')
  function choose() {
    menu.show(
      'app',
      new MouseEvent('contextmenu'),
      WEEK_CHOICES.map((one) => ({
        label: one.label,
        icon: CalendarDays,
        checked: one.start === weekChosen(),
        run: () => setWeekStart(one.start),
      })),
      { title: LABEL },
    )
  }
</script>

<NextRow label={LABEL} value={chosen} onclick={choose} />
