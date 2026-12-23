import { hashNamed } from './pictures'
export const folderOf = (n: string): string => `rtrim(${n}.path, replace(${n}.path, '/', ''))`
export const namesItsFolder = (n: string): string => {
  const folder = `length(${folderOf(n)})`
  const slashAndName = `substr(${n}.path, ${folder}, length(${n}.path) - ${folder} - 2)`
  const endOfFolder = `substr('/' || ${folderOf(n)}, ${folder} - length(${n}.path) + 1)`
  return `(substr(lower(${n}.path), -9) = '/index.md' or substr(lower(${n}.path), -10) = '/_index.md'
           or (${folder} > 0 and substr(lower(${n}.path), -3) = '.md' and ${endOfFolder} = ${slashAndName} || '/'))`
}
export const headsFolder = (n: string): string => `(${n}.shares_folder = ${n}.folder_id or ${namesItsFolder(n)})`
export const inFolderOf = (root: string, note: string): string =>
  `(${note}.path >= ${folderOf(root)}
    and ${note}.path < substr(${folderOf(root)}, 1, length(${folderOf(root)}) - 1) || '0')`
const SHARED_ALONE = ['.md', '.markdown', '.mdown', '.mkd', '.canvas', '.pages', '.base', '.chat']
export const sharesAloneAt = (path: string): boolean => SHARED_ALONE.some((end) => path.toLowerCase().endsWith(end))
export const sharesAlone = (n: string): string =>
  `(${n}.kind not in ('term', 'url') and (${SHARED_ALONE.map((end) => `${n}.path like '%${end}'`).join(' or ')}))`
const beneath = (which: string): string =>
  `(under_root.deleted = 0 and under_note.deleted = 0 and under_note.space_id = under_root.space_id
         and ${which} and under_root.shares_folder = under_root.folder_id
         and ${inFolderOf('under_root', 'under_note')})`
export const under = (space: string, item: string, note: string): string =>
  `(${item} = ${note} or exists (
     select 1 from notes under_root join notes under_note on under_note.id = ${note}
      where under_root.id = ${item} and under_root.space_id = ${space} and ${beneath(sharesAlone('under_note'))}))`
export const UNTIL_THE_NEXT_APP_RELEASE = { wholeSpaceGuestsFromBefore: Date.parse('2027-02-01') }
export const guestIsIn = (g: string): string =>
  `(${g}.joined_at is not null
    and (${g}.item <> '' or ${g}.created_at < ${String(UNTIL_THE_NEXT_APP_RELEASE.wholeSpaceGuestsFromBefore)}))`
const heldItems = (guest: boolean, holder: string, space: string, note: string, held: string): string =>
  `${guest ? 'guest_members' : 'space_members'} held_share
       join notes under_root on under_root.id = held_share.item and under_root.space_id = held_share.space_id
       join notes under_note on under_note.id = ${note}
      where held_share.space_id = ${space}
        and ${guest ? `held_share.guest_id = ${holder} and held_share.joined_at is not null` : `held_share.email = ${holder}`}
        and ${held}`
const ITSELF_OR_BENEATH = `(under_root.id = under_note.id or ${beneath(sharesAlone('under_note'))})`
const wholeSpace = (guest: string, space: string): string =>
  `union all select whole.rowid, whole.role = 'write', 1 from guest_members whole
    where whole.space_id = ${space} and whole.guest_id = ${guest} and whole.item = '' and ${guestIsIn('whole')}`
export const heldUnder = (alias: string, guest: boolean, holder: string, space: string, note: string): string =>
  `${alias}.rowid = (select at from (
     select held_share.rowid as at, held_share.role = 'write' as writes, 0 as whole
       from ${heldItems(guest, holder, space, note, ITSELF_OR_BENEATH)}
     ${guest ? wholeSpace(holder, space) : ''}) order by writes desc, whole desc limit 1)`
export const writesUnder = (user: string, space: string, note: string): string => {
  const email = `(select email from users where id = ${user})`
  return `exists (select 1 from ${heldItems(false, email, space, note, `held_share.role = 'write' and ${ITSELF_OR_BENEATH}`)})`
}
export const holdsFile = (guest: boolean, holder: string, space: string, file: string): string =>
  `exists (select 1 from ${heldItems(guest, holder, space, file, beneath("under_note.kind = 'file'"))})`
export const holdsFolder = (guest: boolean, holder: string, space: string, note: string, role: 'write' | 'read') =>
  `exists (select 1 from ${heldItems(guest, holder, space, note, beneath(`held_share.role in ('write', '${role}')`))})`
export const isShared = (space: string, item: string): string =>
  `(exists (select 1 from space_members where space_id = ${space} and item = ${item})
    or exists (select 1 from space_links where space_id = ${space} and item = ${item})
    or exists (select 1 from space_requests where space_id = ${space} and item = ${item})
    or exists (select 1 from guest_members where space_id = ${space} and item = ${item} and declined_at is null))`
export const shownBy = (note: string, file: string, holder: string): string =>
  `exists (
     select 1 from note_pictures shown join notes shown_note on shown_note.id = shown.note_id
       join notes shown_file on shown_file.space_id = shown_note.space_id and shown_file.hash = shown.hash
      where shown.note_id = ${note} and shown_note.deleted = 0 and shown_file.id = ${file}
        and shown_file.deleted = 0 and ${hashNamed('shown_file')}
        and (shown_file.made_by = ${holder}
             or exists (select 1 from vouched_pictures vouched
                         where vouched.note_id = shown.note_id and vouched.hash = shown.hash)))`
