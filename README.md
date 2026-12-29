# Web Lab

One small interface, several ways to put web pages into it. Every shell in `lab/shells/` builds the same `lab/ui/` and differs only in how a page gets into its element.

## What a shell writes

`lab/shells/<name>/host.ts` exports `host: Host` (the contract is `lab/ui/host.ts`). `node ui/build.mjs <name>` bundles it with the interface into `lab/shells/<name>/dist/ui/`. The shell opens `dist/ui/index.html` and serves `dist/ui/samples/` over `http://127.0.0.1:<any port>/`, the interface best from another origin (`http://localhost:<port>/` or a scheme of its own). The server answers range requests.

## What the interface promises

- `mount(id, element)` is called once per page and window. The element is empty, stays where it is in the document until `close` or `depart`, and has only one page. A tab moved to another pane keeps its element; only the element's place changes.
- The page is visible exactly when `element.checkVisibility({ visibilityProperty: true })` says so.
- The page is the size of the element's `clientWidth` and `clientHeight`. A transform on a parent scales and moves it and does not resize it: that is the overview. The parent clips it to round corners.
- With `inert` on the element or a parent, the page takes no input and stays live.
- Everything that lies over pages is in `#layers`, each part marked `data-layer`. Nothing in `#layers` means nothing over a page.
- Behind the element only its own background, its card's and the body's are painted.
- `claim(keys)` names the presses that belong to the interface while a page has the focus; the shell sends them back as `key` and the page never sees them. `mod` is Command on macOS and Control elsewhere.
- Focus follows the document: a control of the interface that gets the focus takes it from the page, and `act(id, { do: 'focus' })` gives it to the page.

## What a shell answers

- `name` is what a person reads: a letter and a few words, such as "C. Electron". The download is one zip per shell and system that runs after unpacking, with the same name.
- `start` tells who it is, then sends `arrive` for every page the window already holds. `first` is true only in the first window, which opens the starting tabs.
- `toWindow(id, null)` moves a page to a new window. The old window hears `depart`, the new one `arrive`. False when the page cannot move without loading again.
- A window that is not the first closes itself with `window.close()` when its last tab has moved away.
- `patches` names every thing the shell does beyond putting the page in the element, one plain sentence each. Its length is the shell's mark.
- `samples` is the address the samples are served from, with a slash at the end.
- `check` is the environment variable `LAB_CHECK` as given, or null.
- What a shell cannot do, it leaves out, and says so in its report.

## The check

`python check/run.py --out <folder> -- <program> <words>` starts a shell with `LAB_CHECK` set, drives it with the real pointer and keyboard and judges films of the screen. In the check a page is one flat colour inside a ring the interface draws, so a page that lags, leaves its place, goes blank or stands still is seen in the frame where it does. The same is done with a note, which is the interface's own content: that is the measure to reach.

In a workflow, after the shell is built:

```yaml
- uses: ./lab/check
  with:
    name: electron-windows
    command: shells/electron/dist/app/lab.exe
    size: '112'
```

The command runs in `lab/`. `also: 'com.apple.WebKit'` counts helper processes that are not children of the program, `wayland: 'true'` runs on Wayland with `LAB_WAYLAND=1`. The report and its pictures are the artifact `report-<name>`. `python check/table.py <folder>` puts all reports side by side.
