<script lang="ts">
  import type { Component } from 'svelte'
  import { NextRow, PhonePage, PushStack, YouPage } from '../../phone-kit/src/api'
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
  const SWITCHES = [
    {
      id: 'previews',
      label: 'Show message text',
      on: () => quiet.previews,
      set: (on: boolean) => quiet.setPreviews(on),
    },
    { id: 'sound', label: 'Sound', on: () => quiet.sound, set: (on: boolean) => quiet.setSound(on) },
  ]
</script>

<PushStack shown={blocked ? true : null} onback={() => (blocked = false)} name="blocked">
  {#snippet under()}
    <div class="settings" data-chat-settings>
      <YouPage onback={onclose}>
        <h2 class="orden-section">Notifications</h2>
        <div class="card">
          {#each SWITCHES as one (one.id)}
            <button
              type="button"
              role="switch"
              class="orden-row line"
              aria-checked={one.on()}
              data-chat-switch={one.id}
              onclick={() => one.set(!one.on())}
            >
              <span>{one.label}</span>
              <span class="orden-switch" class:on={one.on()} aria-hidden="true"></span>
            </button>
          {/each}
          <NextRow label="Blocked people" onclick={() => (blocked = true)} />
        </div>
      </YouPage>
    </div>
  {/snippet}
  {#snippet over()}
    <PhonePage title="Blocked people" onback={() => (blocked = false)} name="blocked">
      <Blocked />
    </PhonePage>
  {/snippet}
</PushStack>

<style>
  .settings {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .line {
    justify-content: space-between;
  }
</style>
