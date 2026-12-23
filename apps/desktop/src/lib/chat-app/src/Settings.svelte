<script lang="ts">
  import type { Component } from 'svelte'
  import { NextRow, PhonePage, PushStack, SwitchRow, YouPage } from '../../phone-kit/src/api'
  import { closeOnBack } from '../../ui-kit/src/api'

  const {
    quiet,
    Blocked,
    onclose,
  }: {
    quiet: {
      readonly previews: boolean
      readonly sound: boolean
      setPreviews(on: boolean): void
      setSound(on: boolean): void
    }
    Blocked: Component
    onclose: () => void
  } = $props()
  let blocked = $state(false)
  $effect(() => closeOnBack(blocked, () => (blocked = false)))
</script>

<PushStack shown={blocked ? true : null} onback={() => (blocked = false)} name="blocked">
  {#snippet under()}
    <YouPage data-chat-settings onback={onclose}>
      <h2 class="orden-section">Notifications</h2>
      <div class="card">
        <SwitchRow
          label="Show message text"
          on={quiet.previews}
          data-chat-switch="previews"
          onchange={(on: boolean) => quiet.setPreviews(on)}
        />
        <SwitchRow
          label="Sound"
          on={quiet.sound}
          data-chat-switch="sound"
          onchange={(on: boolean) => quiet.setSound(on)}
        />
        <NextRow label="Blocked people" onclick={() => (blocked = true)} />
      </div>
    </YouPage>
  {/snippet}
  {#snippet over()}
    <PhonePage title="Blocked people" onback={() => (blocked = false)} name="blocked">
      <Blocked />
    </PhonePage>
  {/snippet}
</PushStack>
