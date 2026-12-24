import { Collector, ImportError, fieldsOf, loginOrNoteOf, urlsIn, type Extra } from './build'
import { csvRows } from './csv'
import type { Imported } from './types'

const ROLES = {
  title: 'title,name,account,item,entry,service,site,item name,account name',
  url: 'url,urls,website,web site,uri,login_uri,login url,address,web address,website address,link',
  username: 'username,user name,user,login,login name,login_username,userid,user id',
  email: 'email,e-mail,email address,mail',
  password: 'password,pass,pwd,passwd,login_password,secret',
  totp: 'totp,otp,otpauth,otp auth,2fa,login_totp,one-time password,otp secret,mfa',
  note: 'note,notes,extra,comment,comments,description,memo',
  folder: 'folder,group,grouping,category,collection,path,vault',
  created: 'created,creation time,date created,created at,timecreated',
  modified: 'modified,last modified,updated,updated at,date modified,last modified time',
}
type Role = keyof typeof ROLES
const HIDDEN = /pass|secret|pin|cvv|cvc|security code|key|token/i
function normalized(name: string): string {
  return name.trim().toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ')
}
function columnsOf(header: readonly string[]): Partial<Record<Role, number>> {
  const columns: Partial<Record<Role, number>> = {}
  const names = header.map(normalized)
  for (const role of Object.keys(ROLES) as Role[]) {
    for (const alias of ROLES[role].split(',')) {
      const at = names.indexOf(normalized(alias))
      if (at >= 0 && !Object.values(columns).includes(at)) {
        columns[role] = at
        break
      }
    }
  }
  return columns
}
export function csvLooksLike(header: readonly string[]): boolean {
  const columns = columnsOf(header)
  return columns.password !== undefined || (columns.title !== undefined && columns.note !== undefined)
}
export function parseCsv(text: string): Imported {
  const [head, ...rows] = csvRows(text)
  const into = new Collector('Imported')
  if (!head) return into.result()
  if (!csvLooksLike(head)) throw new ImportError('Orden could not tell which column holds the passwords.')
  const columns = columnsOf(head)
  const used = Object.values(columns)
  for (const row of rows) {
    const cells = Object.fromEntries(Object.entries(columns).map(([role, at]) => [role, row[at] ?? '']))
    const extra = head.map((name, at): Extra => {
      const value = used.includes(at) || name.trim() === '' ? '' : row[at]
      return { name: name.trim(), value, kind: HIDDEN.test(name) ? 'hidden' : 'text' }
    })
    const { url = '', folder, created, modified, ...login } = cells
    into.add(loginOrNoteOf({ ...login, urls: urlsIn(url), fields: fieldsOf(extra) }), { folder, created, modified })
  }
  return into.result()
}
