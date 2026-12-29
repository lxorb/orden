import { describe, expect, it } from 'vitest'
import { csvText } from './csv'
import { SOURCES, guessSource, importFile, needsZip, type SourceId } from './index'

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)
describe('SOURCES', () => {
  it('lists every source once with what it takes', () => {
    expect(new Set(SOURCES.map((one) => one.id)).size).toBe(SOURCES.length)
    for (const one of SOURCES) expect(one.accept.length).toBeGreaterThan(0)
  })
  it('knows which files are archives', () => {
    expect(needsZip('proton', 'Proton Pass.zip')).toBe(true)
    expect(needsZip('proton', 'data.json')).toBe(false)
    expect(needsZip('onepassword', 'x.1PUX')).toBe(true)
    expect(needsZip('onepassword', 'x.1pif')).toBe(false)
    expect(needsZip('dashlane', 'export.zip')).toBe(true)
    expect(needsZip('chrome', 'x.zip')).toBe(false)
  })
})
describe('a CSV export', () => {
  const cells = {
    ...{ name: 'Bank', username: 'ada', email: 'ada@example.com', password: 'one', grouping: 'Work' },
    ...{ url: 'https://bank.example', totp: 'JBSWY3DPEHPK3PXP', extra: 'a note', note: 'a note' },
  }
  const saved = (id: 'lastpass' | 'proton', head: readonly string[]) =>
    importFile(id, 'x.csv', utf8(csvText([head, Object.values(cells)])))
  it.each(['lastpass', 'proton'] as const)('from %s says the same with its header in capitals', (id) => {
    const plain = saved(id, Object.keys(cells))
    expect(plain.vaults[0]?.items[0]?.content).toMatchObject({ username: 'ada', password: 'one', note: 'a note' })
    expect(
      saved(
        id,
        Object.keys(cells).map((name) => name.toUpperCase()),
      ),
    ).toEqual(plain)
  })
})
describe('guessSource', () => {
  it.each([
    ['Chrome Passwords.csv', 'name,url,username,password,note\n', 'chrome'],
    ['Microsoft Edge Passwords.csv', 'name,url,username,password\n', 'edge'],
    ['Brave Passwords.csv', 'name,url,username,password,note\n', 'brave'],
    ['logins.csv', '"url","username","password","httpRealm","formActionOrigin","guid"\n', 'firefox'],
    ['Passwords.csv', 'Title,URL,Username,Password,Notes,OTPAuth\n', 'safari'],
    ['1p.csv', 'Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n', 'onepassword'],
    [
      'bw.csv',
      'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n',
      'bitwarden',
    ],
    ['lp.csv', 'url,username,password,totp,extra,name,grouping,fav\n', 'lastpass'],
    [
      'kx.csv',
      '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"\n',
      'keepassxc',
    ],
    ['credentials.csv', 'username,username2,username3,title,password,note,url,category,otpSecret\n', 'dashlane'],
    ['rf.csv', 'Name,Url,MatchUrl,Login,Pwd,Note,Folder,RfFieldsV2\n', 'csv'],
    ['pp.csv', 'type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\n', 'proton'],
    ['other.csv', 'Site,User,Pass\n', 'csv'],
    ['bw.json', '{"encrypted":false,"folders":[],"items":[]}', 'bitwarden'],
    ['data.json', '{"version":"1.0","userId":"u","encrypted":false,"vaults":{}}', 'proton'],
    ['data.pgp', '-----BEGIN PGP MESSAGE-----\n', 'proton'],
    ['orden.json', '{"format":"orden-pass","version":1,"vaults":[]}', 'orden'],
    ['kp.xml', '<?xml version="1.0"?>\n<KeePassFile><Root/></KeePassFile>', 'keepass'],
    ['x.1pif', '{"title":"x"}\n***5642bee8-a5ff-11dc-8314-0800200c9a66***\n', 'onepassword'],
    ['x.1pux', '', 'onepassword'],
    ['Dashlane export.zip', '', 'dashlane'],
    ['Proton Pass export.zip', '', 'proton'],
  ])('%s is %s', (name, text, source) => {
    expect(guessSource(name, utf8(text))).toBe(source)
  })
  it('is null for what it cannot place', () => {
    expect(guessSource('x.csv', utf8('a,b\n'))).toBeNull()
    expect(guessSource('x.xml', utf8('<html/>'))).toBeNull()
    expect(guessSource('x.json', utf8('{"a":1}'))).toBeNull()
  })
})
describe('the export of an app without a reader of its own', () => {
  it('comes in as CSV with every cell, those past its header too', () => {
    const csv = 'Name,Url,MatchUrl,Login,Pwd,Fields\nMail,https://m.example,,bob,pw,a,"pin,1234"\n'
    const [item] = importFile(guessSource('x.csv', utf8(csv)) ?? 'chrome', 'x.csv', utf8(csv)).vaults[0]?.items ?? []
    expect(item?.content).toMatchObject({
      ...{ title: 'Mail', username: 'bob', password: 'pw' },
      fields: [
        { name: 'Fields', kind: 'hidden', value: 'a' },
        { name: '', kind: 'hidden', value: 'pin,1234' },
      ],
    })
  })
  it('is refused as JSON, never read as Bitwarden without its passwords', () => {
    const json =
      '{"folders":[],"items":[{"title":"Mail","category":"login","fields":[{"type":"password","value":"pw"}]}]}'
    expect(guessSource('x.json', utf8(json))).toBeNull()
    expect(() => importFile('bitwarden', 'x.json', utf8(json))).toThrow('This is not a Bitwarden export.')
  })
})
const nordpass = (cell: string) =>
  csvText([
    ['name', 'password', 'custom_fields'],
    ['x', 'p', cell],
  ])
const bitwarden = (...items: unknown[]) => JSON.stringify({ items })
const proton = (...items: unknown[]) => JSON.stringify({ vaults: { a: { items } } })
const onepassword = (fields: unknown[]) =>
  JSON.stringify({
    accounts: [{ vaults: [{ items: [{ categoryUuid: '003', details: { sections: [{ fields }] } }] }] }],
  })
describe('a field of an import', () => {
  const [plain, hidden, newer] = ['text', 'hidden', 'new'].map((type) => ({ type, label: type, value: '1' }))
  const inProton = { type: 'note', extraFields: [{ type: 'new', fieldName: 'a', data: { content: '1' } }] }
  const bank = { typeName: 'wallet.financial.BankAccountUS', title: 'x', secureContents: { pin: '1' } }
  it.each<[string, SourceId, string]>([
    ['a column of a CSV', 'csv', 'name,password,cardnumber,Colour\nx,p,4111,blue\n'],
    ['a field of NordPass', 'csv', nordpass(JSON.stringify([hidden, newer]))],
    ['a cell of NordPass that is not JSON', 'csv', nordpass('[broken')],
    ['Bitwarden', 'bitwarden', bitwarden({ type: 2, fields: [1, 8].map((type) => ({ type, name: 'a', value: '1' })) })],
    ['the CSV of Bitwarden', 'bitwarden', 'name,fields,login_uri,login_password\nx,"Recovery: 1\nloose",,p\n'],
    ['LastPass', 'lastpass', 'url,username,password,extra,name\nhttp://sn,,,"NoteType:Bank Account\nNumber:1",x\n'],
    ['the CSV of 1Password', 'onepassword', 'Title,Password,OTPAuth,Recovery\nx,p,,1\n'],
    ['1Password', 'onepassword', onepassword([{ value: { creditCardNumber: '1' } }, { value: { newer: '2' } }])],
    ['the 1PIF of 1Password', 'onepassword', JSON.stringify(bank)],
    ['Proton Pass', 'proton', proton({ data: inProton })],
  ])('is hidden where %s does not say that it is shown', (_, id, text) => {
    const { content } = importFile(id, 'x', utf8(text)).vaults[0]?.items[0] ?? {}
    const sections = content && 'sections' in content ? content.sections.flatMap((one) => one.fields) : []
    const kinds = [...(content?.fields ?? []), ...sections].map((one) => one.kind)
    expect(new Set(kinds)).toEqual(new Set(['hidden']))
  })
  it.each(['["first"]', '[{"name":"Pin","content":"1"}]', '[{"label":"b","type":"new","value":{"x":1}}]'])(
    'keeps a cell of NordPass whole that has another shape: %s',
    (cell) => {
      const [item] = importFile('csv', 'x.csv', utf8(nordpass(cell))).vaults[0]?.items ?? []
      expect(item?.content.fields).toMatchObject([{ name: 'custom_fields', kind: 'hidden', value: cell }])
    },
  )
  it('keeps the kind NordPass says', () => {
    const [item] = importFile('csv', 'x.csv', utf8(nordpass(JSON.stringify([plain, hidden])))).vaults[0]?.items ?? []
    expect(item?.content.fields).toMatchObject([
      { name: 'text', kind: 'text', value: '1' },
      { name: 'hidden', kind: 'hidden', value: '1' },
    ])
  })
})
describe('an item that cannot be read', () => {
  const whole = { v: 1, content: { kind: 'note', title: 'Whole', note: 'n', fields: [] }, created: 1, modified: 1 }
  const vaults = [{ meta: { v: 1, name: 'a' }, items: [{ content: { title: 'Broken' } }, null, whole] }]
  const inPux = [{ overview: { title: 'Broken' } }, null, { categoryUuid: '003', overview: { title: 'Whole' } }]
  const named = (name: string, type?: string) => ({ data: { type, metadata: { name } } })
  it.each<[SourceId, string]>([
    ['bitwarden', bitwarden({ name: 'Broken' }, null, { type: 2, name: 'Whole' })],
    ['proton', proton(named('Broken'), null, named('Whole', 'note'))],
    ['onepassword', '{"title":"Broken"}\n{"cut\n{"typeName":"securenotes.SecureNote","title":"Whole"}'],
    ['orden', JSON.stringify({ format: 'orden-pass', version: 1, vaults })],
    ['onepassword', JSON.stringify({ accounts: [{ vaults: [{ items: inPux }] }] })],
  ])('of %s is named and left out, and the rest comes in', (id, text) => {
    const { vaults, skipped } = importFile(id, 'x', utf8(text))
    expect(vaults.flatMap((vault) => vault.items).map((one) => one.content.title)).toEqual(['Whole'])
    const reason = 'The item could not be read.'
    expect(skipped).toEqual([
      { reason, title: 'Broken' },
      { reason, title: '' },
    ])
  })
})
describe('importFile', () => {
  const foreign = ['', 'just some words\nand more', '{"a":1}', '{\n"a":1}', 'colour,size\nred,4\n', 'colour,size\n']
  it.each(SOURCES.map((one) => one.id))('%s refuses a file of something else', (id) => {
    for (const text of foreign) expect(() => importFile(id, 'x', utf8(text)), text).toThrow(/^(This|The|Orden) /)
  })
  it('reads bytes as UTF-8 without the BOM', () => {
    const bytes = utf8('﻿name,url,username,password,note\nÄ,https://a.com,u,p,\n')
    const result = importFile('chrome', 'x.csv', bytes)
    expect(result.vaults[0]?.items[0]?.content.title).toBe('Ä')
  })
  it('hands an archive to the sources that take one', () => {
    const result = importFile('dashlane', 'x.zip', {
      'securenotes.csv': utf8('title,note\nT,body\n'),
    })
    expect(result.vaults[0]?.items[0]?.content).toMatchObject({ kind: 'note', title: 'T' })
  })
  it('refuses an archive for a source that takes none, and raw bytes of an archive', () => {
    expect(() => importFile('chrome', 'x.csv', { 'a.csv': utf8('') })).toThrow()
    expect(() => importFile('proton', 'x.zip', utf8('PK'))).toThrow()
  })
})
