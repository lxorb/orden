<script lang="ts">
  import { giveTabShown } from '../../platform/src/api'
  import { TodosBoard } from '../src/api'

  let shown = $state(true)
  giveTabShown(() => shown)
  export const show = (next: boolean) => (shown = next)
</script>

<TodosBoard />
