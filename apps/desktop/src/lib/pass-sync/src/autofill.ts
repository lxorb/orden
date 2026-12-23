import { unawaited } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { blank } from '@orden/pass/envelope'
import { DEFAULT_RANDOM, randomPassword } from '@orden/pass/generate'
import { isLoginItem, type LoginItem } from '@orden/pass/monitor'
import { code, totpIn } from '@orden/pass/totp'
import type { Content, Item, Login } from '@orden/pass/types'
import { hostOf, isSecurePage, normalizeUrl, rank, siteOf } from '@orden/pass/urls'
import type { FillTarget, FormKind, PassForm, PassForms, PassFrame, PassMark, PassSubmitted } from './channel'
import { fill, onForms, onMark, onSubmitted } from './channel'
import type { FillChoice, PassBubble } from './fill-bubble'
import { passBubbles } from './fill-bubbles.svelte'
import { aliasValues, cardValues, generatedValues, identityValues, loginValues } from './fill-values'
import { subtitleOf } from './list'
import { newAlias } from './new-alias'
import { PAUSES, type Pause, type Paused } from './settings'
import { savingOf } from './saving'
import { mayEditItem } from './share-rules'
import { FLOW_WINDOW, flowGoes, isSignInKind, pageOf, type Flow, type Step } from './sign-in-flow'
import { pass, type PassStore } from './store.svelte'
import { passOn } from '../../gates/src/api'

const STEP_PAUSE = 700
const SIGNING_SHOWN = 4000
const TYPED_KEPT = FLOW_WINDOW
const LOGIN_FORMS: ReadonlySet<FormKind> = new Set(['login', 'username', 'password', 'totp', 'signup', 'change'])
interface Offer {
  frame: PassFrame
  form: PassForm
}
interface PendingSave {
  origin: string
  username: string | null
  password: string
  update: string | null
}
interface Typed {
  origin: string
  username: string
  at: number
}
interface TabHeld {
  forms: Map<string, PassForm[]>
  offer?: Offer | undefined
  save?: PendingSave | undefined
  flow?: Flow
  typed?: Typed
  timer?: ReturnType<typeof setTimeout>
}
function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}
function placed(frame: PassFrame): boolean {
  return frame.secure && isSecurePage(frame.origin) && originOf(frame.url) === frame.origin
}
function namesOrigin(item: LoginItem, origin: string): boolean {
  return item.content.websites.some(
    (website) => website.match !== 'never' && originOf(normalizeUrl(website.url) ?? '') === origin,
  )
}
const HOST_RANK = 2
function namesHost(item: LoginItem, url: string): boolean {
  return item.content.websites.some((website) => rank(website, url) >= HOST_RANK)
}
function choiceOf(item: Item): FillChoice {
  return { id: item.id, title: item.content.title, subtitle: subtitleOf(item) }
}
function shownName(login: Login): string {
  return login.username || login.email || login.title
}
async function filled({ frame, form }: Offer, values: Record<string, string>, submit: boolean): Promise<boolean> {
  const target: FillTarget = { tab: frame.tab, frame: frame.frame, origin: frame.origin, form: form.form }
  return Object.keys(values).length > 0 && (await fill(target, values, submit))
}
function titleOf(origin: string): string {
  return (hostOf(origin) ?? origin).replace(/^www\./, '')
}
const NOTHING_PAUSED = Object.fromEntries(PAUSES.map((one) => [one, false])) as Paused
export class Autofill {
  private readonly tabs = new Map<string, TabHeld>()
  private session: AbortSignal | null = null
  private readonly hearing = [
    door(() => onForms((said) => void (passOn() && this.heardForms(said)))),
    door(() => onMark((said) => void (passOn() && this.heardMark(said)))),
    door(() => onSubmitted((said) => void (passOn() && this.heardSubmitted(said)))),
  ]
  private readonly opened = door(() => this.store.start())
  private readonly store: PassStore
  private readonly now: () => number
  private readonly pause: number
  constructor(store: PassStore, now: () => number = Date.now, pause = STEP_PAUSE) {
    this.store = store
    this.now = now
    this.pause = pause
  }
  private at(tab: string): TabHeld {
    const held = this.tabs.get(tab) ?? { forms: new Map<string, PassForm[]>() }
    this.tabs.set(tab, held)
    return held
  }
  async start(): Promise<void> {
    await Promise.all(this.hearing.map((hear) => hear()))
  }
  async choose(tab: string, id: string): Promise<void> {
    const offer = this.offerTaken(tab)
    const item = this.store.items.find((one) => one.id === id)
    if (!offer || item?.trashed !== null) return
    if (isLoginItem(item) && !this.loginsFor(offer.frame).some((one) => one.id === id)) return
    const values = await this.valuesOf(offer.form, item.content, offer.frame.origin)
    if (!(await filled(offer, values, false))) return
    await this.store.used(id)
    if (isLoginItem(item) && this.store.settings.copyTotpAfterFill) {
      const now = await this.totpOf(item.content)
      if (now !== null) await this.store.copy(now)
    }
  }
  async generate(tab: string): Promise<void> {
    const offer = this.offerTaken(tab)
    if (offer) await filled(offer, generatedValues(offer.form, randomPassword(DEFAULT_RANDOM)), false)
  }
  async alias(tab: string): Promise<void> {
    const offer = this.offerTaken(tab)
    if (!offer) return
    const made = await newAlias(hostOf(offer.frame.origin) ?? '')
    if (made?.content.kind === 'alias') await filled(offer, aliasValues(offer.form, made.content.address), false)
  }
  private offerTaken(tab: string): Offer | undefined {
    const held = this.at(tab)
    const { offer } = held
    held.offer = undefined
    passBubbles.clear(tab, 'choose')
    return offer
  }
  reoffer(tab: string): void {
    const { offer } = this.at(tab)
    if (!offer || this.store.state !== 'open') return
    this.offer(offer.frame, offer.form)
  }
  private saveTaken(tab: string): PendingSave | undefined {
    const held = this.at(tab)
    const { save } = held
    held.save = undefined
    passBubbles.clear(tab, 'save')
    return save
  }
  async save(tab: string): Promise<void> {
    const pending = this.saveTaken(tab)
    if (!pending || this.store.state !== 'open') return
    if (pending.update !== null) {
      const item = this.store.items.find((one) => one.id === pending.update)
      if (!item || !isLoginItem(item)) return
      await this.store.update(item.id, (now) => ({ ...now, password: pending.password }))
      return
    }
    const vault = this.store.vaultForNew()
    if (vault === '') return
    const username = pending.username ?? ''
    const asUsername = this.store.settings.showUsernameField && !username.includes('@')
    const content: Login = {
      ...blank('login'),
      title: titleOf(pending.origin),
      email: asUsername ? '' : username,
      username: asUsername ? username : '',
      password: pending.password,
      websites: [{ url: normalizeUrl(pending.origin) ?? pending.origin, match: 'domain' }],
    }
    await this.store.create(vault, content)
  }
  never(tab: string): void {
    const pending = this.saveTaken(tab)
    const host = pending ? hostOf(pending.origin) : null
    if (host === null) return
    const paused = this.store.settings.paused
    this.store.setSetting('paused', {
      ...paused,
      [host]: { ...(paused[host] ?? NOTHING_PAUSED), save: true },
    })
  }
  stop(tab: string): void {
    this.ended(tab, this.at(tab).flow)
  }
  dismiss(tab: string): void {
    if (passBubbles.of(tab)?.kind === 'signing') {
      this.stop(tab)
      return
    }
    this.offerTaken(tab)
    this.saveTaken(tab)
    passBubbles.clear(tab)
  }
  quiet(): void {
    for (const tab of [...this.tabs.keys()]) this.forget(tab)
  }
  forget(tab: string): void {
    this.drop(tab)
    this.tabs.delete(tab)
  }
  private drop(tab: string): void {
    const { forms, timer } = this.at(tab)
    clearTimeout(timer)
    this.tabs.set(tab, { forms })
    passBubbles.clear(tab)
  }
  private showUntilLocked(bubble: PassBubble): void {
    const session = this.store.opened
    if (this.session !== session) {
      this.session = session
      session.addEventListener('abort', () => [...this.tabs.keys()].forEach((tab) => this.drop(tab)), { once: true })
    }
    passBubbles.show(bubble)
  }
  async heardForms(said: PassForms): Promise<void> {
    if (!placed(said)) return
    this.at(said.tab).forms.set(said.frame, said.forms)
    await this.signIn(said)
  }
  async heardMark(said: PassMark): Promise<void> {
    if (!placed(said)) return
    const form = this.at(said.tab)
      .forms.get(said.frame)
      ?.find((one) => one.form === said.form)
    if (!form || !this.fillsOn(said.origin, form.kind)) return
    await this.ready()
    this.at(said.tab).offer = { frame: said, form }
    if (this.store.state !== 'open') {
      passBubbles.show({ kind: 'unlock', tab: said.tab })
      return
    }
    this.offer(said, form)
  }
  async heardSubmitted(said: PassSubmitted): Promise<void> {
    if (!placed(said)) return
    const now = this.now()
    if (said.username) this.at(said.tab).typed = { origin: said.origin, username: said.username, at: now }
    const password = said.newPassword ?? said.password
    if (!password) return
    await this.ready()
    const settings = this.store.settings
    if (this.store.state !== 'open' || !settings.autosave || this.paused(said.origin, 'save')) return
    const username = said.username ?? this.typedOn(said.tab, said.origin, now)
    const old = said.newPassword === null ? null : said.password
    const own = (one: LoginItem) => mayEditItem(one, this.store.vaults) || one.content.password === password
    const saving = savingOf(this.loginsFor(said).filter(own), username, password, old)
    if (saving.do === 'none') return
    const update = saving.do === 'update' ? saving.id : null
    this.at(said.tab).save = { origin: said.origin, username, password, update }
    const site = titleOf(said.origin)
    this.showUntilLocked({ kind: 'save', tab: said.tab, site, username, update: update !== null })
  }
  private ready(): Promise<void> {
    return this.store.state === 'loading' ? this.opened() : Promise.resolve()
  }
  private paused(origin: string, pause: Pause): boolean {
    const all = this.store.settings.paused
    const host = hostOf(origin)
    const site = siteOf(origin)
    const found = (host === null ? undefined : all[host]) ?? (site === null ? undefined : all[site])
    return found?.[pause] === true
  }
  private fillsOn(origin: string, kind: FormKind): boolean {
    const settings = this.store.settings
    if (!settings.autofill || this.paused(origin, 'autofill')) return false
    return kind !== 'totp' || (settings.autofillTotp && !this.paused(origin, 'totp'))
  }
  private typedOn(tab: string, origin: string, now: number): string | null {
    const { typed } = this.at(tab)
    if (!typed || now - typed.at > TYPED_KEPT || siteOf(typed.origin) !== siteOf(origin)) return null
    return typed.username
  }
  private loginsFor(frame: PassFrame): LoginItem[] {
    const found = this.store.matching(frame.url).filter(isLoginItem)
    return frame.top ? found : found.filter((one) => namesOrigin(one, frame.origin))
  }
  private active(kind: 'card' | 'identity'): Item[] {
    return this.store.items.filter((one) => one.trashed === null && one.content.kind === kind)
  }
  private offer(frame: PassFrame, form: PassForm): void {
    const kind = form.kind
    const logins = LOGIN_FORMS.has(kind)
      ? this.loginsFor(frame).filter((one) => kind !== 'totp' || one.content.totp !== '')
      : []
    const settings = this.store.settings
    const suggests = settings.suggest && !this.paused(frame.origin, 'suggest')
    this.at(frame.tab).offer = { frame, form }
    this.showUntilLocked({
      kind: 'choose',
      tab: frame.tab,
      site: titleOf(frame.origin),
      formKind: kind,
      logins: logins.map(choiceOf),
      cards: kind === 'card' ? this.active('card').map(choiceOf) : [],
      identities: kind === 'identity' ? this.active('identity').map(choiceOf) : [],
      generate: suggests && (kind === 'signup' || kind === 'change'),
      alias: suggests && kind === 'signup',
      fields:
        kind === 'card' || kind === 'identity'
          ? form.fields.filter((one) => one.visible && one.role !== 'unknown').map((one) => one.role)
          : [],
    })
  }
  private async totpOf(login: Login): Promise<string | null> {
    const totp = login.totp === '' ? null : totpIn(login.totp)
    return totp ? (await code(totp, this.now())).code : null
  }
  private async valuesOf(form: PassForm, content: Content, origin: string): Promise<Record<string, string>> {
    switch (content.kind) {
      case 'login': {
        const wantsCode = form.fields.some((one) => one.role === 'totp') && this.fillsOn(origin, 'totp')
        return loginValues(form, content, wantsCode ? await this.totpOf(content) : null)
      }
      case 'card':
        return cardValues(form, content)
      case 'identity':
        return identityValues(form, content)
      case 'alias':
      case 'note':
      case 'custom':
      case 'ssh':
      case 'wifi':
        return {}
    }
  }
  private schedule(tab: string, after: number, then: () => void): void {
    const held = this.at(tab)
    clearTimeout(held.timer)
    held.timer = setTimeout(then, after)
  }
  private signInForm(frame: PassForms): PassForm | null {
    return frame.forms.find((one) => isSignInKind(one.kind) && one.fields.some((field) => field.visible)) ?? null
  }
  private ended(tab: string, flow: Flow | undefined): void {
    const held = this.at(tab)
    if (flow) held.flow = { ...flow, ended: true }
    clearTimeout(held.timer)
    passBubbles.clear(tab, 'signing')
  }
  private async signIn(frame: PassForms): Promise<void> {
    const form = this.signInForm(frame)
    if (!form || !isSignInKind(form.kind)) return
    await this.ready()
    const settings = this.store.settings
    if (this.store.state !== 'open' || !settings.autoLogin) return
    if (this.paused(frame.origin, 'autoLogin') || !this.fillsOn(frame.origin, form.kind)) return
    const tab = frame.tab
    const logins = this.loginsFor(frame)
    const known = this.at(tab).flow
    const flow = known && logins.some((one) => one.id === known.item) ? known : null
    const step: Step = { page: pageOf(frame.url), kind: form.kind }
    const now = this.now()
    const go = flowGoes(flow, step, now)
    if (go === 'none') return
    if (go === 'stop') {
      if (flow) this.ended(tab, flow)
      return
    }
    const usable = (go === 'continue' && flow ? logins.filter((one) => one.id === flow.item) : logins).filter(
      (one) => form.kind !== 'totp' || one.content.totp !== '',
    )
    const [login] = usable
    if (usable.length > 1 || (login && !namesHost(login, frame.url))) {
      if (passBubbles.of(tab) === null) this.offer(frame, form)
      return
    }
    if (!login) {
      if (flow && go === 'continue') this.ended(tab, flow)
      return
    }
    const next: Flow =
      go === 'continue' && flow
        ? { ...flow, steps: [...flow.steps, step] }
        : { item: login.id, started: now, steps: [step], ended: false }
    this.at(tab).flow = next
    this.showUntilLocked({ kind: 'signing', tab, name: shownName(login.content) })
    this.schedule(tab, this.pause, () => void this.stepTaken(next, frame, form))
  }
  private async stepTaken(flow: Flow, frame: PassFrame, form: PassForm): Promise<void> {
    const tab = frame.tab
    if (this.at(tab).flow !== flow) return
    const item = this.store.items.find((one) => one.id === flow.item)
    if (!item || !isLoginItem(item) || this.now() - flow.started > FLOW_WINDOW) {
      this.ended(tab, flow)
      return
    }
    if (!(await filled({ frame, form }, await this.valuesOf(form, item.content, frame.origin), true))) {
      this.ended(tab, flow)
      return
    }
    unawaited(this.store.used(item.id))
    this.schedule(tab, SIGNING_SHOWN, () => passBubbles.clear(tab, 'signing'))
  }
}
export const autofill = new Autofill(pass)
