<script lang="ts">
  import { portOf } from '@orden/contracts'
  import { localDate } from '../../../platform/src/api'
  import TriangleAlert from 'lucide/dist/esm/icons/triangle-alert.mjs'
  import { Cross, prompt } from '../../../ui-kit/src/api'
  import { DetailHead, Facts, Select, Setting, SwitchSetting } from '../../../ui-controls/src/api'
  import { workspace } from '../../../workspace/src/api'
  import type { Grant } from '../../../agent-protocol/src/api'
  import AgentLog from './AgentLog.svelte'
  import AgentMark from './AgentMark.svelte'
  import {
    LIMITS,
    LIMIT_NAMES,
    type Limit,
    reaches,
    sidebars,
    sitesOf,
    trifecta,
    withEverySpace,
    withLimit,
    withListed,
    withName,
    withoutAlways,
    withScope,
    withSite,
    withSpace,
  } from './grant'
  import type { AgentsPane } from './pane.svelte'
  import { registrable, typedSite } from './sites'
  import Words from './Words.svelte'
  import { CATEGORY_WORDS, groupsOn, LIMIT_WORDS, limitValue, RULE_WORDS, SCOPE_WORDS } from './words'

  const { pane, grant, onback }: { pane: AgentsPane; grant: Grant; onback: () => void } = $props()
  const change = (edit: (one: Grant) => Grant) => void pane.change(grant.id, edit)
  const spaceNames = $derived(workspace.spaces.map((one) => one.name))
  const listedSpaces = $derived(
    grant.spaces === 'all' ? spaceNames : [...spaceNames, ...grant.spaces.filter((one) => !spaceNames.includes(one))],
  )
  const sites = $derived(sitesOf(grant))
  let chatNames = $state.raw<Record<string, string>>({})
  $effect(() => {
    if (!sites.some((one) => one.site.startsWith('chat:'))) return
    const port = portOf('chats')
    if (!port.ok) return
    void port.value.list().then((list) => {
      chatNames = Object.fromEntries(list.map((one) => [`chat:${one.id}`, `#${one.name ?? one.id}`]))
    })
  })
  const ruleChoices = (['allow', 'deny', 'agent-store'] as const).map((value) => ({ value, label: RULE_WORDS[value] }))
  const siteTyped = async (typed: string) => typedSite(typed, await registrable())
  const programTyped = (typed: string) => Promise.resolve(typed.trim() || null)
  const listing = (list: 'scripts' | 'programs', on: boolean) => (word: string) => {
    change((one) => withListed(one, list, word, on))
  }
  async function remove() {
    const [from, { id }] = [pane, grant]
    const sure = await prompt.confirm('app', {
      title: `Remove ${grant.name}?`,
      detail: 'Its token stops working.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!sure) return
    onback()
    await from.change(id, () => null)
  }
  let moving = $state.raw<{ limit: Limit; value: number } | null>(null)
  const limitOf = (limit: Limit) => (moving?.limit === limit ? moving.value : grant.limits[limit])
  const fraction = (limit: Limit) =>
    ((limitOf(limit) - LIMITS[limit].min) / (LIMITS[limit].max - LIMITS[limit].min)) * 100
</script>

<DetailHead {onback}>
  <AgentMark name={grant.name} />
  <span class="called">
    <input
      class="title orden-title-field"
      value={grant.name}
      aria-label="Name"
      spellcheck="false"
      autocomplete="off"
      onchange={(event) => {
        const name = event.currentTarget.value
        if (!name.trim()) event.currentTarget.value = grant.name
        else change((one) => withName(one, name))
      }}
    />
    <small>
      <Facts
        parts={[
          grant.client !== grant.name && grant.client,
          `Added ${localDate(grant.created, { dateStyle: 'medium' })}`,
        ]}
      />
    </small>
  </span>
</DetailHead>

{#if trifecta(grant)}
  <p class="trifecta">
    <svg class="orden-stroked" viewBox="0 0 24 24" aria-hidden="true">
      {#each TriangleAlert as [tag, attrs], index (index)}
        <svelte:element this={tag} {...attrs} />
      {/each}
    </svg>
    It reads your notes and browses signed in as you, so a page could try to make it send them out.
  </p>
{/if}

<h3>Activity</h3>
<AgentLog {pane} {grant} />

{#if !sidebars(grant)}
  <p class="connected orden-quiet">
    It connects over MCP and manages its own permissions there: Orden asks it nothing. Your spaces, blocked sites and
    limits below still hold.
  </p>
{/if}

{#each sidebars(grant) ? groupsOn() : [] as group (group.name)}
  <h3>{group.name}</h3>
  <div class="orden-box">
    {#each group.scopes as scope (scope)}
      <SwitchSetting
        label={SCOPE_WORDS[scope]}
        hint={scope === 'terminal' && grant.scopes.includes(scope)
          ? 'A program on this list runs without asking, and can do anything that program can do.'
          : undefined}
        on={grant.scopes.includes(scope)}
        onchange={() => change((one) => withScope(one, scope, !one.scopes.includes(scope)))}
      />
    {/each}
    {#if group.scopes.includes('browser.script') && grant.scopes.includes('browser.script')}
      <Words
        words={grant.scripts}
        placeholder="Add a site"
        parse={siteTyped}
        onadd={listing('scripts', true)}
        onremove={listing('scripts', false)}
      />
    {/if}
    {#if group.scopes.includes('terminal') && grant.scopes.includes('terminal')}
      <Words
        words={grant.programs}
        placeholder="Add a program"
        parse={programTyped}
        onadd={listing('programs', true)}
        onremove={listing('programs', false)}
      />
    {/if}
  </div>
{/each}

<h3>Spaces</h3>
<div class="orden-box">
  <SwitchSetting
    label="Every space"
    on={grant.spaces === 'all'}
    onchange={() => change((one) => withEverySpace(one, one.spaces !== 'all', spaceNames))}
  />
  {#if grant.spaces !== 'all'}
    {#each listedSpaces as space (space)}
      <SwitchSetting
        label={space}
        on={reaches(grant, space)}
        onchange={() => change((one) => withSpace(one, space, !reaches(one, space)))}
      />
    {/each}
  {/if}
</div>

<h3>Sites</h3>
<div class="orden-box">
  {#each sites as { site, rule, always } (site)}
    <div class="orden-setting site">
      <span class="name">
        <span class="what" dir="auto">{chatNames[site] ?? site}</span>
        {#if always.length}
          <span class="always">
            {#each always as category (category)}
              <button
                class="orden-tag"
                title="Remove"
                onclick={() => {
                  change((one) => withoutAlways(one, site, category))
                }}
              >
                {CATEGORY_WORDS[category]}<Cross small />
              </button>
            {/each}
          </span>
        {/if}
      </span>
      {#if rule}
        <span class="orden-acts is-beside">
          <Select
            value={rule}
            options={ruleChoices}
            label={site}
            onchange={(value: string) => {
              const chosen = ruleChoices.find((one) => one.value === value)?.value
              if (chosen) change((one) => withSite(one, site, chosen))
            }}
          />
          <button
            class="orden-glyph is-danger"
            aria-label="Remove"
            title="Remove"
            onclick={() => {
              change((one) => withSite(one, site, null))
            }}
          >
            <Cross />
          </button>
        </span>
      {/if}
    </div>
  {/each}
  <Words
    placeholder="Add a site"
    parse={siteTyped}
    onadd={(site: string) => change((one) => withSite(one, site, one.sites[site] ?? 'deny'))}
  />
</div>

<h3>Limits</h3>
<div class="orden-box">
  {#each LIMIT_NAMES as limit (limit)}
    <Setting label={LIMIT_WORDS[limit]}>
      <span class="value">{limitValue(limit, limitOf(limit))}</span>
      <input
        class="slider orden-slider"
        type="range"
        min={LIMITS[limit].min}
        max={LIMITS[limit].max}
        step={LIMITS[limit].step}
        value={limitOf(limit)}
        aria-label={LIMIT_WORDS[limit]}
        style:--fill="{fraction(limit)}%"
        oninput={(event) => {
          moving = { limit, value: Number(event.currentTarget.value) }
        }}
        onchange={(event) => {
          const value = Number(event.currentTarget.value)
          moving = null
          change((one) => withLimit(one, limit, value))
        }}
      />
    </Setting>
  {/each}
</div>

<div class="orden-box">
  <button class="orden-action is-danger" onclick={() => void remove()}>Remove</button>
</div>

<style>
  .called {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .called small {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .title {
    margin-inline-start: calc(-1px - var(--space-2));
    font-size: var(--text-base);
  }
  .connected {
    font-family: var(--font-ui);
    line-height: 1.5;
  }
  .trifecta {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--callout-warning);
  }
  .trifecta svg {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    margin-block-start: 1px;
    stroke-width: 2;
  }
  .always {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-block-start: var(--space-half);
  }
  .value {
    flex: none;
    width: 3.5rem;
    text-align: end;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .slider {
    width: 11rem;
  }
  [dir='auto'] {
    text-align: -webkit-match-parent;
    text-align: match-parent;
  }
</style>
