import type { AgentAnswer } from '../../automation/src/api'
import { type Field, settingDeclarations, settingSchema } from '../../settings/src/api'
import { permitted, type Call, done, need, Refused } from '../../agent-verbs/src/api'

interface Setting {
  about: string
  read: () => unknown
  write: (value: unknown) => () => void
  choices?: readonly string[]
}
const SHORT = new Map([
  ['theme', 'appearance.style'],
  ['scheme', 'appearance.mode'],
  ['accent', 'appearance.accent'],
  ['spellcheck', 'spelling.check'],
  ['line_numbers', 'editor.codeLineNumbers'],
  ['close_brackets', 'editor.closeBrackets'],
  ['vim', 'shortcuts.vim'],
  ['width', 'editor.lineWidth'],
  ['line_height', 'editor.lineSpacing'],
])
async function rows(): Promise<Field[]> {
  const { declarations } = await settingDeclarations()
  return declarations()
}
async function declaredSetting(key: string, all: Field[]): Promise<Setting | null> {
  const { refusal, schemaOf } = await settingSchema()
  const named = all.filter((one) => one.key === key)
  const declared = schemaOf(named)[key]
  const [first] = named
  if (!first || !declared) return null
  const open = named.find((one) => one.kind === 'select' && one.open)
  const schema =
    open?.kind === 'select' && open.options.length
      ? { ...declared, enum: open.options.map((one) => one.value) }
      : declared
  const read = () =>
    schema.type === 'list'
      ? named.filter((one) => one.kind === 'switch' && one.get()).map((one) => one.member)
      : (first as { get(): unknown }).get()
  return {
    about: first.hint ?? first.label,
    ...(schema.enum ? { choices: schema.enum } : {}),
    read,
    write: (value) => {
      if (named.some((one) => one.kind === 'value' || one.kind === 'picture')) {
        throw new Refused('read_only', `${key} is chosen in Settings, not written`)
      }
      const why =
        refusal(schema, value) ??
        named.map((one) => (typeof value === 'string' ? (one.check?.(value) ?? null) : null)).find(Boolean) ??
        null
      if (why !== null) throw new Refused('bad_arguments', `${key} ${why}`)
      return () => {
        if (schema.type === 'list') {
          const listed = value as string[]
          const members = [...named].sort(
            (a, b) => Number(listed.includes(b.member ?? '')) - Number(listed.includes(a.member ?? '')),
          )
          for (const one of members) put(one, listed.includes(one.member ?? ''))
        } else put(first, value)
      }
    },
  }
}
function put(field: Field, value: unknown): void {
  const one = field as unknown as { get(): unknown; set(value: unknown): void }
  if (one.get() !== value) one.set(value)
}
async function settingOf(call: Call): Promise<{ key: string; setting: Setting }> {
  const key = need(call, 'key')
  const setting = await declaredSetting(SHORT.get(key) ?? key, await rows())
  if (!setting) {
    throw new Refused(
      'no_such_setting',
      `${key} is no setting: name one as the settings file does (appearance.accent), list a pane's with its name (appearance, editor, general), or use ${[...SHORT.keys()].join(', ')}`,
    )
  }
  return { key, setting }
}
function shown(key: string, { read, about, choices }: Setting) {
  return { key, value: read(), about, ...(choices ? { choices } : {}) }
}
async function paneOf(prefix: string): Promise<AgentAnswer | null> {
  const all = await rows()
  const keys = [...new Set(all.map((one) => one.key ?? '').filter((one) => one.startsWith(`${prefix}.`)))]
  if (!keys.length) return null
  const listed = []
  for (const key of keys.sort()) {
    const setting = await declaredSetting(key, all)
    if (!setting) continue
    listed.push(shown(key, setting))
  }
  return done({ pane: prefix, settings: listed })
}
export async function readSetting(call: Call): Promise<AgentAnswer> {
  const named = need(call, 'key')
  if (!named.includes('.') && !SHORT.has(named)) {
    const pane = await paneOf(named)
    if (pane) return pane
  }
  const { key, setting } = await settingOf(call)
  return done(shown(key, setting))
}
export async function writeSetting(call: Call): Promise<AgentAnswer> {
  const { key, setting } = await settingOf(call)
  if (!('value' in call.args)) throw new Refused('bad_arguments', 'say the value')
  const value = call.args.value
  const was = setting.read()
  if (JSON.stringify(was) === JSON.stringify(value)) return done({ key, value, changed: false })
  const change = setting.write(value)
  await permitted(call, 'settings', `Change ${key} to ${JSON.stringify(value)}`)
  change()
  return done({ key, value: setting.read(), changed: true })
}
