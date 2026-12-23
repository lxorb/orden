<script lang="ts">
  import { settingsWindow, untilLoaded } from '@orden/contracts'
  import { formerLeftDoor } from '../../launch/src/api'
  import Notice from './Notice.svelte'

  type Held = Awaited<ReturnType<typeof formerLeftDoor>>['formerLeft']
  let held = $state<Held | null>(null)
  void untilLoaded(formerLeftDoor).then((one) => (held = one.formerLeft))
  const dismiss = () => held?.dismiss()
</script>

<Notice
  showing={held?.showing ?? false}
  words={held?.said.toast ?? ''}
  label="Show in Settings"
  run={() => {
    dismiss()
    settingsWindow().show('general')
  }}
  ongone={dismiss}
/>
