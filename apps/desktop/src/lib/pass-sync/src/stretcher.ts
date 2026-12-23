import { base64, unbase64 } from '@orden/pass/bytes'
import { stretch, useStretcher, type Stretcher } from '@orden/pass/crypto'
import { invoke, isNative } from '../../platform/src/api'

const nativeStretcher: Stretcher = async (secret, salt, { m, t, p }) => {
  try {
    return unbase64(await invoke<string>('pass_stretch', { secret, salt: base64(salt), m, t, p }))
  } catch {
    useStretcher(null)
    return await stretch(secret, salt, { m, t, p })
  }
}
export function useNativeStretcher(): void {
  if (isNative) useStretcher(nativeStretcher)
}
