import { sayNotice } from '@orden/contracts'
import { message } from '../../ui-kit/src/api'

export function orSaid(work: Promise<unknown>): void {
  void work.catch((error: unknown) => sayNotice(message(error, 'That could not be saved.')))
}
