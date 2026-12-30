import type { Importer } from '@orden/contracts'
import { bringing, mcpImporting } from './bring'
import { BROWSERS, PLANS, type Preset, type PresetSetting } from './catalog'
import { signInKind } from './connect'
import { type Answers, hidesMarks, onLinux, type Reach, shows, type Step, stepAfter } from './flow'
import { gate } from './gate.svelte'
import { progressIn } from './kept'
import { account } from '../../accounts/src/api'
import { swipeChoice } from '../../back-swipe/src/api'
import { setCoding } from '../../gates/src/api'
import { modes } from '../../modes/src/api'
import { isMobile, isNative, platform, quietly } from '../../platform/src/api'
import { visitorOf } from '../../showcase/src/api'
import { tabCycle } from '../../workspace/src/api'
import { fitTabs, iconTabs } from '../../tab-strip/src/api'
import { stepped } from '../../usage/src/api'

const importerOf = (browser: string | null): Importer | null =>
  BROWSERS.find((one) => one.id === browser)?.importer ?? null
const UNASKED: Answers = { heard: null, browser: null, notes: null, code: null }
class Setup {
  answers = $state.raw(UNASKED)
  forward = $state(true)
  issues = $state.raw<readonly string[]>([])
  signedIn = $state(false)
  linux = onLinux(isNative ? platform() : null, typeof window === 'undefined' ? null : visitorOf(window))
  mcp = $state.raw<Awaited<ReturnType<typeof mcpImporting>>>(null)
  private here = $state.raw<ReadonlySet<Importer>>(new Set())
  private trail = $state.raw<readonly Step[]>([])
  get step(): Step {
    return this.trail.at(-1) ?? 'account'
  }
  resume() {
    const kept = progressIn(gate.kept)
    if (kept) this.begin(kept.signedIn, kept.answers, kept.trail)
    else this.begin(account.signedIn)
  }
  begin(signedIn: boolean, answers = UNASKED, trail?: readonly Step[]) {
    this.signedIn = signedIn
    this.answers = answers
    if (this.linux && answers.code === null) this.code(true)
    this.trail = trail ?? [stepAfter(null, this.answers, this.reach)]
    this.keep()
    stepped(`setup-${this.step}`)
  }
  async look() {
    if (isMobile) return
    const mcp = mcpImporting().catch(quietly)
    const here = bringing().here().catch(quietly)
    await Promise.all([
      mcp.then((found) => (this.mcp = found ?? null)),
      here.then((found) => (this.here = found ?? this.here)),
    ])
  }
  get reach(): Reach {
    return {
      signedIn: this.signedIn,
      importable: (browser) => {
        const importer = importerOf(browser)
        return importer !== null && this.here.has(importer)
      },
      signIns: PLANS.some((one) => signInKind(one.id) !== null),
      mcpFound: this.mcp !== null,
      linux: this.linux,
    }
  }
  private get earlier(): Step[] {
    return this.trail.slice(0, -1).filter((step) => shows(step, this.answers, this.reach))
  }
  get canGoBack(): boolean {
    return this.earlier.length > 0
  }
  answer(change: Partial<Answers>) {
    this.answers = { ...this.answers, ...change }
    this.keep()
  }
  code(writes: boolean) {
    if (this.answers.code === null) modes.set('quietMarks', !writes)
    setCoding(writes)
    this.answers = { ...this.answers, code: writes ? 'yes' : 'no' }
  }
  entered() {
    this.signedIn = true
    this.keep([...this.trail, stepAfter('account', this.answers, this.reach)])
  }
  next(from: Step) {
    if (from !== this.step) return
    this.go([...this.trail, stepAfter(from, this.answers, this.reach)], true)
    stepped(`setup-${this.step}`)
  }
  back() {
    if (this.canGoBack) this.go(this.earlier, false)
  }
  private go(trail: readonly Step[], forward: boolean) {
    this.trail = trail
    this.forward = forward
    this.keep()
  }
  tell(text: string | null) {
    if (text && !this.issues.includes(text)) this.issues = [...this.issues, text]
  }
  finish() {
    gate.finish()
    stepped('setup-finished')
    if (this.answers.heard) stepped(`heard-${this.answers.heard}`)
  }
  showAround() {
    this.finish()
    if (modes.tourSeen) return
    modes.set('tourSeen', true)
    gate.guiding = true
    stepped('setup-guide')
  }
  private keep(trail = this.trail) {
    gate.keep({ step: trail.at(-1), answers: this.answers, trail, signedIn: this.signedIn })
  }
}
export const setup = new Setup()
let before: Preset | null = null
export const settingsBefore = (): Preset => before ?? currentSettings()
export function applyPreset(preset: Preset | null) {
  const set: Record<PresetSetting, (on: boolean) => void> = {
    fitTabs: (on) => fitTabs.set(on),
    iconTabs: (on) => iconTabs.set(on),
    byUse: (on) => tabCycle.setByUse(on),
    swipe: (on) => swipeChoice.set(on),
  }
  const now = currentSettings()
  before ??= now
  for (const [setting, on] of settingsIn({ ...before, ...preset })) if (now[setting] !== on) set[setting](on)
}
export const settingsIn = (preset: Preset | null) => Object.entries(preset ?? {}) as [PresetSetting, boolean][]
export const currentSettings = (): Preset => ({
  fitTabs: fitTabs.on,
  iconTabs: iconTabs.on,
  byUse: tabCycle.byUse,
  swipe: swipeChoice.on,
})
export function settleMarkdown(app: string | null) {
  const hides = hidesMarks(app)
  if (hides !== null) modes.set('quietMarks', hides)
}
