import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [shell, variant] = process.argv.slice(2)
const ID = 'so.orden.Orden.Electron'
const OUT = join(process.env.RUNNER_TEMP ?? '/tmp', 'labout')
mkdirSync(OUT, { recursive: true })
const win = process.platform === 'win32'
const mac = process.platform === 'darwin'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (...what) => console.log(`[lab ${variant}]`, ...what.map((one) => (typeof one === 'string' ? one : JSON.stringify(one))))
async function until(what, ms, look) {
  const end = Date.now() + ms
  for (;;) {
    const found = await look().catch(() => null)
    if (found) return found
    if (Date.now() > end) throw new Error('waited for ' + what)
    await sleep(200)
  }
}
class Cdp {
  n = 0
  waiting = new Map()
  static async open(address) {
    const one = new Cdp()
    one.ws = new WebSocket(address)
    await new Promise((ok, no) => {
      one.ws.onopen = ok
      one.ws.onerror = () => no(new Error('ws'))
    })
    one.ws.onmessage = ({ data }) => {
      const said = JSON.parse(data)
      if (!said.id) return
      const w = one.waiting.get(said.id)
      one.waiting.delete(said.id)
      said.error ? w?.no(new Error(said.error.message)) : w?.ok(said.result)
    }
    return one
  }
  send(method, params = {}, sessionId) {
    const id = ++this.n
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no })
      this.ws.send(JSON.stringify({ id, method, params, sessionId }))
      setTimeout(() => no(new Error('no answer to ' + method)), 30000)
    })
  }
}
function run(program, args, input) {
  const said = spawnSync(program, args, { encoding: 'utf8', input, timeout: 90000, maxBuffer: 1 << 24 })
  return `${said.stdout ?? ''}${said.stderr ?? ''}${said.error ? String(said.error) : ''}`.trim()
}
const ps = (script) => run('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')])
const osa = (...lines) => run('osascript', ['-'], lines.join('\n'))
function shot(name) {
  const file = join(OUT, `${variant}-${name}.png`)
  if (win)
    ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${file}')`)
  else if (mac) run('screencapture', ['-x', file])
  else run('import', ['-window', 'root', file])
}
const HISTORY = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
foreach ($one in [Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory('${ID}')) { 'history ' + $one.Group + ' ' + $one.Tag + ' ' + $one.Content.GetXml().Length }
$n = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${ID}')
'setting ' + $n.Setting
foreach ($one in $n.GetScheduledToastNotifications()) { 'scheduled ' + $one.Group + ' ' + $one.Tag + ' ' + $one.DeliveryTime }
`
const UIA = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$all = [System.Windows.Automation.Condition]::TrueCondition
foreach ($top in $root.FindAll('Children', $all)) {
  $c = $top.Current
  'top [' + $c.Name + '] ' + $c.ClassName + ' ' + $c.ProcessId + ' ' + $c.BoundingRectangle
  if ($c.Name -match 'notification' -or $c.ClassName -match 'CoreWindow|Toast') {
    foreach ($in in $top.FindAll('Descendants', $all)) { $d = $in.Current; '  in [' + $d.Name + '] ' + $d.ClassName + ' ' + $d.ControlType.ProgrammaticName + ' ' + $d.BoundingRectangle }
  }
}
`
const NC = `
tell application "System Events"
  set out to ""
  repeat with p in {"NotificationCenter", "UserNotificationCenter"}
    if exists process p then
      tell process p
        set out to out & "process " & p & " windows " & (count of windows) & linefeed
        repeat with w in windows
          set out to out & "window " & (name of w as text) & linefeed
          try
            repeat with e in (entire contents of w)
              set d to ""
              try
                set d to description of e
              end try
              set n to ""
              try
                set n to name of e as text
              end try
              set v to ""
              try
                set v to value of e as text
              end try
              set a to ""
              try
                set a to name of actions of e as text
              end try
              set out to out & "  " & (role of e) & " [" & n & "] [" & d & "] [" & v & "] {" & a & "}" & linefeed
            end repeat
          end try
        end repeat
      end tell
    end if
  end repeat
  return out
end tell`
const ENUM = `
import ctypes, ctypes.wintypes as w
u = ctypes.windll.user32
u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
out = []
def each(h, _):
    if u.IsWindowVisible(h):
        c = ctypes.create_unicode_buffer(256); t = ctypes.create_unicode_buffer(256); r = w.RECT()
        u.GetClassNameW(h, c, 256); u.GetWindowTextW(h, t, 256); u.GetWindowRect(h, ctypes.byref(r))
        cloak = ctypes.c_int(0)
        ctypes.windll.dwmapi.DwmGetWindowAttribute(h, 14, ctypes.byref(cloak), 4)
        out.append(f"win [{t.value}] {c.value} {r.left},{r.top},{r.right},{r.bottom} cloaked={cloak.value}")
    return True
u.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_bool, w.HWND, w.LPARAM)(each), 0)
print("\\n".join(out))
`
const TREE = (pattern, act) => `
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace L -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, int e);'
$root = [System.Windows.Automation.AutomationElement]::RootElement
$all = [System.Windows.Automation.Condition]::TrueCondition
foreach ($in in $root.FindAll('Descendants', $all)) {
  $d = $in.Current
  if ($d.Name -and ($d.Name -match '${pattern}')) {
    'el [' + $d.Name + '] ' + $d.ClassName + ' ' + $d.ControlType.ProgrammaticName + ' ' + $d.BoundingRectangle + ' pid=' + $d.ProcessId
    ${act}
  }
}
`
const winKey = (vk) => run('python', ['-c', `import ctypes,time\nu=ctypes.windll.user32\nu.keybd_event(0x5B,0,0,0)\nu.keybd_event(${vk},0,0,0)\ntime.sleep(0.05)\nu.keybd_event(${vk},0,2,0)\nu.keybd_event(0x5B,0,2,0)`])
async function winProbe(show) {
  say('open center', ps(TREE('^Notifications', `$r = $d.BoundingRectangle; if (-not $clicked) { $clicked = 1; [L.U]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 300; [L.U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 60; [L.U]::mouse_event(4, 0, 0, 0, 0); 'clicked' }`)))
  await sleep(3000)
  shot('center-open')
  say('tree center', ps(TREE('.', '')))
  say('dnd toggle', ps(TREE('isturb', `try { $p = $in.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern); 'state ' + $p.Current.ToggleState; $p.Toggle(); 'toggled to ' + $p.Current.ToggleState } catch { 'no toggle: ' + $_ }`)))
  await sleep(1500)
  shot('center-after-dnd')
  run('python', ['-c', 'import ctypes,time\nu=ctypes.windll.user32\nu.keybd_event(0x1B,0,0,0)\nu.keybd_event(0x1B,0,2,0)'])
  await sleep(1500)
  say('show 3', await show(3, 'Lab notice three'))
  for (let i = 0; i < 5; i++) {
    await sleep(700)
    shot('banner-' + i)
  }
  say('tree banner', ps(TREE('Lab notice three|New notification', `$r = $d.BoundingRectangle; if ($d.Name -match 'Lab notice three' -and -not $clicked) { $clicked = 1; [L.U]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 300; [L.U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 60; [L.U]::mouse_event(4, 0, 0, 0, 0); 'clicked' }`)))
}
const windowsNow = () => run('python', ['-c', ENUM])
function look(name) {
  shot(name)
  if (win) say(name, '\n' + ps(HISTORY) + '\n' + windowsNow())
  else if (mac) say(name, '\n' + osa(NC))
  else say(name, '\n' + run('dunstctl', ['history']).slice(0, 3000) + '\n' + run('dunstctl', ['count']))
}
function allow() {
  if (!mac) return
  say('allow', osa(`
tell application "System Events"
  tell process "NotificationCenter"
    set out to ""
    repeat with w in windows
      repeat with e in (entire contents of w)
        try
          if (role of e) is "AXButton" and ((name of e as text) is "Allow" or (description of e as text) is "Allow") then
            click e
            set out to out & "clicked Allow" & linefeed
          end if
        end try
      end repeat
      repeat with e in (entire contents of w)
        try
          if (role of e) is "AXMenuButton" or ((role of e) is "AXButton" and ((name of e as text) is "Options" or (description of e as text) is "Options")) then
            click e
            delay 1
            set out to out & "opened Options" & linefeed
          end if
        end try
      end repeat
    end repeat
    return out
  end tell
end tell`))
  say('after options', osa(NC))
  say('allow2', osa(`
tell application "System Events"
  tell process "NotificationCenter"
    set out to ""
    repeat with w in windows
      repeat with e in (entire contents of w)
        try
          if (name of e as text) is "Allow" then
            click e
            set out to out & "clicked " & (role of e) & linefeed
          end if
        end try
      end repeat
    end repeat
    return out
  end tell
end tell`))
}
function press(words) {
  if (win) {
    say('press', ps(`
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace L -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, int e);'
$root = [System.Windows.Automation.AutomationElement]::RootElement
$all = [System.Windows.Automation.Condition]::TrueCondition
foreach ($in in $root.FindAll('Descendants', $all)) {
  $d = $in.Current
  if ($d.Name -like '*${words}*') {
    $r = $d.BoundingRectangle
    'found [' + $d.Name + '] ' + $d.ClassName + ' ' + $r
    [L.U]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + 12)); Start-Sleep -Milliseconds 300
    [L.U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 60; [L.U]::mouse_event(4, 0, 0, 0, 0)
    break
  }
}`))
  } else if (mac) {
    say('press', osa(`
tell application "System Events"
  tell process "NotificationCenter"
    set out to ""
    repeat with w in windows
      repeat with e in (entire contents of w)
        try
          set d to ""
          try
            set d to description of e as text
          end try
          set v to ""
          try
            set v to value of e as text
          end try
          if (d contains "${words}" or v contains "${words}") and (name of actions of e as text) contains "AXPress" then
            perform action "AXPress" of e
            set out to out & "pressed " & (role of e) & " " & d & linefeed
            exit repeat
          end if
        end try
      end repeat
    end repeat
    return out
  end tell
end tell`))
  } else {
    say('press', run('dunstctl', ['action', '0']))
  }
}


const CENTRE = (words, act) => `
tell application "System Events"
  tell process "NotificationCenter"
    set told to ""
    set holder to missing value
    repeat with shown in windows
      set told to told & "window " & (name of shown as text) & linefeed
      set everything to entire contents of shown
      repeat with k from 1 to count of everything
        set one to item k of everything
        set {r, n, d, v, a, t} to {"", "", "", "", "", ""}
        try
          set r to (role of one) as text
        end try
        try
          set n to (name of one) as text
        end try
        try
          set d to (description of one) as text
        end try
        try
          set v to (value of one) as text
        end try
        try
          set t to (title of one) as text
        end try
        try
          set a to (name of actions of one) as text
        end try
        if r is "" then
          try
            set r to (value of attribute "AXRole" of one) as text
          end try
          try
            set d to (value of attribute "AXDescription" of one) as text
          end try
        end if
        set said to r & " | " & n & " | " & d & " | " & v & " | " & t & " | " & a
        if a contains "AXPress" and r is "AXGroup" then set holder to one
        if "${act}" is "choice" and a contains "Name:${words}" & linefeed then
          repeat with each in (actions of one)
            if (name of each as text) starts with "Name:${words}" & linefeed then
              perform each
              return "did choice " & (name of each as text)
            end if
          end repeat
        end if
        if "${act}" is "group" and said contains "${words}" then
          perform action "AXPress" of holder
          return "did group for " & said
        end if
        set told to told & said & linefeed
      end repeat
    end repeat
    return told
  end tell
end tell`
const child = spawn(shell, ['--remote-debugging-port=0'], { env: { ...process.env, ORDEN_USAGE: 'off', ORDEN_ELECTRON_TRACE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })
const log = []
for (const s of [child.stdout, child.stderr]) s.on('data', (c) => log.push(c.toString()))
try {
  const address = await until('devtools', 60000, async () => /DevTools listening on (ws:\S+)/.exec(log.join(''))?.[1])
  const cdp = await until('ws', 30000, () => Cdp.open(address))
  const target = await until('page', 90000, async () => (await cdp.send('Target.getTargets')).targetInfos.find((t) => t.type === 'page' && t.url.startsWith('tauri://localhost') && !t.url.includes('quick-add')))
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true })
  const page = async (code) => {
    const said = await cdp.send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true }, sessionId)
    if (said.exceptionDetails) throw new Error(said.exceptionDetails.exception?.description ?? said.exceptionDetails.text)
    return said.result.value
  }
  await until('app', 90000, () => page(`return !!window.__TAURI_INTERNALS__ && document.querySelectorAll('button').length > 0`))
  await sleep(3000)
  await page(`window.__got = []; const t = window.__TAURI_INTERNALS__; await t.invoke('plugin:event|listen', { event: 'orden://notice', target: { kind: 'Any' }, handler: t.transformCallback((e) => window.__got.push(e.payload)) }); return true`)
  const show = (n) => page(`try { return { ok: await window.__TAURI_INTERNALS__.invoke('notice_show', { notice: { id: '00ff00ff00ff000${n}', tag: 'lab', title: 'Lab notice ${n}', body: 'Body ${n}', from: '', silent: true, reply: null } }) } } catch (error) { return { error: String(error) } }`)
  say('show 1', await show(1))
  await sleep(5000)
  shot('asked')
  say('dump 1', osa(CENTRE('', '')))
  say('ui', osa('tell application "System Events" to tell process "NotificationCenter" to get properties of every UI element of every UI element of every UI element of window 1'))
  say('allow', osa(CENTRE('Allow', 'choice')))
  await sleep(2000)
  shot('allowed')
  say('dump after allow', osa(CENTRE('', '')))
  for (const n of [2, 3]) {
    say('show ' + n, await show(n))
    for (let i = 0; i < 6; i++) {
      await sleep(1000)
      shot(`n${n}-${i}`)
    }
    const dump = osa(CENTRE('', ''))
    say('dump ' + n, dump.split('\n').filter((l) => /Lab|Orden/.test(l)).join(' / '))
    say('press ' + n, osa(CENTRE('Lab notice ' + n, 'group')).slice(0, 200))
    await sleep(8000)
  }
  say('logs', run('log', ['show', '--last', '3m', '--style', 'compact', '--predicate', 'process == "usernoted" OR process == "orden-core"']).split('\n').filter((l) => /orden|Orden|notice\.|00ff/.test(l) && !/appintents|linkd|CoreAnalytics/.test(l)).slice(-60).join('\n'))
  say('got', await page(`return window.__got`))
  const at = (Math.floor(Date.now() / 60000) + 2) * 60000
  say('remind', await page(`try { return { ok: await window.__TAURI_INTERNALS__.invoke('reminders_set', { reminders: [{ id: '00ff00ff00ff00f1', at: ${at}, title: 'Lab reminder', body: 'It rings', space: 'S', path: 'Plan.md', hash: 'h', line: 1 }], words: { done: 'Done', snooze: 'Snooze', minutes: '15 min', hour: '1 h', tomorrow: 'Tomorrow' } }) } } catch (error) { return { error: String(error) } }`))
  await sleep(Math.max(0, at - Date.now()))
  for (let i = 0; i < 30; i++) {
    await sleep(1000)
    const dump = osa(CENTRE('', ''))
    if (dump.includes('Lab reminder')) { say('rang', i, dump.split('\n').filter((l) => l.includes('Lab reminder') || l.includes('Name:')).join(' / ')); shot('rang'); break }
  }
  say('press reminder', osa(CENTRE('Lab reminder', 'group')))
  await sleep(3000)
} catch (error) {
  say('error', String(error?.stack ?? error))
}
say('log tail', log.join('').slice(-3000))
child.kill('SIGKILL')
run('pkill', ['-9', '-f', 'orden-core'])
await sleep(1000)
process.exit(0)
