import { fromCsv, loginOf, loginOrNoteOf, urlsIn } from './build'
import type { CsvSource } from './sources'
import type { Imported } from './types'

function parseChromium(source: CsvSource, text: string, app: string): Imported {
  return fromCsv(source, text, app, ({ cell }) => {
    const [title, note, urls] = [cell('name'), cell('note', 'notes'), [cell('url')]]
    return { content: loginOf({ title, note, urls, username: cell('username'), password: cell('password') }) }
  })
}
export const parseChrome = (text: string): Imported => parseChromium('chrome', text, 'Chrome')
export const parseEdge = (text: string): Imported => parseChromium('edge', text, 'Edge')
export const parseBrave = (text: string): Imported => parseChromium('brave', text, 'Brave')
export function parseFirefox(text: string): Imported {
  return fromCsv('firefox', text, 'Firefox', ({ cell }) => {
    const action = cell('formActionOrigin')
    const urls = [cell('url'), action === '.' ? '' : action]
    if (/^chrome:\/\//i.test(cell('url'))) return undefined
    const content = loginOf({ urls, username: cell('username'), password: cell('password') })
    return { content, created: cell('timeCreated'), modified: cell('timePasswordChanged') }
  })
}
export function parseSafari(text: string): Imported {
  return fromCsv('safari', text, 'Safari', ({ cell }) => {
    const login = {
      title: cell('Title'),
      urls: urlsIn(cell('URL', 'Website')),
      username: cell('Username', 'User Name'),
      password: cell('Password'),
      note: cell('Notes', 'Note'),
      totp: cell('OTPAuth', 'OTP Auth', 'Verification Code'),
    }
    return { content: loginOf(login) }
  })
}
export function parseKeePassXC(text: string): Imported {
  return fromCsv('keepassxc', text, 'KeePassXC', ({ cell }) => {
    const [, top, ...under] = cell('Group').split('/')
    const trashed = top === 'Recycle Bin'
    const folder = (trashed ? under : [top, ...under]).join('/')
    const [title, note, urls] = [cell('Title'), cell('Notes'), [cell('URL')]]
    const login = { title, note, urls, username: cell('Username'), password: cell('Password'), totp: cell('TOTP') }
    const times = { created: cell('Created'), modified: cell('Last Modified') }
    return { content: loginOrNoteOf(login), ...times, trashed, folder }
  })
}
