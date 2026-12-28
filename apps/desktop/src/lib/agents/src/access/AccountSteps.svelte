<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { MCP_URL, connectors } from '../../../accounts/src/api'
  import { Copyable, CopyButton, Fold, Outward, Switch } from '../../../ui-controls/src/api'
  import { openExternal, dur, fly, slide } from '../../../platform/src/api'
  import type { AccountChoice } from './choices'

  const { client }: { client: AccountChoice } = $props()
  const CLAUDE_CONNECTORS = 'https://claude.ai/settings/connectors'
  const CHATGPT_PLUGINS = 'https://chatgpt.com/plugins'
  const CLAUDE_CODE = `claude mcp add --transport http orden ${MCP_URL}`
  let unfolded = $state<AccountChoice | null>(null)
  const open = $derived(unfolded === client)
  const fold = () => (unfolded = open ? null : client)
  const config = (token?: string | null) =>
    JSON.stringify(
      {
        mcpServers: {
          orden: {
            url: MCP_URL,
            ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
          },
        },
      },
      null,
      2,
    )
</script>

{#key client}
  <div class="steps-wrap" in:fly={{ y: 6, duration: dur(180), easing: cubicOut }}>
    {#if client === 'claude'}
      <ol class="steps orden-plain-list">
        <li>
          <p>In Claude, open Settings → Connectors and click Add custom connector.</p>
          <button class="link" onclick={() => void openExternal(CLAUDE_CONNECTORS)}
            >Open Claude’s connectors<Outward /></button
          >
        </li>
        <li>
          <p>Fill in the two fields and click Add.</p>
          <Copyable label="Name" value="Orden" />
          <Copyable label="URL" value={MCP_URL} />
        </li>
        <li>
          <p>Click Connect and sign in with your Orden email.</p>
        </li>
      </ol>

      <Fold label="Using Claude Code instead?" {open} onpress={fold}>
        <Copyable label="Command" value={CLAUDE_CODE} />
        <p class="hint">Run it in a terminal, then type /mcp in Claude Code to sign in.</p>
      </Fold>
    {:else if client === 'chatgpt'}
      <ol class="steps orden-plain-list">
        <li>
          <p>In ChatGPT, open Settings → Plugins and click the plus button.</p>
          <button class="link" onclick={() => void openExternal(CHATGPT_PLUGINS)}> Open ChatGPT’s plugins </button>
          <p class="hint">
            No Plugins section or no plus button? Turn on Developer mode first, under Settings → Security and login.
          </p>
        </li>
        <li>
          <p>Fill in the form and click Create.</p>
          <Copyable label="Name" value="Orden" />
          <Copyable label="Server URL" value={MCP_URL} />
          <Copyable label="Authentication" value="OAuth" plain />
          <p class="hint">
            Leave the advanced OAuth settings as they are and tick “I understand and want to continue”.
          </p>
        </li>
        <li>
          <p>Sign in with your Orden email when ChatGPT asks.</p>
          <p class="hint">To use it in a chat, type @ and pick Orden.</p>
        </li>
      </ol>
    {:else}
      <p class="note">
        Any MCP client that speaks Streamable HTTP with OAuth. Give it the URL: it registers itself and opens Orden’s
        sign-in page.
      </p>
      <Copyable label="Server URL" value={MCP_URL} />

      <Fold label="Show config" {open} onpress={fold}>
        <p class="hint">For a client that takes a JSON block instead of a URL.</p>
        <pre>{config()}</pre>
        <CopyButton copy={config()} look="chip" alone />

        <p class="hint">A client that cannot sign in can be given a token instead. It is shown only once.</p>
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="switch" onclick={() => connectors.setReadOnly(!connectors.readOnly)}>
          <span class="name">Let it write to my notes, not only read them</span>
          <Switch
            on={!connectors.readOnly}
            label="Let it write to my notes, not only read them"
            onchange={(on: boolean) => connectors.setReadOnly(!on)}
          />
        </div>

        {#if connectors.freshToken}
          <div class="fresh" transition:slide={{ duration: dur(200), easing: cubicOut }}>
            <pre>{config(connectors.freshToken)}</pre>
            <CopyButton copy={config(connectors.freshToken)} look="chip" alone />
          </div>
        {:else}
          <button class="orden-button" disabled={connectors.busy} onclick={() => connectors.createToken()}>
            {connectors.token?.exists ? 'Replace the token' : 'Create a token'}
          </button>
        {/if}
        {#if connectors.error}
          <p class="hint bad">{connectors.error}</p>
        {/if}
      </Fold>
    {/if}
  </div>
{/key}

<style>
  .note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--muted-strong);
    line-height: 1.6;
  }
  .switch .name {
    flex: 1;
    min-width: 0;
  }
  .steps-wrap {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .steps {
    counter-reset: step;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .steps li {
    position: relative;
    padding-inline-start: 34px;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    counter-increment: step;
  }
  .steps li::before {
    content: counter(step);
    position: absolute;
    inset-inline-start: 0;
    top: 0;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--accent-soft);
    color: var(--accent);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: 22px;
    text-align: center;
  }
  .steps li > p:first-child {
    margin: 0;
    min-height: 22px;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text);
    line-height: 22px;
  }
  .link {
    display: block;
    align-self: flex-start;
    padding-block: 0;
    padding-inline-start: 0;
    border: none;
    background: none;
    color: var(--accent);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: start;
    cursor: default;
    transition: color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .link:hover {
      color: var(--accent-hover);
    }
  }
  .link:focus-visible {
    outline-offset: 2px;
    border-radius: var(--radius-sm);
  }
  .fresh {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .orden-button {
    align-self: flex-start;
  }
  .switch {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: 38px;
    margin: 0;
    padding: 0;
    border: none;
    background: none;
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: start;
    cursor: default;
  }
</style>
