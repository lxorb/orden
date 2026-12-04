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
for (const mode of ['plain', 'app', 'loop']) {
  const child = spawn(exe, [mode], { stdio: ['ignore', 'pipe', 'pipe'] })
  const log = []
  child.stdout.on('data', (c) => log.push(c.toString()))
  child.stderr.on('data', (c) => log.push(c.toString()))
  for (let i = 0; i < 20; i++) {
    await sleep(1000)
    if (mode === 'plain') { const a = act('Allow', 'choice'); if (a.startsWith('did')) { console.log('allow', a.split('\n')[0]); await sleep(2000) } }
    const p = act(`Click probe ${mode}`, 'group')
    if (p.startsWith('pressed')) { console.log(mode, p); break }
  }
  await sleep(4000)
  spawnSync('screencapture', ['-x', `${process.env.RUNNER_TEMP}/labout/click-${mode}.png`])
  console.log('[click]', mode, JSON.stringify(log.join('')))
  child.kill('SIGKILL')
  osa('tell application "System Events" to tell process "CoreServicesUIAgent" to try\nclick button 1 of window 1\nend try')
}
