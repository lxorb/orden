<script lang="ts">
  import type { Snippet } from 'svelte'
  import { readableSize } from '../../accounts/src/api'
  import { modes } from '../../modes/src/api'
  import { currentWindow, every, invoke, quietly } from '../../platform/src/api'
  import { windowButtons } from '../../titlebar/src/api'
  import { ProgressScreen } from '../../ui-kit/src/late'
  import { WindowState } from '../../windows/src/api'

  modes.restore()
  const buttons = windowButtons as Snippet<[WindowState]>
  const shape = new WindowState()
  $effect(() => shape.follow(currentWindow))
  let now = $state.raw({ checking: false, done: 0, all: 0 })
  const look = () => void invoke('copied_so_far').then((said) => (now = said), quietly)
  $effect(() => {
    look()
    return every(look, 250)
  })
  const whole = $derived(readableSize(now.all))
  const part = $derived(readableSize(now.done).replace(whole.slice(whole.indexOf(' ')), ''))
</script>

<ProgressScreen
  label={now.checking ? 'Checking the copy' : 'Copying your notes'}
  share={now.all && now.done / now.all}
  said={now.all ? `${part} of ${whole}` : ''}
>
  {#snippet top()}{@render buttons(shape)}{/snippet}
</ProgressScreen>
