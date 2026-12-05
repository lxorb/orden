import { spawn, spawnSync } from 'node:child_process'
const exe = process.argv[2]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const osa = (script) => { const r = spawnSync('osascript', ['-'], { input: script, encoding: 'utf8' }); return (r.stdout + r.stderr).trim() }
const act = (words, kind) => osa(`
tell application "System Events"
  tell process "NotificationCenter"
    set holder to missing value
    repeat with shown in windows
      set everything to entire contents of shown
      repeat with k from 1 to count of everything
        set one to item k of everything
        set {r, n, a} to {"", "", ""}
        try
          set r to (role of one) as text
        end try
        try
          set n to (name of one) as text
        end try
        try
          set a to (name of actions of one) as text
        end try
        if a contains "AXPress" and r is "AXGroup" then set holder to one
        if "${kind}" is "choice" and a contains ("Name:${words}" & linefeed) then
          repeat with each in (actions of one)
            set chosen to (name of each as text)
            if chosen starts with ("Name:${words}" & linefeed) then
              perform each
              return "did " & chosen
            end if
          end repeat
        end if
        if "${kind}" is "group" and n contains "${words}" and holder is not missing value then
          perform action "AXPress" of holder
          return "pressed " & n
        end if
      end repeat
    end repeat
    return "none"
  end tell
end tell`)
const dialog = () => osa('tell application "System Events" to get name of every window of process "CoreServicesUIAgent"')
{
  const child = spawn(exe, ['askdies'], { stdio: 'ignore' })
  await new Promise((r) => child.on('exit', r))
  console.log('askdies exited'); await sleep(3000)
  spawnSync('screencapture', ['-x', `${process.env.RUNNER_TEMP}/labout/askdies.png`])
  let a = 'none'
  for (let i = 0; i < 15 && !a.startsWith('did'); i++) { await sleep(700); a = act('Allow', 'choice') }
  console.log('[askdies allow]', a.split('\n')[0])
  await sleep(3000)
  console.log('[askdies banner]', act('Click probe askdies', 'none'))
  const st = spawnSync(exe, ['status'], { encoding: 'utf8' })
}
for (const [mode, hold] of [['posta', 'hold'], ['postb', 'holdun']]) {
  const holder = spawn(exe, [hold], { stdio: 'ignore' })
  await sleep(1500)
  const child = spawn(exe, [mode], { stdio: 'ignore' })
  let pressed = false
  for (let i = 0; i < 20 && !pressed; i++) {
    await sleep(700)
    const a = act('Allow', 'choice'); if (a.startsWith('did')) { console.log('allow', a.split('\n')[0]) }
    const p = act(`Click probe ${mode}`, 'group')
    if (p.startsWith('pressed')) { console.log(mode, p); pressed = true }
  }
  await sleep(8000)
  spawnSync('screencapture', ['-x', `${process.env.RUNNER_TEMP}/labout/click-${mode}.png`])
  console.log('[dialog]', mode, dialog())
  console.log('[procs]', mode, spawnSync('pgrep', ['-lf', 'click'], { encoding: 'utf8' }).stdout.replace(/\n/g, ' | '))
  child.kill('SIGKILL')
  holder.kill('SIGKILL')
  osa('tell application "System Events" to tell process "CoreServicesUIAgent" to try\nclick button 1 of window 1\nend try')
  await sleep(24000)
}
console.log('[log]\n' + spawnSync('cat', ['/tmp/clicklog'], { encoding: 'utf8' }).stdout)
