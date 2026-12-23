import { describe, expect, test } from 'vitest'
import { dotCom, isLocalFile, mayBeSecret, typedAddress, unopened, webAddress } from './typed'

const answers = (typed: string) => ({
  opens: webAddress(typed),
  site: typedAddress(typed),
  secret: mayBeSecret(typed),
  file: isLocalFile(typed),
})
describe('what somebody typed', () => {
  test.each([
    ...['3.14', 'foo..bar', 'nas', 'node.js', 'vue.config.ts', 'vite.config.ts', 'index.html', 'file.txt'],
    ...['report.docx', 'a.json', 'site:github.com orden', 'TypeError: x is not a function', 'filetype:pdf rust'],
    ...['note: buy milk', 'what is this: foo', 'note:', 'http: is a protocol', 'mailto: somebody', 'std::vector'],
    ...['C: drive is full', '10:30', '9:05', '0:00', '23:59', 'passwort vergessen', 'wie lang: passwort'],
  ])('%s is words to search for', (typed) => {
    const opens = `https://www.google.com/search?q=${encodeURIComponent(typed)}`
    expect(answers(typed)).toEqual({ opens, site: null, secret: false, file: false })
  })
  test.each([
    ...['admin:secret@', 'root:hunter2', 'password: hunter2', 'admin:pass word@router.lan', 'Passwort: geheim'],
    ...['Kennwort: geheim', 'passwort:geheim wort', 'Mot de passe: secret', 'contrase\u00f1a: secreto'],
    ...['senha: segredo', 'wachtwoord: geheim', 'l\u00f6senord: hemligt', '\u5bc6\u7801\uff1a abc'],
    '\u043f\u0430\u0440\u043e\u043b\u044c: \u0441\u0435\u043a\u0440\u0435\u0442',
    '\u30d1\u30b9\u30ef\u30fc\u30c9: abc',
  ])('%s is told to be a secret, and goes nowhere', (typed) => {
    expect(answers(typed)).toMatchObject({ opens: null, site: null, secret: true })
  })
  test.each([
    ...['admin:secret@router.lan', 'admin:pa/ss@router.lan', 'admin:pa?ss@router.lan', 'user_1:hunter2'],
    ...['password:hunter2', 'Passwd: two words', 'api_key: abc', 'otpauth:totp/x?secret=ABC', 'site:github.com'],
    ...['site:github.com/lxorb', 'define:serendipity', 'a:b', '', '   '],
  ])('%j could be a secret or is nothing, and goes nowhere', (typed) => {
    expect(answers(typed)).toMatchObject({ opens: null, site: null })
  })
  test.each([
    ...['javascript:alert(1)', 'data:text/html,hi', 'mailto:me@example.com', 'tel:123', 'about:blank', 'ftp:example'],
    ...['foo://bar', 'chrome://settings', 'ftp://x.org'],
  ])('%s is an address no tab opens, and is said to be one', (typed) => {
    expect(answers(typed)).toMatchObject({ opens: null, file: false })
    expect(unopened(typed)).toBe('link')
  })
  test.each([
    ...['file:notes.txt', 'file: notes.txt', 'FILE:///etc/passwd', 'C:', 'D:thesis.pdf', 'D:my thesis.pdf'],
    ...['D:2024.pdf', 'C:Users\\me\\secret.txt', 'C:Users\\my name\\secret.txt', 'C:\\My Documents\\a.txt'],
    ...['smb:nas/share', 'smb:nas/my share', 'smb://nas/my share', 'afp:nas/x y', 'nfs:nas/x y', '/etc/passwd'],
    ...['/home/me/my thesis.pdf', '~/secret.txt', './a b.txt', '../a b.txt', 'c:\\thesis.pdf', 'C:/Users/a/b.pdf'],
    ...['C:\\Users', '\\\\nas\\share\\a.txt', '\\\\nas\\share', '\\\\nas\\my share\\a.txt'],
    ...['\\\\192.168.0.2\\share\\a.txt', '\\Users\\me\\secret.docx', '\\Users\\me\\my secret.docx'],
    ...['\\secret.txt', '.\\secret.txt', '..\\secret dir\\x.txt', '..\\x.txt', '~\\x y.txt', '~\\x.txt'],
  ])('%s is a file here, and goes to no host and no search', (typed) => {
    expect(answers(typed)).toMatchObject({ opens: null, site: null, file: true })
    expect(unopened(typed)).toBe('file')
  })
  test.each([
    ['orden://history', 'own page'],
    ['  ORDEN://History ', 'own page'],
    ['password: hunter2', 'link'],
    ['   ', 'nothing'],
  ])('%j opens no page: %s', (typed, said) => {
    expect([webAddress(typed), unopened(typed)]).toEqual([null, said])
  })
  test('a site in another script, and a host after two slashes, are no words and no file', () => {
    expect(typedAddress('münchen.de')).toBe('https://xn--mnchen-3ya.de/')
    expect(isLocalFile('//svelte.dev')).toBe(false)
  })
})
test.each<[unknown, ...Parameters<typeof dotCom>]>([
  ['https://www.svelte.com', 'svelte'],
  ['https://www.example.com', '  example  '],
  [null, 'svelte.dev'],
  [null, 'https://svelte.dev'],
  [null, 'localhost:1425'],
  [null, 'svelte docs'],
  [null, 'a/b'],
  [null, ''],
])('%j from %j', (expected, ...args) => {
  expect(dotCom(...args)).toBe(expected)
})
test.each<[unknown, ...Parameters<typeof webAddress>]>([
  ['http://example.com', 'http:example.com'],
  ['https://example.com/a', 'https:example.com/a'],
  ['https://svelte.dev/docs', 'https://svelte.dev/docs'],
  ['http://localhost:5173/', 'http://localhost:5173/'],
  ['https://svelte.dev', 'svelte.dev'],
  ['https://svelte.dev/docs?a=1#b', 'svelte.dev/docs?a=1#b'],
  ['https://svelte.dev', '//svelte.dev'],
  ['https://example.com:443/a', 'example.com:443/a'],
  ['http://localhost:8765', 'localhost:8765'],
  ['http://localhost', 'localhost'],
  ['http://localhost/a?b', 'localhost/a?b'],
  ['http://app.localhost:5173', 'app.localhost:5173'],
  ['http://127.0.0.1:8765', '127.0.0.1:8765'],
  ['http://127.0.0.1', '127.0.0.1'],
  ['http://[::1]:3000', '[::1]:3000'],
  ['http://192.168.1.1', '192.168.1.1'],
  ['http://10.0.0.5/admin', '10.0.0.5/admin'],
  ['http://172.20.3.4:9000', '172.20.3.4:9000'],
  ['http://printer.local', 'printer.local'],
  ['http://router.lan', 'router.lan'],
  ['http://nas:5000', 'nas:5000'],
  ['http://example.com:8080', 'example.com:8080'],
  ['http://localhost:8765', '//localhost:8765'],
  ['https://8.8.8.8', '8.8.8.8'],
  ['https://172.32.0.1', '172.32.0.1'],
  ['http://example.com', 'http://example.com'],
  ['https://localhost:8765', 'https://localhost:8765'],
  ['https://www.google.com/search?q=svelte%20docs', 'svelte docs'],
  ['https://www.google.com/search?q=svelte', 'svelte'],
  ['http://node.js', 'http://node.js'],
  ['https://node.js/', 'node.js/'],
  ['https://wiki.corp/home', 'wiki.corp/home'],
  ['http://build.server:8080', 'build.server:8080'],
  ['http://printer.lan', 'printer.lan'],
  ['http://nas.local', 'nas.local'],
  ['http://app.localhost', 'app.localhost'],
  ['http://router.home.arpa', 'router.home.arpa'],
  ['view-source:https://example.com', 'view-source:https://example.com'],
  ['HTTP://example.com', 'HTTP://example.com'],
  ['http://c:8080', 'c:8080'],
  ['http://example.com:8080/a', 'example.com:8080/a'],
  ['http://[::1]:3000/a', '[::1]:3000/a'],
  ['http://example.com.:8080', 'example.com.:8080'],
  ['https://example.com:/a', 'example.com:/a'],
  ['https://www.example.com:', 'www.example.com:'],
  ['https://example.com\\docs', 'example.com\\docs'],
  ['http://host1:5000', 'host1:5000'],
  ['https://1.2.3.4', '1.2.3.4'],
  ['http://127.1:3000', '127.1:3000'],
  ['https://xn--mnchen-3ya.de/', 'münchen.de'],
  ['https://xn--mnchen-3ya.de/a', 'https://münchen.de/a'],
  ['https://xn--fsqu00a.xn--fiqs8s/', '例子.中国'],
  ['https://xn--fsqu00a.xn--fiqs8s', 'xn--fsqu00a.xn--fiqs8s'],
  ...['readme.md', 'svelte.dev', 'x.co', 'Example.COM', 'deno.land', 'foo.zip'].map((name): [string, string] => [
    `https://${name}`,
    name,
  ]),
  ...['8080:80', '0:8080', '123:456', '2130706433:80', '10:30/path', '99:99', '24:00', '9:5'].map(
    (name): [string, string] => [`http://${name}`, name],
  ),
  ['https://duckduckgo.com/?q=a%20%26%20b', 'a & b', 'https://duckduckgo.com/?q=%s'],
  ['https://svelte.dev', 'svelte.dev', 'https://duckduckgo.com/?q=%s'],
  [null, 'javascript:alert(1)', 'https://duckduckgo.com/?q=%s'],
])('%j from %j', (expected, ...args) => {
  expect(webAddress(...args)).toBe(expected)
})
