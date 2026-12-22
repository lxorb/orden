import { type Rgb, rgbOf } from '../../../ui-controls/src/api'
import { isNumber, isString, Kept, recordOf } from '../../../platform/src/api'
import { keysOf } from '@orden/scan/web-address'

const MOST = 300
type Ground = [colour: string, said: number]
const isGround = (one: unknown): one is Ground =>
  Array.isArray(one) && isString(one[0]) && !!rgbOf(one[0]) && isNumber(one[1])
class Grounds {
  private live = $state.raw<Record<string, { at: string | null; colour: string | null }>>({})
  private readonly kept = new Kept('orden:glass-grounds', (saved) => recordOf(saved, isGround))
  of(tab: string, address: string | null): Rgb | null {
    const mine = this.live[tab]
    if (mine?.at === address) return mine.colour === null ? null : rgbOf(mine.colour)
    const found = keysOf(address)
      ?.map((key) => this.kept.value[key])
      .find((one) => one !== undefined)
    return found ? rgbOf(found[0]) : null
  }
  last(tab: string): Rgb | null {
    const said = this.live[tab]?.colour
    return said ? rgbOf(said) : null
  }
  heard(tab: string, address: string | null): boolean {
    return this.live[tab]?.at === address
  }
  said(tab: string, address: string | null, colour: string | null): void {
    this.live = { ...this.live, [tab]: { at: address, colour } }
    const keys = keysOf(address)
    if (!keys || colour === null) return
    const now = Date.now()
    const fresh = Object.fromEntries(keys.map((key): [string, Ground] => [key, [colour, now]]))
    this.kept.change((held) => {
      const newest = Object.entries({ ...held, ...fresh }).sort((one, two) => two[1][1] - one[1][1])
      return Object.fromEntries(newest.slice(0, MOST))
    })
  }
}
export const grounds = new Grounds()
