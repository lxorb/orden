<script lang="ts">
  import type { Component } from 'svelte'
  import { NextRow, PhonePage, PushStack, YouPage } from '../../phone-kit/src/api'
  import { SwitchRow } from '../../ui-controls/src/api'

  const {
    quiet,
    Blocked,
  }: {
    quiet: {
      readonly previews: boolean
      readonly sound: boolean
      setPreviews(on: boolean): void
      setSound(on: boolean): void
    }
    Blocked: Component
  } = $props()
  let blocked = $state(false)
</script>

<PushStack shown={blocked ? true : null} onback={() => (blocked = false)} name="blocked">
  {#snippet under()}
    <YouPage data-chat-settings>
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
    <PhonePage title="Blocked people" name="blocked">
      <Blocked />
    </PhonePage>
  {/snippet}
</PushStack>
