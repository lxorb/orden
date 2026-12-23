import { shownHost } from '@orden/scan/web-address'
import { account } from '../../accounts/src/api'
import { transcriberNow } from '../../ai-providers/src/api'
import type { Provider } from '../../ai-providers/src/api'
import { KeptText, method, isNative, platform } from '../../platform/src/api'
import { speechRecogniser } from './device'
import { local } from './local.svelte'

export type Engine = 'auto' | 'local' | 'provider' | 'account' | 'device'
export type Taken = Exclude<Engine, 'auto'>
const ENGINES: readonly Engine[] = ['auto', 'local', 'provider', 'account', 'device']
const NETWORK: readonly Taken[] = ['provider', 'account']
export function whereTo(provider: Provider): { local: boolean; host: string } {
  if (provider.kind !== 'compatible') return { local: false, host: 'OpenAI' }
  const host = shownHost(provider.baseUrl ?? '')
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(host)
  return { local, host }
}
export function deviceHears(): boolean {
  if (method('dictates')?.()) return true
  if (isNative && (platform() === 'windows' || platform() === 'linux')) return false
  return !!speechRecogniser()
}
class Engines {
  private readonly kept = new KeptText('orden:dictation-engine', (text) => ENGINES.find((one) => one === text) ?? null)
  get chosen(): Engine | null {
    return this.kept.value
  }
  usable(engine: Engine): boolean {
    if (engine === 'auto' || engine === 'local') return local.fits
    if (engine === 'provider') return __AI__ && !!transcriberNow()
    if (engine === 'account') return !!account.me
    return deviceHears()
  }
  offered(): Engine[] {
    return ENGINES.filter((one) => this.usable(one))
  }
  now(): Taken | null {
    const chosen = this.chosen
    if (!chosen || !this.usable(chosen)) return null
    return chosen === 'auto' ? resolved() : chosen
  }
  choose(engine: Engine | null): void {
    this.kept.change(() => engine)
    if (engine === 'auto' || engine === 'local') void local.fetch()
  }
}
function resolved(): Taken {
  if (local.ready && local.keepsUp) return 'local'
  return NETWORK.find((one) => engines.usable(one)) ?? 'local'
}
export const engines = new Engines()
export function canDictate(): boolean {
  return engines.offered().length > 0
}
export function showsDictateButton(): boolean {
  return !(isNative && platform() === 'macos') && canDictate()
}
