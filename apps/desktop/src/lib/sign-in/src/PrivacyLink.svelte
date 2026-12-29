<script lang="ts">
  import { unawaited } from '@orden/contracts'
  import { openExternal } from '../../platform/src/api'
</script>

<button class="orden-button is-quiet" type="button" onclick={() => unawaited(openExternal('https://orden.so/privacy'))}>
  Privacy
</button>
