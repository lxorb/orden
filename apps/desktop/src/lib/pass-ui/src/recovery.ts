import { deliver } from '../../files-out/src/api'
import { orSaid } from '../../pass-sync/src/api'

export function downloadRecovery(code: string): void {
  const text = `Orden Pass recovery key\n\n${code}\n`
  orSaid(deliver('Orden Pass recovery key', 'txt', 'Text', { text, mime: 'text/plain' }, undefined))
}
