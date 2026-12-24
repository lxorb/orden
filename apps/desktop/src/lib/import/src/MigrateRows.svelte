<script lang="ts">
  import { untrack } from 'svelte'
  import FolderOpen from 'lucide/dist/esm/icons/folder-open.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import { Icon } from '../../glyphs/src/api'
  import { brandIcon, type IconNode, readIcon } from '../../ui-kit/src/api'
  import { BROWSER_LOGOS, ZEN_LOGO } from './browsers'
  import { migrating } from './migrating.svelte'
  import { takingOver } from './taking-over.svelte'
  import { isDesktop, isMobile } from '../../platform/src/api'

  const folders = !isMobile
  $effect(() => untrack(() => void migrating.findBrowsers()))
</script>

{#if migrating.vaults}
  {#each migrating.vaults as vault (vault.path)}
    {@render source('obsidian', FolderOpen, vault.name, () => void migrating.vault(vault), vault.path)}
  {/each}

  <div class="orden-setting">
    {@render mark(null, FolderOpen)}
    <span class="name">Import a folder</span>
    <span class="pair orden-acts">
      {@render press('Back', () => migrating.back())}
      {@render press('Import', () => void migrating.folder())}
    </span>
  </div>
{:else if migrating.profiles}
  {#each migrating.profiles as profile (profile.path)}
    {@render source(ZEN_LOGO, Globe, profile.name, () => void migrating.zenProfile(profile), profile.path)}
  {/each}
  {@render back()}
{:else if migrating.browserProfiles}
  {#each migrating.browserProfiles as profile (profile.path)}
    {@render source(
      BROWSER_LOGOS[profile.browser],
      Globe,
      profile.name,
      () => void migrating.browserProfile(profile),
      profile.path,
    )}
  {/each}
  {@render back()}
{:else}
  {#if takingOver.offered}
    <div class="orden-setting">
      {@render mark(null, Globe)}
      <span class="name">Notes from the old address</span>
      {#if takingOver.state === 'nothing'}
        <span class="value">Nothing there</span>
      {:else}
        {@render press('Import', () => takingOver.bring(), takingOver.state === 'asking')}
      {/if}
    </div>
  {/if}

  {#if folders}
    {@render source('obsidian', FolderOpen, 'Obsidian', () => void migrating.obsidian())}
  {/if}
  {@render source('notion', FolderOpen, 'Notion', () => void migrating.files())}
  {#if isDesktop}
    {@render source(ZEN_LOGO, Globe, 'Zen', () => void migrating.zen())}
  {/if}
  {#each migrating.browsers as found (found.browser)}
    {@render source(BROWSER_LOGOS[found.browser], Globe, found.name, () => void migrating.browser(found))}
  {/each}

  <div class="orden-setting">
    {@render mark(null, FolderOpen)}
    <span class="name">Another app</span>
    <span class="pair orden-acts">
      {@render press('Import', () => void migrating.files())}
      {#if folders}
        {@render press('Import a folder', () => void migrating.folder())}
      {/if}
    </span>
  </div>
{/if}

{#snippet mark(slug: string | null, fallback: IconNode)}
  <span class="orden-setting-mark" aria-hidden="true"
    ><Icon icon={slug === null ? null : readIcon(brandIcon(slug))} {fallback} /></span
  >
{/snippet}

{#snippet press(label: string, act: () => void, asking = false)}
  <button
    class="orden-chip"
    type="button"
    disabled={asking || migrating.working}
    aria-busy={asking || migrating.working}
    onclick={act}
  >
    {label}
  </button>
{/snippet}

{#snippet source(slug: string | null, fallback: IconNode, name: string, act: () => void, path?: string)}
  <div class="orden-setting">
    {@render mark(slug, fallback)}
    <span class="name" title={path}>{name}</span>
    {@render press('Import', act)}
  </div>
{/snippet}

{#snippet back()}
  <div class="orden-setting">
    <span class="name"></span>
    {@render press('Back', () => migrating.back())}
  </div>
{/snippet}

<style>
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-row);
    font-weight: var(--weight-row);
    color: var(--text);
  }
  :global([data-touch]) .name {
    font-size: var(--touch-text);
  }
  .value {
    flex: none;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .pair {
    flex-wrap: wrap;
  }
</style>
