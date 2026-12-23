<script lang="ts">
  import { message } from '../../ui-kit/src/api'
  import { bringing } from './bring'
  import { BROWSERS } from './catalog'
  import Logo from './Logo.svelte'
  import { LogoTile } from '../../sign-in/src/api'
  import Screen from './Screen.svelte'
  import { setup } from './setup-state.svelte'

  const browser = $derived(BROWSERS.find((one) => one.id === setup.answers.browser) ?? null)
  let stage = $state<'asking' | 'importing' | 'done'>('asking')
  const BROUGHT = ['Bookmarks', 'Open tabs', 'History']
  async function bring() {
    const importer = browser?.importer
    if (!importer || stage !== 'asking') return
    stage = 'importing'
    try {
      for (const trouble of await bringing().browser(importer)) setup.tell(trouble)
      stage = 'done'
      setTimeout(() => setup.next('import'), 700)
    } catch (error) {
      setup.tell(message(error, `${browser.name} could not be imported.`))
      stage = 'asking'
    }
  }
</script>

{#snippet head()}
  <div class="flow rise" class:importing={stage === 'importing'} class:done={stage === 'done'}>
    <span class="end">
      {#if browser}<Logo name={browser.name} icon={browser.icon} colour={browser.colour} />{/if}
    </span>
    <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <LogoTile size={76} />
  </div>
{/snippet}

<Screen
  title="Import from {browser?.name ?? ''}"
  {head}
  primary={{
    label: stage === 'done' ? 'Imported' : stage === 'importing' ? 'Importing' : 'Import',
    busy: stage === 'importing',
    disabled: stage === 'done',
    onclick: () => void bring(),
  }}
  quiet={{ label: 'Not now', disabled: stage !== 'asking', onclick: () => setup.next('import') }}
>
  <ul class="o-list rise">
    {#each BROUGHT as one (one)}
      <li class="o-row">{one}</li>
    {/each}
  </ul>
  {#if stage !== 'asking'}
    <div class="bar" aria-hidden="true"><i class:full={stage === 'done'}></i></div>
  {/if}
</Screen>

<style>
  .flow {
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .end {
    width: 76px;
    height: 76px;
    border-radius: 20px;
    display: grid;
    place-items: center;
    background: var(--card);
    box-shadow:
      var(--shadow-sm),
      0 8px 24px rgb(16 24 40 / 0.08);
  }
  .dots {
    display: flex;
    gap: 6px;
  }
  .dots i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--line-strong);
  }
  .importing .dots i {
    animation: travel 1s ease-in-out infinite;
  }
  .importing .dots i:nth-child(2) {
    animation-delay: 0.15s;
  }
  .importing .dots i:nth-child(3) {
    animation-delay: 0.3s;
  }
  .done .dots i {
    background: var(--success);
  }
  @keyframes travel {
    50% {
      background: var(--accent);
      transform: scale(1.4);
    }
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .bar {
    width: min(320px, 100%);
    height: 6px;
    border-radius: 999px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    width: 60%;
    background: var(--accent);
    border-radius: inherit;
    transition: width 0.6s var(--ease-out);
  }
  .bar i.full {
    width: 100%;
  }
  @media (prefers-reduced-motion: reduce) {
    .importing .dots i {
      animation: none;
    }
  }
</style>
