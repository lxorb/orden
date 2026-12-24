import { base64, randomBytes, unbase64 } from '@orden/pass/bytes'
import { WrongSecret } from '@orden/pass/crypto'
import { openForDevice, sealForDevice } from '@orden/pass/device'
import type { KdfParams } from '@orden/pass/kdf'
import { secrets } from '../../platform/src/api'
import { ownerCheck } from '../../protect/src/api'
import { clearPinTries, readDevice, settled, spendPinTry, writeDevice, type DeviceRow } from './local'
import type { LockWay } from './settings'

export const { deviceCan, deviceName, deviceSays } = await ownerCheck()
type Root = Uint8Array<ArrayBuffer>
type Keychain = Awaited<ReturnType<typeof secrets>>
export const PIN_TRIES = 5
const DEVICE_SECRET = 'pass-device'
let keychain: Keychain | null = null
function withKeychain<T>(use: (one: Keychain) => Promise<T>): Promise<T> {
  return keychain ? use(keychain) : secrets().then((one) => use((keychain = one)))
}
async function deviceSecret(): Promise<Root | null> {
  const text = await withKeychain((one) => one.readSecret(DEVICE_SECRET))
  if (text === null) return null
  try {
    const bytes = unbase64(text)
    return bytes.length === 32 ? bytes : null
  } catch {
    return null
  }
}
async function ensuredDeviceSecret(): Promise<Root> {
  const known = await deviceSecret()
  if (known) return known
  const made = randomBytes(32)
  await withKeychain((one) => one.writeSecret(DEVICE_SECRET, base64(made)))
  return made
}
export class DeviceLock {
  pinTries = $state(PIN_TRIES)
  canDevice = $state(false)
  canPin = $state(false)
  private unlocking: Promise<void> = Promise.resolve()
  constructor(private readonly sawWay: (way: LockWay) => void) {}
  async start(): Promise<void> {
    const row = await readDevice()
    this.canPin = await withKeychain((one) => Promise.resolve(one.secretsGuarded()))
    this.canDevice = this.canPin && (await deviceCan())
    this.saw(row)
  }
  async keep(root: Root, pin: string | undefined, kdf: KdfParams): Promise<void> {
    const seal = await sealForDevice(root, await ensuredDeviceSecret(), pin, kdf)
    await this.write({ seal, kdf })
  }
  async forget(): Promise<void> {
    await this.write(null)
    if (this.canPin) await withKeychain((one) => one.forgetSecret(DEVICE_SECRET)).catch(() => undefined)
  }
  rootByPin(pin: string): Promise<Root | null> {
    const next = this.unlocking.then(() => this.rootByOnePin(pin))
    this.unlocking = settled(next)
    return next
  }
  async rootByDevice(): Promise<Root | null> {
    const device = await readDevice()
    if (device?.seal.way !== 'device') return null
    if (!(await deviceSays('Unlock Pass'))) return null
    const secret = await deviceSecret()
    return secret && (await openForDevice(device.seal, secret, undefined, device.kdf))
  }
  private async rootByOnePin(pin: string): Promise<Root | null> {
    if ((await readDevice())?.seal.way !== 'pin') return null
    const secret = await deviceSecret()
    if (!secret) return null
    const device = await spendPinTry()
    this.saw(device)
    if (device?.seal.way !== 'pin') return null
    if (device.seal.tries > PIN_TRIES) {
      await this.forgetPin()
      return null
    }
    const root = await openForDevice(device.seal, secret, pin, device.kdf).catch((error: unknown) => {
      if (error instanceof WrongSecret) return null
      throw error
    })
    if (root) this.saw(await clearPinTries(device.seal.sealed))
    else if (device.seal.tries >= PIN_TRIES) await this.forgetPin()
    return root
  }
  private async forgetPin(): Promise<void> {
    await this.forget()
    this.pinTries = 0
  }
  private async write(row: DeviceRow | null): Promise<void> {
    await writeDevice(row)
    this.saw(row)
  }
  private saw(row: DeviceRow | null): void {
    this.sawWay(row?.seal.way ?? 'password')
    this.pinTries = PIN_TRIES - (row?.seal.way === 'pin' ? Math.min(row.seal.tries, PIN_TRIES) : 0)
  }
}
