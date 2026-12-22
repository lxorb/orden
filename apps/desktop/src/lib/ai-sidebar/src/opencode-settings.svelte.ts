import type { OpenCodeGroup, SettingField, SettingOption } from '@orden/contracts'
import { modes, type OpenCodeConfig } from '../../modes/src/api'
import {
  type Agent,
  type AuthMethod,
  configSchema,
  engine,
  keeping,
  keepsOf,
  opencode,
  openCodeStatus,
  policySource,
  type Providers,
  reconfigureOpenCode,
  startOpenCode,
} from '../../opencode-client/src/api'
import { unawaited } from '@orden/contracts'
import { invoke, openExternal } from '../../platform/src/api'
import { prompt } from '../../ui-kit/src/api'

type Schema = Record<string, unknown>
const HIDDEN = new Set([
  '$schema',
  'agent',
  'autoshare',
  'autoupdate',
  'command',
  'default_agent',
  'disabled_providers',
  'enabled_providers',
  'enterprise',
  'layout',
  'mcp',
  'mode',
  'model',
  'permission',
  'plugin',
  'provider',
  'reference',
  'references',
  'server',
  'share',
  'shell',
  'small_model',
  'tools',
])
interface Known {
  group: OpenCodeGroup
  label: string
  hint?: string
  on?: boolean
  most?: number
}
const KNOWN: Record<string, Known> = {
  snapshot: {
    group: 'While it works',
    label: 'Snapshots',
    hint: 'OpenCode keeps a snapshot of the files before each change, so a change can be undone.',
    on: true,
  },
  formatter: {
    group: 'While it works',
    label: 'Formatters',
    hint: 'Runs the usual formatter on a file OpenCode wrote, such as Prettier or gofmt.',
  },
  lsp: {
    group: 'While it works',
    label: 'Language servers',
    hint: 'Lets OpenCode ask language servers about the code it reads and writes.',
  },
  subagent_depth: {
    group: 'While it works',
    label: 'Subagent depth',
    hint: 'How deep agents may hand work to further agents.',
    most: 5,
  },
  username: { group: 'While it works', label: 'Your name', hint: 'The name OpenCode uses for you.' },
  'compaction.auto': {
    group: 'Long chats',
    label: 'Compact automatically',
    hint: 'Summarises the start of a chat when it nears the model’s limit.',
    on: true,
  },
  'compaction.prune': {
    group: 'Long chats',
    label: 'Prune old tool output',
    hint: 'Drops the output of old tool calls first.',
    on: true,
  },
  'tool_output.max_lines': {
    group: 'Long chats',
    label: 'Tool output, lines',
    hint: 'The most lines of one tool’s output OpenCode keeps.',
  },
  'tool_output.max_bytes': {
    group: 'Long chats',
    label: 'Tool output, bytes',
    hint: 'The most bytes of one tool’s output OpenCode keeps.',
  },
  logLevel: { group: 'More', label: 'Log level', hint: 'How much OpenCode writes to its log.' },
}
const PROVIDERS = [
  { id: 'anthropic', label: 'Anthropic', hint: 'Claude models with an Anthropic account.' },
  { id: 'openai', label: 'OpenAI', hint: 'GPT models, with a ChatGPT Plus or Pro account or an OpenAI account.' },
  { id: 'github-copilot', label: 'GitHub Copilot', hint: 'The models of a GitHub Copilot plan.' },
  { id: 'google', label: 'Google', hint: 'Gemini models with a Google account.' },
  { id: 'openrouter', label: 'OpenRouter', hint: 'Many providers’ models through one OpenRouter account.' },
] as const
const words = (key: string): string => {
  const said = key
    .split('.')
    .map((part) =>
      part
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase(),
    )
    .join(', ')
  return said.charAt(0).toUpperCase() + said.slice(1)
}
function saidOf(error: unknown): string {
  if (error instanceof Error) return error.message
  const detail = typeof error === 'object' && error !== null ? (error as { detail?: unknown }).detail : null
  return typeof detail === 'string' ? detail : String(error)
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
class Settings {
  schema = $state.raw<Schema | null>(null)
  providers = $state.raw<Providers | null>(null)
  methods = $state.raw<Record<string, AuthMethod[]>>({})
  agents = $state.raw<Agent[]>([])
  keys = $state.raw<string[] | null>(null)
  waiting = $state<string | null>(null)
  wrong = $state<string | null>(null)
  private asked = false
  look(): void {
    if (!this.schema)
      void configSchema().then(
        (one) => (this.schema = one.default as Schema),
        () => undefined,
      )
    if (this.asked) return
    this.asked = true
    void this.lookKeys()
    void engine.look().catch(() => undefined)
    void this.listen()
  }
  async listen(): Promise<void> {
    if (!engine.usable) await engine.look().catch(() => undefined)
    if (!engine.usable) return
    try {
      if ((await openCodeStatus()).state === 'off') await startOpenCode(modes.opencode, 'approve')
      const [providers, methods, agents] = await Promise.all([
        opencode.providers(),
        opencode.authMethods(),
        opencode.agents(),
      ])
      this.providers = providers
      this.methods = methods
      this.agents = agents
    } catch (error) {
      this.wrong = saidOf(error)
    }
  }
  async lookKeys(): Promise<void> {
    this.keys = await invoke<string[]>('opencode_keys').catch(() => null)
  }
  private resolved(schema: unknown): Schema {
    if (!isObject(schema)) return {}
    const ref = schema.$ref
    if (typeof ref === 'string') return this.resolved(this.schema?.[ref.split('/').at(-1) ?? ''])
    return schema
  }
  value(path: string): unknown {
    let at: unknown = modes.opencode
    for (const part of path.split('.')) at = isObject(at) ? at[part] : undefined
    return at
  }
  text(path: string): string {
    const held = this.value(path)
    return typeof held === 'string' || typeof held === 'number' ? String(held) : ''
  }
  set(path: string, value: unknown): void {
    const next = structuredClone(modes.opencode) as Record<string, unknown>
    const parts = path.split('.')
    let at = next
    for (const part of parts.slice(0, -1)) {
      if (!isObject(at[part])) at[part] = {}
      at = at[part] as Record<string, unknown>
    }
    const last = parts.at(-1) ?? path
    if (value === undefined || value === '') Reflect.deleteProperty(at, last)
    else at[last] = value
    this.save(next)
  }
  private save(next: OpenCodeConfig): void {
    modes.set('opencode', next)
    void reconfigureOpenCode(modes.opencode).catch(() => undefined)
  }
  private field(path: string, schema: Schema): SettingField | null {
    const known = KNOWN[path]
    const common = {
      label: known?.label ?? words(path),
      ...(known?.hint ? { hint: known.hint } : {}),
      key: `opencode.${path}`,
      words: [path],
    }
    const choices = this.choicesOf(schema)
    if (schema.type === 'boolean')
      return {
        ...common,
        kind: 'switch',
        initial: known?.on ?? false,
        get: () => {
          const held = this.value(path)
          return typeof held === 'boolean' ? held : (known?.on ?? false)
        },
        set: (on) => this.set(path, on),
      }
    if (choices)
      return {
        ...common,
        kind: 'select',
        options: [{ value: '', label: 'OpenCode’s own' }, ...choices],
        get: () => this.text(path),
        set: (value) => this.set(path, value || undefined),
      }
    if (schema.type === 'integer' || schema.type === 'number') {
      if (known?.most)
        return {
          ...common,
          kind: 'slider',
          min: typeof schema.minimum === 'number' ? schema.minimum : 0,
          max: known.most,
          step: 1,
          get: () => Number(this.value(path) ?? 1),
          set: (value) => this.set(path, value),
        }
      return {
        ...common,
        kind: 'text',
        placeholder: 'OpenCode’s own',
        check: (value) => (value === '' || /^\d+$/.test(value) ? null : 'A whole number'),
        get: () => this.text(path),
        set: (value) => this.set(path, value === '' ? undefined : Number(value)),
      }
    }
    if (schema.type === 'string')
      return {
        ...common,
        kind: 'text',
        placeholder: 'Not set',
        get: () => this.text(path),
        set: (value) => this.set(path, value.trim() || undefined),
      }
    const either = Array.isArray(schema.anyOf) ? schema.anyOf.map((one) => this.resolved(one)) : []
    if (either.some((one) => one.type === 'boolean') && either.some((one) => one.type === 'object'))
      return {
        ...common,
        kind: 'switch',
        initial: false,
        get: () => {
          const held = this.value(path)
          return held === true || isObject(held)
        },
        set: (on) => this.set(path, on ? (isObject(this.value(path)) ? this.value(path) : true) : false),
      }
    return null
  }
  private choicesOf(schema: Schema): SettingOption[] | null {
    if (!Array.isArray(schema.enum) || schema.enum.some((one) => typeof one !== 'string')) return null
    return (schema.enum as string[]).map((one) => ({ value: one, label: words(one) }))
  }
  private drawn(): { group: OpenCodeGroup; field: SettingField }[] {
    const config = this.resolved(this.schema?.Config)
    const out: { group: OpenCodeGroup; field: SettingField }[] = []
    const properties = isObject(config.properties) ? config.properties : {}
    for (const [key, raw] of Object.entries(properties)) {
      if (HIDDEN.has(key)) continue
      const schema = this.resolved(raw)
      const nested = isObject(schema.properties) && schema.type === 'object' ? schema.properties : null
      const paths: [string, Schema][] = nested
        ? Object.entries(nested).map(([name, one]): [string, Schema] => [`${key}.${name}`, this.resolved(one)])
        : [[key, schema]]
      for (const [path, one] of paths) {
        const field = this.field(path, one)
        if (field) out.push({ group: KNOWN[path]?.group ?? 'More', field })
      }
    }
    return out
  }
  private engineFields(): SettingField[] {
    return [
      {
        kind: 'value',
        label: 'Version',
        hint: 'The OpenCode this Orden runs, kept in Orden’s own data folder.',
        get: () => engine.status?.version ?? '',
        does: 'Check again',
        press: () => void engine.look(),
      },
      {
        kind: 'switch',
        key: 'opencode.background',
        label: 'Download new versions in the background',
        hint: 'A newer OpenCode is downloaded and checked the next time AI is used; off, Orden asks first.',
        initial: true,
        get: () => engine.status?.background ?? true,
        set: (on) => void engine.setBackground(on),
      },
    ]
  }
  private providerFields(): SettingField[] {
    if (engine.status && !engine.usable)
      return [
        {
          kind: 'value',
          label: 'OpenCode is not downloaded yet',
          hint: 'Providers can be set up once OpenCode is on this computer.',
          get: () => (engine.going ? 'Downloading' : 'Download'),
          does: 'Download OpenCode',
          press: () => void engine.download().then(() => this.listen()),
        },
      ]
    const trouble: SettingField[] = this.wrong
      ? [
          {
            kind: 'value',
            label: 'OpenCode did not answer',
            hint: this.wrong,
            get: () => 'Try again',
            does: 'Try again',
            press: () => {
              this.wrong = null
              void this.listen()
            },
          },
        ]
      : []
    return [
      ...trouble,
      ...PROVIDERS.map((one): SettingField => ({
        kind: 'value',
        label: one.label,
        hint: one.hint,
        words: [one.id, 'sign in', 'provider', 'account'],
        get: () => {
          if (this.waiting === one.id) return 'Signing in'
          if (this.keys?.includes(one.id)) return 'API key'
          if (this.providers?.connected.includes(one.id)) return 'Signed in'
          return this.oauthOf(one.id) === null ? 'Add key' : 'Sign in'
        },
        does: 'Sign in or add a key',
        press: () => void this.chooseFor(one.id, one.label),
      })),
    ]
  }
  private oauthOf(provider: string): number | null {
    const at = (this.methods[provider] ?? []).findIndex((one) => one.type === 'oauth')
    return at === -1 ? null : at
  }
  async chooseFor(provider: string, label: string): Promise<void> {
    const method = this.oauthOf(provider)
    const oauth = method !== null
    const via = method === null ? label : (this.methods[provider]?.[method]?.label ?? label)
    const keyed = this.keys?.includes(provider) ?? false
    const options = [
      ...(oauth ? [{ id: 'oauth', label: `Sign in with ${via}`, primary: true }] : []),
      ...(this.keys === null ? [] : [{ id: 'key', label: keyed ? 'Change the API key' : 'Use an API key' }]),
      ...(keyed ? [{ id: 'remove', label: 'Remove the API key', danger: true }] : []),
    ]
    const chosen = options.length === 1 ? options[0]?.id : await prompt.choose({ title: label, options })
    if (chosen === 'oauth') await this.signIn(provider)
    else if (chosen === 'key') await this.keyFor(provider, label)
    else if (chosen === 'remove') await this.keyed(provider, null)
  }
  private async keyFor(provider: string, label: string): Promise<void> {
    const key = await prompt.ask({ title: `${label} API key`, placeholder: 'Paste the key', confirmLabel: 'Save' })
    if (key?.trim()) await this.keyed(provider, key.trim())
  }
  private async keyed(provider: string, key: string | null): Promise<void> {
    this.wrong = null
    try {
      if (key === null) await invoke('opencode_key_remove', { provider })
      else await invoke('opencode_key_set', { provider, key })
      await this.lookKeys()
      await reconfigureOpenCode(modes.opencode)
      this.providers = await opencode.providers()
    } catch (error) {
      this.wrong = saidOf(error)
    }
  }
  async signIn(provider: string): Promise<void> {
    const method = this.oauthOf(provider)
    if (method === null || this.waiting) return
    this.waiting = provider
    this.wrong = null
    try {
      const asked = await opencode.authorize(provider, method)
      unawaited(openExternal(asked.url))
      if (asked.method === 'code') {
        const code = await prompt.ask({ title: asked.instructions || 'Paste the code', confirmLabel: 'Sign in' })
        if (code) await opencode.authorized(provider, method, code.trim())
      } else {
        await opencode.authorized(provider, method)
      }
      this.providers = await opencode.providers()
    } catch (error) {
      this.wrong = saidOf(error)
    } finally {
      this.waiting = null
    }
  }
  private modelOptions(): SettingOption[] {
    const providers = this.providers
    if (!providers) return []
    const all = providers.all
      .filter((one) => providers.connected.includes(one.id))
      .flatMap((one) =>
        Object.values(one.models).map((model) => ({
          value: `${one.id}/${model.id}`,
          label: model.name,
          kept: keepsOf(one.id, model) !== null,
        })),
      )
    return [...all.filter((one) => !one.kept), ...(keeping.shown ? all.filter((one) => one.kept) : [])].map(
      ({ value, label }) => ({ value, label }),
    )
  }
  private chosen(key: string, options: SettingOption[]): SettingOption[] {
    const held = this.value(key)
    const own =
      typeof held === 'string' && !options.some((one) => one.value === held) ? [{ value: held, label: held }] : []
    return [{ value: '', label: 'OpenCode’s own' }, ...own, ...options]
  }
  private modelFields(): SettingField[] {
    const model = (key: string, label: string, hint: string): SettingField => ({
      kind: 'select',
      key: `opencode.${key}`,
      label,
      hint,
      open: true,
      options: this.chosen(key, this.modelOptions()),
      get: () => this.text(key),
      set: (value) => this.set(key, value || undefined),
    })
    const agents = this.agents
      .filter((one) => one.mode !== 'subagent' && !one.hidden)
      .map((one) => ({ value: one.name, label: words(one.name) }))
    return [
      model('model', 'Model', 'The model a new chat starts with; a chat can still pick another.'),
      model('small_model', 'Small model', 'For quick side jobs such as chat titles and summaries.'),
      {
        kind: 'select',
        key: 'opencode.default_agent',
        label: 'Agent',
        hint: 'The agent a new chat starts with.',
        open: true,
        options: this.chosen('default_agent', agents),
        get: () => this.text('default_agent'),
        set: (value) => this.set('default_agent', value || undefined),
      },
      {
        kind: 'switch',
        key: 'opencode.keeping',
        label: 'Models that may keep or train on your data',
        hint: `Shows the free models whose provider may keep what you send or use it for training, below the others in the model picker. Off, they are hidden. From ${policySource}.`,
        words: ['privacy', 'training', 'retention', 'free models'],
        initial: false,
        get: () => keeping.shown,
        set: (on) => keeping.show(on),
      },
    ]
  }
  fieldsIn(group: OpenCodeGroup): () => readonly SettingField[] {
    this.look()
    return () => {
      if (group === '') return this.engineFields()
      if (group === 'Providers') return this.providerFields()
      if (group === 'Models') return this.modelFields()
      return this.drawn()
        .filter((one) => one.group === group)
        .map((one) => one.field)
    }
  }
}
const settings = new Settings()
export const fieldsIn = (group: OpenCodeGroup) => settings.fieldsIn(group)
