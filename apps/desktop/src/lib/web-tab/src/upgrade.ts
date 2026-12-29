import type { Why } from '../../crate/src/api'
import type { Upgrade } from '@orden/scan/typed'

type Settled = 'fallback' | 'done' | 'unrelated'
function siteOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}
export function settled(upgrade: Upgrade, url: string, why: Why): Settled {
  const site = siteOf(url)
  if (site === null || site !== siteOf(upgrade.tried)) return 'unrelated'
  return ['unreachable', 'refused', 'broken', 'slow'].includes(why) && url.startsWith('https:') ? 'fallback' : 'done'
}
