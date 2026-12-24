import { turnedDown } from '../../accounts/src/api'
import { Unanswered } from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'

class Unheard extends Unanswered {
  constructor(error: unknown) {
    super('the account')
    this.message = message(error, 'could not reach the server')
  }
}
export const heard = <T>(asked: Promise<T>): Promise<T> =>
  asked.catch((error: unknown) => {
    throw turnedDown(error) ? error : new Unheard(error)
  })
