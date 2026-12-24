import { fromCsv, loginOf, loginOrNoteOf, urlsIn } from './build'
import type { Imported } from './types'

function parseChromium(text: string, app: string): Imported {
  return fromCsv(text, app, ({ cell }, into) => {
    const [title, note, urls] = [cell('name'), cell('note', 'notes'), [cell('url')]]
    into.add(loginOf({ title, note, urls, username: cell('username'), password: cell('password') }))
  })
}
export const parseChrome = (text: string): Imported => parseChromium(text, 'Chrome')
export const parseEdge = (text: string): Imported => parseChromium(text, 'Edge')
export const parseBrave = (text: string): Imported => parseChromium(text, 'Brave')
export function parseFirefox(text: string): Imported {
  return fromCsv(text, 'Firefox', ({ cell }, into) => {
    const action = cell('formActionOrigin')
    const urls = [cell('url'), action === '.' ? '' : action]
    if (/^chrome:\/\//i.test(cell('url'))) return
    const times = { created: cell('timeCreated'), modified: cell('timePasswordChanged') }
    into.add(loginOf({ urls, username: cell('username'), password: cell('password') }), times)
  })
}
export function parseSafari(text: string): Imported {
  return fromCsv(text, 'Safari', ({ cell }, into) => {
    const login = {
      title: cell('Title'),
      urls: urlsIn(cell('URL', 'Website')),
      username: cell('Username', 'User Name'),
      password: cell('Password'),
      note: cell('Notes', 'Note'),
      totp: cell('OTPAuth', 'OTP Auth', 'Verification Code'),
    }
    into.add(loginOf(login))
  })
}
export function parseKeePassXC(text: string): Imported {
  return fromCsv(text, 'KeePassXC', ({ cell }, into) => {
    const [, top, ...under] = cell('Group').split('/')
    const trashed = top === 'Recycle Bin'
    const folder = (trashed ? under : [top, ...under]).join('/')
    const [title, note, urls] = [cell('Title'), cell('Notes'), [cell('URL')]]
    const login = { title, note, urls, username: cell('Username'), password: cell('Password'), totp: cell('TOTP') }
    into.add(loginOrNoteOf(login), { created: cell('Created'), modified: cell('Last Modified'), trashed, folder })
  })
}
