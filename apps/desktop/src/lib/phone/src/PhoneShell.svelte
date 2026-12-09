<script lang="ts">
  import { onMount, type Snippet, untrack } from 'svelte'
  import type { SettingsSectionId } from '@orden/contracts'
  import { sidebarPart } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { NextRow, PhoneHeader, PushStack, YouPage } from '../../phone-kit/src/api'
  import { settings, settingsSections } from '../../settings/src/api'
  import { settingsSurface, showFeedback } from '../../surfaces/src/api'
  import { closeOnBack, Unloaded } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'

  const { under }: { under: Snippet } = $props()
  type Sections = Awaited<ReturnType<typeof settingsSections>>
  let sections = $state.raw<Sections | null>(null)
  onMount(() => void settingsSections().then((one) => (sections = one)))
  const PHONE_LABELS: Partial<Record<SettingsSectionId, string>> = { appearance: 'Themes, fonts and text' }
  const DESK_ONLY: ReadonlySet<SettingsSectionId> = new Set(['shortcuts'])
  const groups = $derived(
    (sections?.sectionGroups() ?? [])
      .map((group, index) => ({
        name: sections?.GROUP_NAMES[index] ?? '',
        items: group.filter((one) => !DESK_ONLY.has(one.id)),
      }))
      .filter((group) => group.items.length),
  )
  const you = $derived(settings.paged !== null)
  const search = $derived(settings.paged?.search ?? false)
  const section = $derived(settings.paged?.section ?? null)
  const titleOf = (id: SettingsSectionId) => {
    const found = groups.flatMap((group) => group.items).find((one) => one.id === id)
    return found?.title ?? found?.label ?? 'Settings'
  }
  const pad = sidebarPart('scratchpad')
  const back = () => settings.back()
  $effect(() => closeOnBack(you, back))
  $effect(() => closeOnBack(search, back))
  $effect(() => closeOnBack(section !== null, back))
  $effect(() => {
    if (workspace.settingsTab) workspace.closeSettings()
  })
  let at = untrack(() => workspace.activeTabId)
  $effect(() => {
    const now = workspace.activeTabId
    if (now === at) return
    at = now
    untrack(close)
  })
  function close() {
    settings.paged = null
  }
  function scratchpad() {
    close()
    pad?.toggle?.()
  }
  function feedback() {
    close()
    showFeedback()
  }
</script>

{#snippet panel(title: string, searching: boolean)}
  <div class="page" data-phone-page={searching ? 'search' : section}>
    <PhoneHeader {title} onback={back} />
    <div class="page">
      {#await settingsSurface() then Panel}
        <Panel paged {searching} />
      {:catch}
        <Unloaded />
      {/await}
    </div>
  </div>
{/snippet}

<PushStack shown={you ? true : null} onback={back} {under} name="you">
  {#snippet over()}
    <div class="safe">
      <PushStack shown={section} onback={back} name="settings">
        {#snippet under()}
          <PushStack shown={search ? true : null} onback={back} name="settings-search">
            {#snippet under()}
              <YouPage onback={back}>
                <div class="card found">
                  <NextRow label="Search settings" onclick={() => settings.seek()} />
                </div>
                {#each groups as group (group.name)}
                  <h2 class="orden-section">{group.name}</h2>
                  <div class="card">
                    {#each group.items as item (item.id)}
                      <NextRow label={PHONE_LABELS[item.id] ?? item.label} onclick={() => settings.page(item.id)} />
                    {/each}
                  </div>
                {/each}
                {#snippet after()}
                  {#if pad}
                    <button type="button" class="orden-row" data-phone-scratchpad onclick={scratchpad}
                      >Scratchpad</button
                    >
                  {/if}
                  <button type="button" class="orden-row" data-phone-feedback onclick={feedback}>Send feedback</button>
                  {#if !account.user && !account.unreached}
                    <button type="button" class="orden-row" data-phone-sign-in onclick={() => (account.open = true)}
                      >Sign in</button
                    >
                  {/if}
                {/snippet}
              </YouPage>
            {/snippet}
            {#snippet over()}
              {@render panel('Search settings', true)}
            {/snippet}
          </PushStack>
        {/snippet}
        {#snippet over(id: SettingsSectionId)}
          {@render panel(titleOf(id), false)}
        {/snippet}
      </PushStack>
    </div>
  {/snippet}
</PushStack>

<style>
  .safe {
    --card-radius: var(--radius-row);
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: var(--inset-top) var(--inset-right) 0 var(--inset-left);
    background: var(--bg);
  }
  .page {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .found {
    margin-top: var(--space-5);
  }
</style>
