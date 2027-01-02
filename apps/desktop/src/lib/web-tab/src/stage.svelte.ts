import { invoke, isDesktop } from '../../platform/src/api'
import { type Standing, stand } from './surface'

const SHOT_KEEPS = 400
export type Framing = 'card' | 'frame'
export abstract class Staged {
  abstract url: string | null
  abstract readonly live: boolean
  readonly stance: Standing = { surface: null, hole: null, onScreen: false, covered: false, lent: false, posing: false }
  private now = $state.raw({ stance: this.stance })
  framing = $state<Framing>('card')
  shot = $state<string | null>(null)
  shotAt = -Infinity
  shooting: Promise<void> | null = null
  get shown(): boolean {
    return this.live && this.onScreen
  }
  get takesKeys(): boolean {
    return this.shown && !this.now.stance.covered
  }
  get onScreen(): boolean {
    return this.now.stance.onScreen
  }
  get lent(): boolean {
    return this.now.stance.lent
  }
  standIn(hole: HTMLElement): () => void {
    this.put({ hole })
    return () => {
      if (this.standsIn(hole)) this.put({ hole: null })
    }
  }
  standsIn(hole: HTMLElement): boolean {
    return this.stance.hole === hole
  }
  put(as: Partial<Standing>): void {
    Object.assign(this.stance, as)
    stand(this.stance)
    this.now = { stance: this.stance }
  }
}
export abstract class Stage {
  abstract each(): [string, Staged][]
  abstract peek(tabId: string): Staged | undefined
  async shoot(tabId: string): Promise<void> {
    const page = this.peek(tabId)
    if (!isDesktop || !page?.live || !(page.onScreen || page.lent || page.stance.posing)) return
    if (page.shot && performance.now() - page.shotAt < SHOT_KEEPS) return
    await (page.shooting ??= this.photograph(tabId, page).finally(() => (page.shooting = null)))
  }
  shootShown(): Promise<unknown> | null {
    const shown = this.each().filter(([, page]) => isDesktop && page.shown)
    return shown.length ? Promise.all(shown.map(([tabId]) => this.shoot(tabId))) : null
  }
  protected async leave(tabId: string, page: Staged): Promise<void> {
    page.put({ onScreen: false, posing: page.stance.surface !== null })
    await this.shoot(tabId)
    page.put({ posing: false })
  }
  private async photograph(tabId: string, page: Staged): Promise<void> {
    const { url } = page
    const at = performance.now()
    const picture = await invoke('web_shot', { tab: tabId, quick: true }).catch(() => null)
    if (!picture || page.url !== url) return
    page.shot = picture
    page.shotAt = at
  }
}
