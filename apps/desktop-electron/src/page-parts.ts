export interface Place {
  frame: string
  origin: string
  url: string
  top: boolean
}
export interface Told {
  event: string
  said: Record<string, unknown>
}
type Said = Record<string, unknown>
const LONGEST = 64 * 1024
const LONGEST_VALUE = 4096
const MOST_FORMS = 64
const MOST_FIELDS = 256
const MOST_VALUES = 64
const MOST_OPTIONS = 4096
const LONGEST_SWIPE = 10_000
const KINDS = new Set(['login', 'username', 'password', 'totp', 'signup', 'change', 'card', 'identity'])
const ROLES = new Set([
  'username',
  'email',
  'password',
  'new-password',
  'totp',
  'cc-name',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
  'given-name',
  'additional-name',
  'family-name',
  'name',
  'tel',
  'street-address',
  'address-line2',
  'postal-code',
  'address-level2',
  'address-level1',
  'country',
  'organization',
  'bday',
  'unknown',
])
const isRecord = (one: unknown): one is Said => typeof one === 'object' && one !== null && !Array.isArray(one)
const named = (one: unknown): one is string => typeof one === 'string' && /^[A-Za-z0-9]{1,64}$/.test(one)
const shortValue = (one: unknown): boolean =>
  one === undefined || one === null || (typeof one === 'string' && one.length <= LONGEST_VALUE)
const finite = (one: unknown): one is number => typeof one === 'number' && Number.isFinite(one)
function read(words: unknown): Said | null {
  if (typeof words !== 'string' || words.length > LONGEST) return null
  try {
    const said: unknown = JSON.parse(words)
    return isRecord(said) ? said : null
  } catch {
    return null
  }
}
export function secure(origin: string): boolean {
  try {
    const url = new URL(origin)
    if (url.protocol === 'https:') return url.hostname !== ''
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}
function formOf(one: unknown): Said | null {
  if (!isRecord(one) || !named(one.form) || typeof one.kind !== 'string' || !KINDS.has(one.kind)) return null
  if (!Array.isArray(one.fields) || one.fields.length > MOST_FIELDS) return null
  const fields = one.fields.map((each: unknown) =>
    isRecord(each) && named(each.field) && typeof each.role === 'string' && ROLES.has(each.role)
      ? { field: each.field, role: each.role, visible: each.visible === true }
      : null,
  )
  return fields.includes(null) ? null : { form: one.form, kind: one.kind, fields }
}
export function passOf(words: unknown, place: Place): (Told & { doc: string | null }) | null {
  const said = read(words)
  if (!said) return null
  const doc = named(said.doc) ? said.doc : null
  const where = {
    frame: place.frame,
    origin: place.origin,
    url: place.url,
    secure: secure(place.origin),
    top: place.top,
  }
  if (said.kind === 'forms') {
    if (!Array.isArray(said.forms) || said.forms.length > MOST_FORMS) return null
    const forms = said.forms.map(formOf)
    if (forms.includes(null)) return null
    return { event: 'orden://pass-forms', said: { ...where, forms }, doc }
  }
  if (said.kind === 'mark') {
    if (!named(said.form) || !named(said.field)) return null
    return { event: 'orden://pass-mark', said: { ...where, form: said.form, field: said.field }, doc }
  }
  if (said.kind === 'submitted') {
    const { form, formKind, username, password, newPassword } = said
    if (!named(form) || typeof formKind !== 'string' || !KINDS.has(formKind)) return null
    if (![username, password, newPassword].every(shortValue)) return null
    return {
      event: 'orden://pass-submitted',
      said: {
        ...where,
        form,
        kind: formKind,
        username: username ?? null,
        password: password ?? null,
        newPassword: newPassword ?? null,
      },
      doc,
    }
  }
  return null
}
export interface Fill {
  form: string
  origin: string
  values: Record<string, string>
  submit: boolean
}
export function fillOf(asked: Said): Fill {
  const { frame, origin, form, values } = asked
  if (!named(form) || typeof frame !== 'string' || !frame || frame.length > 256)
    throw new Error('Pass was asked to fill a form it does not know')
  const entries = isRecord(values) ? Object.entries(values) : null
  if (
    !entries ||
    entries.length > MOST_VALUES ||
    entries.some(([field, value]) => !named(field) || typeof value !== 'string' || value.length > LONGEST_VALUE)
  )
    throw new Error('Pass was asked to fill fields it does not know')
  if (typeof origin !== 'string' || !secure(origin))
    throw new Error('Pass fills only a page that is https or on this machine')
  return { form, origin, values: Object.fromEntries(entries) as Record<string, string>, submit: asked.submit === true }
}
export function swipeOf(words: unknown): Said | null {
  const said = read(words)
  if (!said) return null
  const fine = (one: unknown): one is number => finite(one) && Math.abs(one) <= LONGEST_SWIPE
  if (said.k === 'e')
    return finite(said.t) ? { kind: 'lift', dx: 0, dy: 0, at: said.t, left: false, right: false } : null
  const kind = said.k === 'w' ? 'wheel' : said.k === 't' ? 'touch' : null
  if (!kind || !fine(said.dx) || !fine(said.dy) || !finite(said.t)) return null
  if (typeof said.l !== 'boolean' || typeof said.r !== 'boolean') return null
  return { kind, dx: said.dx, dy: said.dy, at: said.t, left: said.l, right: said.r }
}
export function pointerOf(words: unknown): Said | null {
  const said = read(words)
  const inside = (one: unknown): one is number => finite(one) && one >= 0 && one <= 1
  return said && inside(said.x) && inside(said.y) ? { x: said.x, y: said.y } : null
}
export function selectOf(words: unknown, zoom: number): Said | null {
  const said = read(words)
  if (!said || !Number.isSafeInteger(said.id) || (said.id as number) < 0) return null
  if (![said.x, said.y, said.width, said.height].every(finite) || !Number.isSafeInteger(said.selected)) return null
  if (!Array.isArray(said.options) || said.options.length > MOST_OPTIONS) return null
  const options = said.options.map((one: unknown) =>
    isRecord(one) &&
    Number.isSafeInteger(one.index) &&
    (one.index as number) >= 0 &&
    typeof one.label === 'string' &&
    typeof one.disabled === 'boolean' &&
    (one.group === null || typeof one.group === 'string')
      ? { index: one.index, label: one.label, disabled: one.disabled, group: one.group }
      : null,
  )
  if (options.includes(null)) return null
  const { id, x, y, width, height, selected } = said
  return { zoom, id, x, y, width, height, selected, options }
}
