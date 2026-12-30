<script lang="ts">
  import { arrive } from '../../ui-kit/src/api'
  import { AddSetting, Setting, Sheet, Switch } from '../../ui-controls/src/api'
  import McpImport from './McpImport.svelte'
  import { type Found, scanMcp, said, type ServerView, stateWords } from './mcp'
  import ServerDetail from './ServerDetail.svelte'
  import ServerForm from './ServerForm.svelte'
  import SignIn from './SignIn.svelte'
  import { mcp } from './servers.svelte'

  const { ondetail }: { ondetail?: (open: boolean) => void } = $props()
  type Page = { at: 'list' } | { at: 'server'; id: string } | { at: 'form'; id: string | null }
  let page = $state<Page>({ at: 'list' })
  const view = $derived(page.at === 'list' || page.id === null ? null : mcp.byId(page.id))
  const back = () => (page = page.at === 'form' && page.id !== null ? { at: 'server', id: page.id } : { at: 'list' })
  $effect(() => mcp.open())
  $effect(() => {
    ondetail?.(page.at !== 'list')
  })
  $effect(() => {
    if (page.at === 'server' && !view && mcp.read) page = { at: 'list' }
  })
  let importing = $state(false)
  let found = $state.raw<Found[] | null>(null)
  let scanProblem = $state('')
  async function scan() {
    importing = true
    found = null
    scanProblem = ''
    try {
      found = await scanMcp()
    } catch (error) {
      scanProblem = said(error)
      found = []
    }
  }
</script>

<div class="mcp">
  {#key page.at === 'list' ? 'list' : `${page.at}:${page.id}`}
    <div class="page" in:arrive>
      {#if page.at === 'form'}
        <ServerForm {view} onback={back} onsaved={(made: ServerView) => (page = { at: 'server', id: made.id })} />
      {:else if page.at === 'server' && view}
        <ServerDetail {view} onback={back} onedit={() => (page = { at: 'form', id: view.id })} />
      {:else}
        <div class="orden-box">
          {#each mcp.list as one (one.id)}
            <Setting
              label={one.name}
              note={stateWords(one)}
              role="button"
              tabindex={0}
              aria-label={one.name}
              onpress={() => (page = { at: 'server', id: one.id })}
              onkeydown={(event: KeyboardEvent) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                page = { at: 'server', id: one.id }
              }}
            >
              <SignIn view={one} />
              <Switch on={one.on} label={`Use ${one.name}`} onchange={(on: boolean) => void mcp.switch(one.id, on)} />
            </Setting>
          {/each}
          <AddSetting label="Add server" onadd={() => (page = { at: 'form', id: null })} />
          <AddSetting
            label="Import from other apps"
            drawn="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10"
            onadd={() => void scan()}
          />
        </div>
      {/if}
      {#if mcp.problem}
        <p class="hint bad">{mcp.problem}</p>
      {/if}
    </div>
  {/key}
</div>

<Sheet source="app" open={importing} title="Import from other apps" onclose={() => (importing = false)}>
  {#if found === null}
    <p class="hint">Looking at other apps</p>
  {:else if found.length}
    <McpImport
      {found}
      onimported={() => {
        importing = false
        void mcp.load()
      }}
    />
  {:else}
    <p class="hint" class:bad={!!scanProblem}>{scanProblem || 'No new servers in other apps.'}</p>
  {/if}
</Sheet>

<style>
  .mcp,
  .page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
  }
  .mcp :global(.bad) {
    color: var(--danger-word);
  }
</style>
