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

- `start` tells who it is, then sends `arrive` for every page the window already holds. `first` is true only in the first window, which opens the starting tabs.
- `toWindow(id, null)` moves a page to a new window. The old window hears `depart`, the new one `arrive`. False when the page cannot move without loading again.
- `patches` names every thing the shell does beyond putting the page in the element, one plain sentence each. Its length is the shell's mark.
- `samples` is the address the samples are served from, with a slash at the end.
- `check` is the environment variable `LAB_CHECK` as given, or null.
- What a shell cannot do, it leaves out, and says so in its report.
