<script lang="ts">
  import {
    SEARCH_MARK,
    closeOnBack,
    arrive,
    segmented,
    whileHere,
    scrollbar,
    showCombination,
    prompt,
    viewport,
    Cross,
    retried,
    Unloaded,
    held,
  } from '../../ui-kit/src/api'
  import { tick } from 'svelte'
  import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
  import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
  import { cubicOut } from 'svelte/easing'
  import { Swatches } from '../../ui-controls/src/api'
  import { account, readableSize, usage } from '../../accounts/src/api'
  import { accelerator, EditRow, Glyph, Hint, Switch, Select } from '../../ui-controls/src/api'
  import DefaultBrowser from './DefaultBrowser.svelte'
  import { doubles } from './doubles'
  import FontPicker from './FontPicker.svelte'
  import {
    portOf,
    type SettingsPart,
    type SettingsPartHost,
    settingsPartsIn,
    type TerminalKeyRow,
    type TerminalKeys,
    whenLoaded,
  } from '@orden/contracts'
  import { Outward } from '../../ui-controls/src/api'
  import { Icon } from '../../glyphs/src/api'
  import { Addresses, Leaving, NameRow, Security } from '../../accounts-ui/src/api'
  import SyncPane from './SyncPane.svelte'
  import { holdScroll } from '../../panes/src/api'
  import type { SettingsSectionId } from '@orden/contracts'
  import { settings } from './window.svelte'
  import {
    BY_ID,
    CATEGORIES,
    doubleTaps,
    offeredHere,
    type Preset,
    SHORTCUTS,
    shortcutPresets,
    shortcuts,
  } from '../../shortcuts/src/api'
  import { Rebind } from './rebind.svelte'
  import { globalKeys, noteFor } from './global-keys.svelte'
  import { landing } from './landing.svelte'
  import { places as paneRows } from './places'
  import { offers } from './ask-settings'
  import { GROUP_NAMES, ICONS, sectionGroups } from './sections'
  import { type Place, search } from './settings-search'
  import { openExternal } from '../../platform/src/api'
  import ThemeStore from './ThemeStore.svelte'
  import { store } from '../../theme-looks/src/api'
  import { type Field, type PictureSide, preferences } from './preferences'
  import { type Default, defaultOf, resettable } from './defaults'
  import { shortcutField, vimField } from './shortcut-fields'
  import { workspace } from '../../workspace/src/api'
  import { dur, fly, slide } from '../../platform/src/api'
  import { rootedAt, waited } from '../../platform/src/api'

  const { paged = false, searching = false }: { paged?: boolean; searching?: boolean } = $props()
  let refused = $state<string | null>(null)
  let leaving = $state(false)
  const LIT = 1400
  const GROUPS = $derived(sectionGroups())
  const SECTIONS = $derived(GROUPS.flat())
  const titleOf = (id: SettingsSectionId) => {
    const one = SECTIONS.find((item) => item.id === id)
    return one?.title ?? one?.label ?? ''
  }
  const spaceName = $derived(rootedAt(workspace.spaces, settings.space ?? workspace.activeSpace?.root ?? null)?.name)
  const headOf = (id: SettingsSectionId) => (id === 'space' && spaceName ? spaceName : titleOf(id))
  const SIDE_BY_SIDE = 560
  let width = $state(0)
  const stacked = $derived(viewport.touch || viewport.narrow || (width > 0 && width < SIDE_BY_SIDE))
  let query = $state('')
  let detailed = $state.raw<SettingsPart | null>(null)
  const hostOf = (part: SettingsPart): SettingsPartHost => ({
    detail: (open) => {
      if (open) detailed = part
      else if (detailed === part) detailed = null
    },
  })
  const panes = $derived(preferences())
  const current = $derived(panes.find((one) => one.id === settings.section))
  const places = $derived.by((): Place[] => {
    const all: Place[] = [
      ...paneRows(),
      {
        section: 'shortcuts',
        label: 'Conflicts',
        text: ['Conflicts', 'Keys that are both', 'Same key', 'Terminal', 'Shortcuts'],
      },
      ...SHORTCUTS.filter(offeredHere).map((one): Place => ({
        section: 'shortcuts',
        label: one.label(),
        text: [shown(shortcuts.keyFor(one.id)) ?? '', 'Shortcuts'],
      })),
    ]
    return all.map((place) => ({ ...place, text: [...place.text, titleOf(place.section)] }))
  })
  const found = $derived(search(query, panes, places))
  $effect(() => {
    if (!SECTIONS.some((one) => one.id === settings.section)) settings.section = 'account'
  })
  $effect(() => () => {
    store.close()
    rebind.forget()
  })
  $effect(() => {
    if (settings.section !== 'account') leaving = false
  })
  let sheet = $state<HTMLElement>()
  $effect(() => {
    if (!settings.asked || !sheet) return
    const into = sheet
    void tick().then(() =>
      ['.bar button', '.item.is-on', '.item']
        .map((one) => into.querySelector<HTMLElement>(one))
        .find(Boolean)
        ?.focus({ preventScroll: true }),
    )
  })
  let body = $state<HTMLElement>()
  $effect(() => {
    const label = landing.label
    const box = body
    if (!label || !box) return
    query = ''
    keyFilter = ''
    const frame = requestAnimationFrame(() => {
      landing.label = null
      const row = [...box.querySelectorAll<HTMLElement>('.orden-setting')].find((one) =>
        one.querySelector('.name')?.textContent.trim().startsWith(label),
      )
      if (!row) return
      for (let one: HTMLElement | null = row; one && one !== box; one = one.parentElement) {
        holdScroll(one)
      }
      holdScroll(box)
      row.scrollIntoView({ block: 'center' })
      row.classList.add('landed')
      void waited(LIT).then(() => row.classList.remove('landed'))
    })
    return () => cancelAnimationFrame(frame)
  })
  function go(section: SettingsSectionId) {
    if (paged) {
      settings.page(section)
      return
    }
    query = ''
    settings.section = section
    settings.listing = false
  }
  const offered = () => offers(panes, places, titleOf)
  let asking = $state<{ ask(): Promise<void> }>()
  function goTo(section: SettingsSectionId, label: string) {
    go(section)
    landing.label = label || null
  }
  const listed = (field: Extract<Field, { kind: 'select' }>) =>
    !field.open &&
    field.options.length > 1 &&
    field.options.length <= 4 &&
    (!!field.hint || field.options.some((one) => one.note))
  const offer = (field: Field) => resettable(() => defaultOf(field))
  const fraction = (field: Extract<Field, { kind: 'slider' }>, value: number) =>
    ((value - field.min) / (field.max - field.min)) * 100
  function dialled(field: Extract<Field, { kind: 'slider' }>, input: HTMLInputElement, kept: boolean) {
    const value = Number(input.value)
    if (kept || !field.preview) field.set(value)
    else field.preview(value)
  }
  function typed(field: Extract<Field, { kind: 'text' }>, value: string) {
    const wrong = (field.check?.(value) ?? null) !== null
    refused = wrong ? field.label : null
    if (!wrong) field.set(value)
  }
  function placing(side: PictureSide, press: PointerEvent) {
    const thumb = press.currentTarget
    if (!(thumb instanceof HTMLElement) || press.button !== 0) return
    const start = { x: press.clientX, y: press.clientY }
    let dragged = false
    thumb.setPointerCapture(press.pointerId)
    const at = (event: PointerEvent): [number, number] => {
      const box = thumb.getBoundingClientRect()
      return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]
    }
    const move = (event: PointerEvent) => {
      if (!dragged && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return
      if (!side.picture()) return
      dragged = true
      side.place(...at(event), false)
    }
    const up = (event: PointerEvent) => {
      thumb.removeEventListener('pointermove', move)
      thumb.removeEventListener('pointerup', up)
      thumb.removeEventListener('pointercancel', up)
      if (event.type === 'pointercancel') return
      if (dragged) side.place(...at(event), true)
      else side.choose()
    }
    thumb.addEventListener('pointermove', move)
    thumb.addEventListener('pointerup', up)
    thumb.addEventListener('pointercancel', up)
  }
  const rebind = new Rebind()
  let keyFilter = $state('')
  const shown = (key: string | null) => (key ? showCombination(key, shortcuts.platform) : null)
  const here = whileHere()
  let presets = $state.raw<Preset[]>([])
  void here(shortcutPresets()).then((one) => (presets = one.PRESETS))
  let terminalKeys = $state.raw<TerminalKeys | null>(null)
  const keysPort = portOf('terminal.keys')
  if (keysPort.ok) void here(keysPort.value.keys()).then((one) => (terminalKeys = one))
  const clashes = $derived(doubles())
  const shared = $derived(terminalKeys?.rows() ?? [])
  const OWNERS = [
    ['app', 'Orden'],
    ['shell', 'Terminal'],
  ] as const
  const presetChoices = $derived([
    ...presets.map((one) => ({ value: one.id, label: one.label() })),
    ...(shortcuts.preset === 'custom' ? [{ value: 'custom', label: 'Custom' }] : []),
  ])
  const presetDefault = (): Default | null => {
    const chosen = presets.find((one) => one.id === 'default')
    if (!chosen) return null
    return {
      said: chosen.label(),
      held: shortcuts.preset === 'default',
      locked: false,
      reset: () => void choosePreset('default'),
    }
  }
  const sharedDefault = (keys: TerminalKeys, row: TerminalKeyRow): Default | null =>
    row.locked
      ? null
      : {
          said: OWNERS.find(([value]) => value === row.initial)?.[1] ?? row.initial,
          held: keys.wayOf(row) === row.initial,
          locked: false,
          reset: () => keys.give(row, null),
        }
  async function choosePreset(id: string) {
    const preset = presets.find((one) => one.id === id)
    if (!preset) return
    if (shortcuts.preset === 'custom') {
      const sure = await prompt.confirm({
        title: 'Replace your own keys?',
        detail: 'The keys you changed go back to what this keyboard says.',
        confirmLabel: 'Replace',
      })
      if (!sure) return
    }
    shortcuts.choose(preset)
  }
  const keyGroups = $derived.by(() => {
    const needle = keyFilter.trim().toLowerCase()
    const has = (text: string | null) => !!text && text.toLowerCase().includes(needle)
    return CATEGORIES.map((category) => ({
      id: category.id,
      label: category.label(),
      rows: SHORTCUTS.filter((one) => one.category === category.id && offeredHere(one)).filter(
        (one) => !needle || has(one.label()) || has(shown(shortcuts.keyFor(one.id))) || has(category.label()),
      ),
    })).filter((group) => group.rows.length)
  })
  $effect(() => {
    if (!rebind.listening) return
    const record = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      rebind.record(event)
    }
    window.addEventListener('keydown', record, true)
    let unheard: (() => void) | undefined
    const unwanted = whenLoaded(doubleTaps, ({ hearTaps }) => {
      unheard = hearTaps((key) => rebind.tapped(key))
    })
    return () => {
      window.removeEventListener('keydown', record, true)
      unwanted()
      unheard?.()
    }
  })
  $effect(() => {
    if (settings.section !== 'shortcuts') rebind.forget()
  })
  $effect(() => {
    if (settings.section === 'shortcuts') globalKeys.follow()
  })
  const enter = (x: number) => (stacked && !paged ? { x, duration: dur(200), easing: cubicOut } : { duration: dur(0) })
  $effect.pre(() => closeOnBack(stacked && !settings.listing && !paged, () => (settings.listing = true)))
  const askSettings = /* @__PURE__ */ held(() => import('./AskSettings.svelte'))
  const recentlyDeleted = held(() => import('./RecentlyDeleted.svelte'))
  const accountsUi = retried(() => import('../../accounts-ui/src/api'))
  const profile = retried(() => accountsUi().then((ui) => ui.profileRows()))
  const partLoads = new WeakMap<SettingsPart, () => ReturnType<SettingsPart['load']>>()
  function partLoad(part: SettingsPart) {
    const load = partLoads.get(part) ?? retried(() => part.load())
    partLoads.set(part, load)
    return load
  }
</script>

<div
  bind:this={sheet}
  class="sheet"
  class:phone={stacked}
  class:paged
  bind:clientWidth={width}
  role="region"
  aria-label="Settings"
  data-region="editor"
>
  {#if stacked && !settings.listing && !paged}
    <header class="bar">
      <button class="orden-glyph" aria-label="Back" onclick={() => (settings.listing = true)}>
        <svg class="orden-mirror" viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" /></svg>
      </button>

      <h2>{headOf(settings.section)}</h2>
    </header>
  {/if}

  {#if searching || (!paged && (!stacked || settings.listing))}
    <nav data-scrolls use:scrollbar in:fly={enter(-24)}>
      {#if !stacked}
        <h1>Settings</h1>
      {/if}

      <label class="orden-field search">
        <svg class="orden-field-mark" viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>
        <input
          bind:value={query}
          placeholder="Search settings"
          spellcheck="false"
          autocapitalize="off"
          autocorrect="off"
          onkeydown={(event) => {
            if (event.key !== 'Enter' || event.isComposing || found.length) return
            event.preventDefault()
            void asking?.ask()
          }}
        />
      </label>

      {#if stacked && query}
        {@render results()}
      {:else if !searching}
        {#each GROUPS as group, index (index)}
          <section class="group">
            <h2 class="over">{GROUP_NAMES[index]}</h2>
            <div class="rows">
              {#each group as item (item.id)}
                <button
                  class="item orden-row is-tall"
                  class:is-on={!stacked && !query && settings.section === item.id}
                  onclick={() => go(item.id)}
                >
                  <svg class="glyph orden-row-mark" viewBox="0 0 16 16"><path d={ICONS[item.id]} /></svg>
                  <span class="orden-row-label">{item.label}</span>
                  <svg class="chevron orden-mirror" viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" /></svg>
                </button>
              {/each}
            </div>
          </section>
        {/each}
      {/if}
    </nav>
  {/if}

  {#if !searching && (paged || !stacked || !settings.listing)}
    <div
      class="body"
      data-scrolls
      data-scroll-key={query && !stacked ? 'search' : settings.section}
      bind:this={body}
      use:scrollbar={settings.section}
      in:fly={enter(24)}
    >
      {#if query && !stacked}
        <div class="pane">
          <h2 class="orden-pane-head">Search settings</h2>
          {@render results()}
        </div>
      {:else}
        {#key settings.section}
          <div class="pane" in:arrive>
            {#if !stacked}
              <h2 class="orden-pane-head">{headOf(settings.section)}</h2>
            {/if}
            {@render pane()}
          </div>
        {/key}
      {/if}

      {#if settings.error}
        <p class="hint bad" transition:slide={{ duration: dur(160) }}>{settings.error}</p>
      {/if}
    </div>
  {/if}
</div>

{#if !searching}
  <ThemeStore />
{/if}

{#snippet asker()}
  {#if __AI__}
    {#await askSettings() then AskSettings}
      <div class="card"><AskSettings bind:this={asking} said={query} offers={offered} ongo={goTo} /></div>
    {:catch}
      <Unloaded />
    {/await}
  {/if}
{/snippet}

{#snippet results()}
  {#if found.length}
    <div class="card">
      {#each found as hit, index (index)}
        {#if hit.kind === 'field'}
          {@render row(hit.field, hit.pane.label)}
        {:else}
          {@const label = hit.kind === 'place' ? hit.label : ''}
          <button
            class="orden-setting setting link"
            onclick={() => {
              go(hit.section)
              landing.label = label
            }}
          >
            <span class="name">{hit.label}<small>{titleOf(hit.section)}</small></span>
            <svg class="chevron orden-mirror" viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" /></svg>
          </button>
        {/if}
      {/each}
    </div>
  {:else if !__AI__}
    <p class="note">Nothing matches.</p>
  {/if}
  {@render asker()}
{/snippet}

{#snippet named(field: Field, where?: string)}
  {#if field.icon}
    <span class="glyph" aria-hidden="true"><Icon icon={null} fallback={field.icon} /></span>
  {/if}
  <span class="name">
    <span class="what"
      >{field.label}{#if field.hint}<Hint text={field.hint} />{/if}</span
    >
    {#if where}<small>{where}</small>{/if}
  </span>
{/snippet}

{#snippet row(field: Field, where?: string)}
  {#if field.shown?.() === false}{:else if field.kind === 'switch'}
    {@const held = field.get()}
    {@const locked = field.locked?.() ?? false}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div
      class="orden-setting setting"
      class:pressable={!locked}
      {@attach offer(field)}
      onclick={() => {
        if (!locked) field.set(!field.get())
      }}
    >
      {@render named(field, where)}
      <Switch on={held} label={field.label} disabled={locked} onchange={(on: boolean) => field.set(on)} />
    </div>
  {:else if field.kind === 'slider'}
    {@const held = field.get()}
    <div class="orden-setting setting sliding" {@attach offer(field)}>
      {@render named(field, where)}
      <span class="value">{held}{field.unit ?? ''}</span>
      <input
        class="slider orden-slider"
        type="range"
        min={field.min}
        max={field.max}
        step={field.step}
        value={held}
        aria-label={field.label}
        style:--fill="{fraction(field, held)}%"
        oninput={(event) => dialled(field, event.currentTarget, false)}
        onchange={(event) => dialled(field, event.currentTarget, true)}
      />
    </div>
  {:else if field.kind === 'segmented'}
    {@const held = field.get()}
    <div class="orden-setting setting" {@attach offer(field)}>
      {@render named(field, where)}
      {#if field.key === 'appearance.mode' && !where}
        <div class="looks" role="radiogroup" aria-label={field.label}>
          {#each field.options as one (one.value)}
            <button
              type="button"
              role="radio"
              aria-checked={one.value === held}
              class:on={one.value === held}
              disabled={one.disabled}
              onclick={() => field.set(one.value)}
            >
              <span class="view" aria-hidden="true">
                {#each one.value === 'system' ? ['light', 'dark'] : [one.value] as scheme (scheme)}
                  <span class="half" data-theme={scheme}>
                    <i class="side"><b></b><b></b><b></b></i>
                    <i class="page"><b></b><b></b><b></b><b></b></i>
                  </span>
                {/each}
              </span>
              <span class="said"><span class="ring" aria-hidden="true"></span>{one.label}</span>
            </button>
          {/each}
        </div>
      {:else}
        <div class="orden-segmented" role="radiogroup" aria-label={field.label} use:segmented>
          {#each field.options as one (one.value)}
            <button
              type="button"
              role="radio"
              aria-checked={one.value === held}
              class:on={one.value === held}
              disabled={one.disabled}
              onclick={() => field.set(one.value)}
            >
              {one.label}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {:else if field.kind === 'swatches'}
    <div class="orden-setting setting" {@attach offer(field)}>
      {@render named(field, where)}
      <div class="orden-setting-value is-wrapping">
        <Swatches
          options={field.options}
          label={field.label}
          chosen={field.get()}
          onchoose={(value: string) => field.set(value)}
          pair={field.pair}
        />
      </div>
    </div>
  {:else if field.kind === 'picture'}
    <div class="orden-setting setting">
      {@render named(field, where)}
      <span class="pictures">
        {#each field.sides as side, index (index)}
          {@const held = side.picture()}
          {@const [x, y] = side.focus()}
          <span class="picture" class:current={side.current}>
            <button
              type="button"
              class="thumb"
              class:field={!held}
              style:background-image={held ? `url("${held}")` : undefined}
              style:background-position="{x * 100}% {y * 100}%"
              title={side.label}
              aria-label="Choose a picture: {side.label}"
              onpointerdown={(event) => placing(side, event)}
              onkeydown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                side.choose()
              }}
            >
              {#if held}<span class="focus" style:left="{x * 100}%" style:top="{y * 100}%"></span>{/if}
            </button>
            {#if side.own()}
              <button
                type="button"
                class="orden-glyph drop"
                title="Remove picture"
                aria-label="Remove picture: {side.label}"
                onclick={() => side.remove()}><Cross /></button
              >
            {/if}
          </span>
        {/each}
        {#if field.more}
          {@const more = field.more}
          <button type="button" class="orden-chip" onclick={() => more.choose()}>{more.label}</button>
        {/if}
      </span>
    </div>
  {:else if field.kind === 'value' && field.button}
    <EditRow label={field.label} value={field.get()} word={field.does} onedit={() => field.press()} />
  {:else if field.kind === 'value'}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="orden-setting setting pressable" title={field.does} onclick={() => field.press()}>
      {@render named(field, where)}
      <span
        class="value said"
        role="button"
        tabindex="0"
        onkeydown={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return
          event.preventDefault()
          field.press()
        }}>{field.get()}</span
      >
    </div>
  {:else if field.kind === 'text'}
    {#if field.font}
      <div class="orden-setting setting" {@attach offer(field)}>
        {@render named(field, where)}
        <FontPicker
          value={field.get()}
          placeholder={field.placeholder}
          mono={field.font.mono}
          label={field.label}
          onchange={(family: string) => field.set(family)}
        />
      </div>
    {:else}
      <label class="orden-setting setting" {@attach offer(field)}>
        {@render named(field, where)}
        <input
          class="orden-field is-value is-plain"
          type="text"
          value={field.get()}
          placeholder={field.placeholder}
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
          aria-invalid={refused === field.label}
          oninput={field.live ? (event) => typed(field, event.currentTarget.value) : undefined}
          onchange={field.live ? undefined : (event) => typed(field, event.currentTarget.value)}
        />
      </label>
    {/if}
  {:else if field.kind === 'select'}
    {@const held = field.get()}
    <div class="orden-setting setting" {@attach offer(field)}>
      {@render named(field, where)}
      {#if listed(field) && !where}
        <div class="choices" role="radiogroup" aria-label={field.label}>
          {#each field.options as one (one.value)}
            <button
              type="button"
              role="radio"
              aria-checked={one.value === held}
              class:on={one.value === held}
              onclick={() => field.set(one.value)}
            >
              <span class="ring" aria-hidden="true"></span>
              <span class="said"
                >{one.label}{#if one.note}<small>{one.note}</small>{/if}</span
              >
            </button>
          {/each}
        </div>
      {:else}
        <div class="orden-setting-value">
          <Select
            value={field.get()}
            options={field.options}
            onchange={(value: string) => field.set(value)}
            label={field.label}
            plain
          />
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet defaultBrowser()}
  <div class="orden-setting setting">
    <span class="name"><span class="what">Default browser</span></span>
    <DefaultBrowser />
  </div>
{/snippet}

{#snippet parts(section: SettingsSectionId)}
  {#each settingsPartsIn(section) as part, index (index)}
    {#if part.shown() && (detailed?.section !== part.section || detailed === part)}
      {#if part.title}<h3>{part.title}</h3>{/if}
      {#if part.card}
        <div class="card">{@render partView(part)}</div>
      {:else}
        {@render partView(part)}
      {/if}
    {/if}
  {/each}
{/snippet}

{#snippet partView(part: SettingsPart)}
  {#await partLoad(part)() then view}
    <div class="part" {@attach (target) => view.show(target, hostOf(part))}></div>
  {:catch}
    <Unloaded />
  {/await}
{/snippet}

{#snippet pane()}
  {#if current}
    {#if current.id === 'sync'}<SyncPane />{/if}
    {#each current.groups as group, index (index)}
      {#if group.title}<h3>{group.title}</h3>{/if}
      {#if group.fields.length || (current.id === 'browser' && index === 0)}
        <div class="card">
          {#if current.id === 'browser' && index === 0}{@render defaultBrowser()}{/if}
          {#each group.fields as field, index (index)}
            {@render row(field)}
            {#if field.key === 'appearance.mode'}{@render themeTools()}{/if}
          {/each}
        </div>
      {/if}

      {#if group.caption}
        {#if group.caption.url}
          {@const url = group.caption.url}
          <p class="hint caption">
            <button class="link" onclick={() => void openExternal(url)}>{group.caption.text}<Outward /></button>
          </p>
        {:else}
          <p class="hint caption">{group.caption.text}</p>
        {/if}
      {/if}
    {/each}

    {@render parts(settings.section)}
  {:else if settings.section === 'account'}
    {#if account.user}
      {#await profile()}
        {@render accountCard()}
      {:then rows}
        <rows.default>{@render accountCard()}</rows.default>
      {:catch}
        {@render accountCard()}
        <Unloaded />
      {/await}

      <h3>Storage</h3>
      <div class="card">
        <div class="stack">
          <div
            class="orden-meter"
            class:is-full={usage.nearlyFull}
            role="progressbar"
            aria-label="Storage"
            aria-valuemin={0}
            aria-valuemax={usage.limit}
            aria-valuenow={usage.used}
          >
            <div class="orden-meter-fill" style:width="{Math.min(100, usage.fraction * 100)}%"></div>
          </div>
          <p class="hint">
            {readableSize(usage.used)} of {readableSize(usage.limit)} used.
          </p>
        </div>
      </div>

      <Security />

      <div class="card">
        <button class="orden-action" onclick={() => void account.leave()}><Glyph node={LogOut} />Sign out</button>
        {#if leaving}
          {#await accountsUi() then ui}
            <ui.DeleteAccount onend={() => (leaving = false)} />
          {:catch}
            <Unloaded />
          {/await}
        {:else}
          <button class="orden-action is-danger" onclick={() => (leaving = true)}
            ><Glyph node={Trash} />Delete account</button
          >
        {/if}
      </div>
    {:else if account.guest}
      <h3>Account</h3>
      <div class="card">
        <NameRow label="Your name" />
      </div>
      <p class="hint caption">What the others in this space see.</p>

      <button class="orden-button" onclick={() => (account.open = true)}> Sign in </button>
    {:else if account.unreached}
      <p class="lead">{account.known?.email ?? 'Account'}</p>
      {#if !account.restoring}<p class="hint">Offline</p>{/if}
    {:else}
      <p class="lead">Not signed in</p>
      <Leaving />
      <button class="orden-button" onclick={() => (account.open = true)}> Sign in </button>
    {/if}
  {:else if settings.section === 'shortcuts'}
    {@render keyboard()}
  {:else if settings.section === 'ai' || settings.section === 'agents' || settings.section === 'llm'}
    {@render parts('ai')}
  {:else if settings.section === 'archived'}
    {@render parts(settings.section)}
  {:else if settings.section === 'space'}
    {@render parts('space')}
  {:else if settings.section === 'members'}
    {@render parts('members')}
  {:else if settings.section === 'trash'}
    {#await recentlyDeleted() then RecentlyDeleted}
      <RecentlyDeleted />
    {:catch}
      <Unloaded />
    {/await}
  {:else if settings.section === 'import'}
    {@render parts('import')}
  {/if}
{/snippet}

{#snippet accountCard()}
  <div class="card">
    <NameRow />
    <Addresses />
  </div>
{/snippet}

{#snippet keyboard()}
  {#if clashes.length || shared.length}
    <section class="shortcut-group conflicts">
      <h3>Conflicts</h3>
      <div class="card">
        {#each clashes as clash (clash.ids.join(' '))}
          <div class="orden-setting setting shortcut double">
            <span class="key held">{shown(clash.key)}</span>
            <span class="name">
              {#each clash.ids as id (id)}
                <span class="what"
                  >{BY_ID.get(id)?.label() ?? id}
                  <button class="link" onclick={() => rebind.listen(id)}
                    >{rebind.listening === id ? 'Press a key…' : 'Change key'}</button
                  >{#if shortcuts.changed(id)}
                    <button class="link" onclick={() => rebind.reset(id)}>Reset</button>{/if}</span
                >
                {#if rebind.turnedDown?.id === id}<small class="warn">{rebind.turnedDown.reason}</small>{/if}
              {/each}
            </span>
          </div>
          {#if rebind.clash && clash.ids.includes(rebind.clash.id)}
            <div class="clash" transition:slide={{ duration: dur(160) }}>
              <span>
                {shown(rebind.clash.key) ?? ''} already runs {rebind.clash.holders
                  .map((one) => one.label())
                  .join(', ')}.
              </span>
              <button class="orden-chip" onclick={() => rebind.takeOver()}>Take it over</button>
              <button class="orden-chip is-quiet" onclick={() => (rebind.clash = null)}>Cancel</button>
            </div>
          {/if}
        {/each}
        {#if terminalKeys && shared.length}
          {@const keys = terminalKeys}
          {#each shared as row (row.ids.join(' '))}
            {@const way = keys.wayOf(row)}
            <div class="orden-setting setting shortcut shared" {@attach resettable(() => sharedDefault(keys, row))}>
              <span class="key held">{row.keys}</span>
              <span class="name">
                <span class="what">{row.label}</span>
              </span>
              <div class="orden-segmented" role="radiogroup" aria-label={row.keys} use:segmented>
                {#each OWNERS as [value, said] (value)}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={way === value}
                    class:on={way === value}
                    disabled={row.locked}
                    title={value === 'shell' ? row.says : row.label}
                    onclick={() => keys.give(row, value)}>{said}</button
                  >
                {/each}
              </div>
              <button
                class="orden-glyph revert"
                disabled={row.locked || way === row.initial}
                title="Reset"
                aria-label="Reset"
                onclick={() => keys.give(row, null)}
              >
                <svg viewBox="0 0 16 16">
                  <path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5M4.4 2.6v2.6h2.6" />
                </svg>
              </button>
            </div>
          {/each}
          <div class="orden-setting setting">
            <span class="name"><span class="what">Ask the first time</span></span>
            <Switch
              on={keys.asksFirst()}
              label="Ask the first time"
              onchange={(on: boolean) => keys.setAsksFirst(on)}
            />
          </div>
        {/if}
      </div>
    </section>
  {/if}

  <div class="card">
    <div class="orden-setting setting" {@attach resettable(presetDefault)}>
      <span class="name"
        ><span class="what"
          >Shortcuts<Hint text="Which app’s keys Orden follows; any key below can still be changed." /></span
        ></span
      >
      <div class="orden-setting-value">
        <Select
          value={shortcuts.preset}
          options={presetChoices}
          onchange={(value: string) => void choosePreset(value)}
          label="Shortcuts"
          plain
        />
      </div>
    </div>

    {@render row(vimField())}
  </div>

  <label class="orden-field search">
    <svg class="orden-field-mark" viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>
    <input
      bind:value={keyFilter}
      placeholder="Search shortcuts"
      spellcheck="false"
      autocapitalize="off"
      autocorrect="off"
    />
  </label>

  <div class="shortcut-list">
    {#each keyGroups as group (group.id)}
      <section class="shortcut-group">
        <h3>{group.label}</h3>
        <div class="card">
          {#each group.rows as entry (entry.id)}
            {@const key = shortcuts.keyFor(entry.id)}
            {@const warning = entry.scope === 'fixed' ? null : shortcuts.warning(key)}
            {@const reach = noteFor(
              globalKeys.keys,
              entry.id,
              shown(key),
              accelerator(key, shortcuts.platform) !== null,
            )}
            <div
              class="orden-setting setting shortcut"
              {@attach resettable(() =>
                entry.scope === 'fixed' ? null : defaultOf(shortcutField(entry), () => rebind.reset(entry.id)),
              )}
            >
              <span class="name">
                <span class="what"
                  >{entry.label()}{#if entry.why}<Hint text={entry.why()} />{/if}</span
                >
                {#if entry.alias}<small>Second key</small>{/if}
                {#if warning}<small class="caution">{warning}</small>{/if}
                {#if reach}<small class="reach"
                    >{reach.text}{#if reach.change}
                      <button class="link" onclick={() => globalKeys.change()}>Change</button>{/if}</small
                  >{/if}
                {#if rebind.turnedDown?.id === entry.id}<small class="warn">{rebind.turnedDown.reason}</small>{/if}
              </span>

              {#if entry.scope === 'fixed'}
                <span class="key held">{shown(key) ?? '–'}</span>
              {:else}
                <button
                  class="key"
                  class:listening={rebind.listening === entry.id}
                  class:none={!key}
                  title={rebind.listening === entry.id
                    ? 'Esc stops recording, Backspace takes the key away.'
                    : undefined}
                  onclick={() => rebind.listen(entry.id)}
                >
                  {rebind.listening === entry.id ? 'Press a key…' : (shown(key) ?? 'Not set')}
                </button>
                <button
                  class="orden-glyph revert"
                  disabled={!shortcuts.changed(entry.id)}
                  title="Reset"
                  aria-label="Reset"
                  onclick={() => rebind.reset(entry.id)}
                >
                  <svg viewBox="0 0 16 16">
                    <path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5M4.4 2.6v2.6h2.6" />
                  </svg>
                </button>
              {/if}
            </div>

            {#if rebind.clash?.id === entry.id}
              <div class="clash" transition:slide={{ duration: dur(160) }}>
                <span>
                  {shown(rebind.clash.key) ?? ''} already runs {rebind.clash.holders
                    .map((one) => one.label())
                    .join(', ')}.
                </span>
                <button class="orden-chip" onclick={() => rebind.takeOver()}>Take it over</button>
                <button class="orden-chip is-quiet" onclick={() => (rebind.clash = null)}>Cancel</button>
              </div>
            {/if}
          {/each}
        </div>
      </section>
    {:else}
      <p class="note">Nothing matches.</p>
    {/each}
  </div>

  <div class="card">
    <button class="orden-action" onclick={() => void choosePreset('default')}>Reset all shortcuts</button>
  </div>
{/snippet}

{#snippet themeTools()}
  <div class="orden-setting setting">
    <span class="name">Themes</span>
    <button class="orden-chip" onclick={() => store.show()}>Browse</button>
  </div>
{/snippet}

<style>
  .sheet {
    display: grid;
    grid-template-columns: clamp(11rem, 26%, 16rem) minmax(0, 1fr);
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--page-ground, var(--surface));
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 0;
    padding: var(--space-5) var(--space-3);
    border-inline-end: 1px solid var(--line);
    background: var(--page-ground, var(--bg));
    overflow-y: auto;
  }
  nav > * {
    flex: none;
  }
  nav h1 {
    margin: 0 0 var(--space-4);
    padding: 0 var(--row-pad);
    font-family: var(--font-ui);
    font-size: calc(var(--text-base) * 1.2);
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--text-strong);
  }
  .search {
    flex: none;
    margin-bottom: var(--space-5);
  }
  .group,
  .rows {
    display: flex;
    flex-direction: column;
  }
  .sheet:not(.phone) .item {
    border-block: 1px solid transparent;
    background-clip: padding-box;
  }
  .group + .group {
    margin-top: var(--space-5);
  }
  .over {
    margin: 0 0 var(--space-1);
    padding: 0 var(--row-pad);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
    color: var(--muted);
  }
  .sheet:not(.phone) .item {
    gap: var(--space-3);
  }
  .item.is-on .glyph {
    color: var(--accent);
  }
  .setting .name .what,
  .setting .value {
    unicode-bidi: isolate;
  }
  .item .glyph {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .item .chevron {
    display: none;
  }
  .item .orden-row-label {
    white-space: normal;
  }
  .body {
    padding: var(--space-6) var(--space-7) var(--space-7);
    overflow-y: auto;
  }
  .pane {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    max-width: var(--screen-pair);
  }
  .pane h2 {
    margin: 0 0 var(--space-2);
    font-family: var(--font-ui);
    font-size: 1.15em;
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .pane h3 {
    margin: var(--space-3) 0 calc(-1 * var(--space-2));
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--muted-strong);
  }
  .pane h3:first-child,
  .pane .orden-pane-head + h3 {
    margin-top: 0;
  }
  .part {
    display: contents;
  }
  .sheet:not(.phone) .pane {
    gap: var(--space-3);
  }
  .sheet:not(.phone) .pane h2 {
    margin: 0 0 var(--space-3);
    font-size: calc(var(--text-base) * 1.75);
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .sheet:not(.phone) .pane :global(h3) {
    margin: var(--space-5) 0 0;
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .sheet:not(.phone) .pane :global(.orden-pane-head + h3),
  .sheet:not(.phone) .pane :global(h3:first-child) {
    margin-top: 0;
  }
  .sheet:not(.phone) .pane :global(.card) {
    padding: 0 var(--space-5);
    border: 1px solid var(--card-edge);
    border-radius: var(--radius-lg);
    background: var(--page-ground, var(--bg));
    overflow: clip;
  }
  .sheet:not(.phone) .pane :global(.card:empty) {
    display: none;
  }
  .sheet:not(.phone) .pane :global(.card :is(.orden-setting, .orden-action)) {
    --row-reach: 0px;
    width: calc(100% + 2 * var(--space-5));
    min-height: var(--setting-height);
    margin-inline: calc(-1 * var(--space-5));
    padding: var(--space-2) var(--space-5);
    border-radius: 0;
    position: relative;
  }
  .sheet:not(.phone) .pane :global(.card :is(.orden-setting, .orden-action):focus-visible) {
    outline-offset: -2px;
    border-radius: 0;
  }
  .sheet:not(.phone) .pane :global(.card .orden-setting.landed) {
    border-radius: 0;
    box-shadow: none;
  }
  .sheet:not(.phone) .pane :global(.card .orden-action) {
    font-size: var(--text-row);
  }
  .sheet:not(.phone) .pane :global(.card .orden-action:not(.is-danger)) {
    color: var(--text-strong);
  }
  .sheet:not(.phone)
    .pane
    :global(.card :is(.orden-setting, .orden-action) + :is(.orden-setting, .orden-action)::before) {
    content: '';
    position: absolute;
    top: 0;
    inset-inline: 0;
    height: 1px;
    background: var(--line);
  }
  .sheet:not(.phone) .pane :global(.card .orden-setting > .name) {
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .sheet:not(.phone) .pane :global(.card .orden-setting > .name small) {
    font-weight: 400;
  }
  .sheet:not(.phone) .setting .value.said {
    font-family: var(--font-ui);
  }
  .sheet:not(.phone) .card > .stack {
    padding-block: var(--space-4);
  }
  .sheet:not(.phone) .hint.caption {
    margin-top: calc(-1 * var(--space-1));
    padding-inline: var(--space-1);
  }
  .ring {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--icon-md);
    height: var(--icon-md);
    border: 1.5px solid var(--line-strong);
    border-radius: 50%;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out);
  }
  .on > .ring,
  .on > .said > .ring {
    border-color: var(--accent);
    background: var(--accent);
  }
  .on > .ring::after,
  .on > .said > .ring::after {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-ink);
  }
  @media (forced-colors: active) {
    .on > .ring,
    .on > .said > .ring {
      border-width: 5px;
      border-color: Highlight;
    }
  }
  .choices,
  .looks {
    flex: 1 0 100%;
    margin: 0;
  }
  .choices {
    display: flex;
    flex-direction: column;
  }
  .choices button,
  .looks button {
    padding: 0;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .choices button {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: calc(var(--row-height) + var(--space-1));
  }
  .choices .said {
    display: flex;
    flex-direction: column;
  }
  .choices .said small {
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .looks {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 10rem));
    gap: var(--space-4);
    padding-block: var(--space-2) var(--space-1);
  }
  .looks button {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .looks .said {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .looks .on .said {
    color: var(--text-strong);
  }
  .view {
    display: flex;
    aspect-ratio: 16 / 10;
    border-radius: var(--radius-md);
    box-shadow: 0 0 0 1px var(--line-strong);
    overflow: hidden;
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  .on .view {
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 4px var(--accent);
  }
  .half {
    flex: 1;
    display: flex;
    background: var(--surface);
  }
  .half i {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2);
  }
  .half .side {
    width: 34%;
    border-inline-end: 1px solid var(--line);
    background: var(--bg);
  }
  .half .page {
    flex: 1;
    padding: var(--space-3) var(--space-2);
  }
  .half b {
    height: 3px;
    border-radius: 2px;
    background: var(--line-strong);
  }
  .half .side b:first-child {
    background: var(--accent);
  }
  .half .page b:first-child {
    width: 55%;
    height: 4px;
    background: var(--muted-strong);
  }
  .half .page b:last-child {
    width: 70%;
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
  }
  .setting .glyph {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    font-size: var(--icon-md);
    color: var(--muted);
    stroke: currentColor;
    stroke-width: 1.6;
  }
  .setting .name {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .setting .name .what {
    display: block;
  }
  .setting .name small {
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .setting .orden-segmented {
    flex: none;
    min-width: min(var(--setting-value), 100%);
  }
  .setting .value {
    flex: none;
    width: 4.5rem;
    text-align: end;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .setting .value.said {
    flex: none;
    width: auto;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--muted-strong);
    unicode-bidi: isolate;
    user-select: text;
    -webkit-user-select: text;
  }
  .setting .chevron {
    flex: none;
    width: 14px;
    height: 14px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  @media (hover: hover) {
    button.setting:hover,
    .setting.pressable:hover {
      color: var(--text-strong);
    }
  }
  button.setting:focus-visible,
  .setting .value.said:focus-visible {
    outline-offset: 2px;
    border-radius: var(--radius-sm);
  }
  .body :global(.orden-setting.landed) {
    border-radius: var(--radius-row);
    background: var(--accent-soft);
    box-shadow: 0 0 0 var(--space-2) var(--accent-soft);
  }
  .setting.shortcut {
    gap: var(--space-2);
  }
  .shortcut-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .shortcut-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .pane .shortcut-group h3 {
    position: sticky;
    top: 0;
    z-index: var(--z-raised);
    margin: 0;
    padding-block: var(--space-1);
    background: var(--surface);
  }
  .key {
    flex: none;
    min-width: 7rem;
    padding: 5px 9px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--muted-strong);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    letter-spacing: 0.02em;
    text-align: center;
    cursor: default;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    button.key:hover {
      border-color: var(--line-strong);
      color: var(--text-strong);
    }
  }
  button.key:focus-visible {
    outline-offset: 2px;
  }
  .key.listening {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }
  .key.none {
    color: var(--muted);
  }
  .key.held {
    background: none;
    color: var(--muted);
  }
  .revert:disabled {
    visibility: hidden;
  }
  .clash {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: 10px 0;
    font-size: var(--text-sm);
    color: var(--muted-strong);
    line-height: 1.5;
  }
  .clash span {
    flex: 1;
    min-width: 12rem;
  }
  .conflicts .key {
    align-self: center;
    order: -1;
    min-width: 8rem;
    padding-inline-start: 0;
    text-align: start;
  }
  .conflicts .setting.shortcut {
    gap: var(--space-3);
  }
  .conflicts .name .link {
    padding: 0;
    margin-inline-start: var(--space-2);
    border: none;
    background: none;
    font: inherit;
    font-size: var(--text-xs);
    color: var(--accent);
    cursor: default;
  }
  .conflicts .orden-segmented {
    flex: none;
  }
  .setting .name small.reach {
    overflow-wrap: anywhere;
  }
  .setting .name small.reach .link {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: var(--accent);
    cursor: default;
  }
  .setting .name small.caution {
    color: var(--muted-strong);
  }
  .setting .name small.warn {
    color: var(--danger);
  }
  .slider {
    width: 11rem;
  }
  .lead {
    margin: 0;
    font-size: var(--text-base);
    color: var(--text-strong);
    font-weight: var(--weight-row);
  }
  .note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--muted-strong);
    line-height: 1.6;
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--muted);
    line-height: 1.5;
  }
  .hint.caption {
    margin-top: calc(-1 * var(--space-2));
  }
  .hint.caption .link {
    padding-block: 0;
    padding-inline-start: 0;
    border: none;
    background: none;
    font-family: var(--font-ui);
    font-size: inherit;
    line-height: inherit;
    color: var(--accent);
    text-align: start;
    cursor: default;
    transition: color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .hint.caption .link:hover {
      color: var(--accent-hover);
    }
  }
  .hint.bad {
    color: var(--danger);
  }
  .orden-button {
    align-self: flex-start;
  }
  .pictures {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .picture {
    position: relative;
    display: flex;
  }
  .thumb {
    position: relative;
    flex: none;
    width: 64px;
    aspect-ratio: 16 / 10;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--surface-2) center / cover no-repeat;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 12%, transparent);
    cursor: default;
    touch-action: none;
    transition:
      translate var(--dur-fast) var(--ease-out),
      scale var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .current .thumb {
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 4px var(--accent);
  }
  .thumb.field {
    background-image: var(--wallpaper-field);
  }
  .focus {
    position: absolute;
    width: 8px;
    height: 8px;
    margin: -4px 0 0 -4px;
    border-radius: 50%;
    box-shadow:
      0 0 0 1.5px #fff,
      0 0 0 2.5px rgb(0 0 0 / 0.35);
    pointer-events: none;
  }
  .drop {
    position: absolute;
    top: -8px;
    inset-inline-end: -8px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--surface-3);
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .picture:hover .drop,
  .drop:focus-visible {
    opacity: 1;
  }
  @media (hover: none) {
    .drop {
      opacity: 1;
    }
  }
  @media (hover: hover) {
    .thumb:hover {
      translate: 0 -1px;
    }
  }
  .thumb:active {
    translate: 0 0;
    scale: 0.97;
  }
  .sheet.phone {
    --row-reach: 0px;
    display: flex;
    flex-direction: column;
    background: var(--page-ground, var(--bg));
  }
  .sheet.phone > nav,
  .sheet.phone > .body {
    flex: 1;
    min-height: 0;
  }
  .sheet.phone .bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    height: var(--touch-row);
    padding: 0 6px;
    border-bottom: 1px solid var(--line);
    background: var(--bg);
  }
  .sheet.phone .bar h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--touch-text);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sheet.phone nav {
    gap: 0;
    padding: var(--space-3) var(--space-4) calc(var(--space-5) + var(--touch-bottom));
    border-inline-end: none;
    background: none;
  }
  .sheet.phone .search {
    margin-bottom: var(--space-4);
    background: var(--surface);
  }
  .sheet.phone .over {
    margin: 0 0 var(--space-2);
    padding: 0 var(--touch-pad);
    font-size: 13px;
  }
  .sheet.phone .rows {
    gap: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    overflow: clip;
  }
  .sheet.phone .group + .group {
    margin-top: var(--space-5);
  }
  .sheet.phone .item.is-on .glyph {
    color: var(--accent);
  }
  .sheet.phone .item {
    position: relative;
    border-radius: 0;
    color: var(--text);
  }
  .sheet.phone .item + .item::before {
    content: '';
    position: absolute;
    top: 0;
    inset-inline: 0;
    height: 1px;
    background: var(--line);
  }
  .sheet.phone .item .glyph {
    width: var(--touch-icon);
    height: var(--touch-icon);
    color: var(--accent);
    stroke-width: 1.2;
  }
  .sheet.phone .item .chevron {
    display: block;
    flex: none;
    width: var(--touch-mark);
    height: var(--touch-mark);
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .sheet.phone .body {
    padding: var(--space-3) var(--space-4) calc(var(--space-6) + var(--touch-bottom));
  }
  .sheet.phone .pane {
    gap: var(--space-4);
  }
  .sheet.phone .pane :global(h3) {
    margin: var(--space-3) 0 calc(-1 * var(--space-2)) 14px;
    font-size: 13px;
    color: var(--muted);
  }
  .sheet.phone .pane .shortcut-group h3 {
    margin: 0;
    padding-inline-start: 14px;
    background: var(--bg);
  }
  .sheet.phone .pane :global(.card) {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    overflow: clip;
  }
  .sheet.phone .card > .stack {
    padding: var(--touch-pad);
  }
  .sheet.phone :global(.orden-setting) {
    position: relative;
    gap: var(--touch-gap);
    min-height: var(--touch-row);
    padding: var(--space-2) var(--touch-pad);
    font-size: var(--touch-text);
  }
  .sheet.phone :global(.orden-setting > .name > small) {
    font-size: var(--text-base);
  }
  .sheet.phone .choices {
    margin-top: calc(-1 * var(--space-1));
  }
  .sheet.phone .choices button {
    min-height: calc(var(--touch-target) - var(--space-1));
  }
  .sheet.phone .looks {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-3);
  }
  .sheet.phone .looks .said {
    font-size: var(--text-base);
  }
  .sheet.phone :global(.orden-setting + .orden-setting::before),
  .sheet.phone :global(.orden-setting + .orden-action::before),
  .sheet.phone :global(.orden-action + .setting::before),
  .sheet.phone :global(.orden-action + .orden-action::before) {
    content: '';
    position: absolute;
    top: 0;
    inset-inline: 0;
    height: 1px;
    background: var(--line);
  }
  .sheet.phone :global(button.orden-setting:active) {
    background: var(--surface-2);
  }
  .sheet.phone :global(button.orden-setting:focus-visible) {
    border-radius: 0;
  }
  .sheet.phone .setting.sliding {
    flex-wrap: wrap;
    padding-bottom: 6px;
  }
  .sheet.phone .setting .value {
    width: auto;
    font-size: var(--text-base);
  }
  .sheet.phone .slider {
    order: 3;
    width: 100%;
  }
  .sheet.phone :global(:is(.orden-action, button.orden-setting, .orden-setting.pressable)) {
    border-radius: 0;
  }
  .sheet.phone :global(.orden-action) {
    position: relative;
    padding: var(--space-2) var(--touch-pad);
    color: var(--accent);
  }
  .sheet.phone :global(.orden-action.is-danger) {
    color: var(--danger);
  }
  .sheet.phone :global(.orden-action:active:not(:disabled)) {
    background: var(--surface-press);
  }
  .sheet.phone .key {
    min-width: 5.5rem;
    min-height: var(--touch-target);
    padding: 7px 10px;
    font-size: var(--text-sm);
  }
  .sheet.phone .setting .mark {
    width: 34px;
    height: 34px;
    font-size: var(--text-base);
  }
  .sheet.phone .clash {
    padding: 10px var(--touch-pad);
  }
  .sheet.phone .hint,
  .sheet.phone .note {
    font-size: var(--text-base);
  }
  .sheet.phone .hint.caption {
    margin: calc(-1 * var(--space-2)) var(--touch-pad) 0;
  }
  .sheet.phone .lead {
    font-size: var(--touch-text);
  }
  .sheet.phone .orden-button {
    align-self: stretch;
  }
</style>
