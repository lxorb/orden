# Branches

- Changes land on `unstable`. Pull requests target it.
- Nothing goes onto `main` directly: no pushes and no merges. `main` only moves from `unstable` when the owner promotes it.

# Code comments and documentation

- The code documents itself.
- No comments in code: no line, block or doc comments, in any language or file (TypeScript, Svelte, Rust, CSS, scripts, config), and none added when editing existing code. Say what code does through names and structure. The `orden/no-comments` lint rule enforces this.
- No documentation files: no `docs/` folder, no Markdown notes, no design specs or plans.
- Do not touch `README.md`.

# How Orden is built

Orden is built so that a fault is unusual. A change is judged by whether it makes a kind of fault impossible, not by whether one case now works.

## State

- Every piece of state has one owner: one module, and inside it one place.
- Inside one process there are no copies. Derive from the owner (`$derived`, a getter, a function of it). Never write state from an `$effect` or a subscription to keep it in step with other state.
- A copy outside the owner's process is a read-only view that carries the owner's version it was built from. It is replaced from the owner, never edited in place and never sent back as the truth.
- Messages between processes and over the network arrive late, twice and out of order. The design is right for every order, not for the usual one.
- Anything with a lifecycle (a web tab, a terminal, a pane, a synced item, a connection) has one file that exports its state type and one function that takes a state and an event and returns the next state. The type cannot hold an illegal state. The state is only ever replaced by what that function returns.
- On a state that cannot be, do not carry on and do not patch around it: report it to the crash reports and rebuild the view from its owner. Never rebuild by dropping what a person made. An owner of such data that finds itself broken stops and keeps what it has.

## Time

- Time never makes code correct. Nothing deferred stands in for "ready": wait for the event or the state.
- Every deferral counts: `setTimeout`, `setInterval`, `requestAnimationFrame`, `queueMicrotask`, a loop of awaited ticks, polling, a sleep. One whose firing earlier or later would change the result, and not only what a person sees, is not allowed.
- Deferrals are for what a person sees: a debounce, an animation, a clock, a reminder.
- A retry is allowed only against the world outside Orden (the network, the disk, the system), and only in the one module that owns that connection.
- Tests and end-to-end drives wait for a state, never for a time. The allowed waits are `vi.waitFor` on a state, `settle`, `elapse` and `idle` from `apps/desktop/test/effects/settle`, and in drives `until` from `scripts/native_app.py`. A fake clock is how a test checks a deferral that is allowed.

## Modules

- A module is explained by its contract test. The top-level `describe` titles are its sentences: what it does, what it owns, what it never does. Each guarantee is one test under them, named as the guarantee. In a Rust crate these are the test names of `tests/contract.rs`.
- If a sentence needs "except when", change the design.
- The simplest code that keeps the guarantees wins: fewer cases, fewer flags, fewer lines.
- Before adding code, look for what already does it. Before adding a case, look for the rule that makes the case unnecessary.
- No new feature goes into a module until its contract test says what it owns and every promise it makes is a test there.

## UI

- UI is put together from the ui-kit and the theme tokens only. A feature defines no control, no control styles, and no hover, focus, pressed or disabled behaviour of its own. What is missing is added to the kit.
- The `kit-ratchet` baseline only shrinks. A change to a file that has counts in the baseline adds none. Growing it falls under "No way around".

## Fixes

- A fix is a commit that cures a fault, whatever else it does. Its subject starts with `fix:`, and the reviewer refuses a cure labelled otherwise. A cure and a feature are separate commits. Its message names the invariant that was broken and where it is held now, as the last two lines of the body before any trailers: `Invariant: ...` and `Held by: ...`.
- A fix that adds a flag, a special case, a deferral or a retry says in its message why this fault could not be made impossible. The reviewer refuses a reason that is not specific to this fault.
- A fix adds no more lines outside tests than it removes, unless its message says why. The reviewer refuses that reason too if it is not specific.
- Find every place with the same fault and cure them where one change reaches all of them.

## Tests

- A test protects a guarantee and its name says which. A test that protects none is deleted.
- Tests reach a module through its api, never its internals.
- A new test is shown to fail when its guarantee is broken: the commit message says how it was broken (the fix reverted, or the line that holds it removed) and what failed.
- One test that tries many orders and inputs against a rule is worth more than many tests of single examples.
- A red check is read to its cause before anything else. Never rerun until green.
- A test that fails without a fault in the app is a bug in the test. Before it is changed, the commit names the cause and shows the app was right. Fixing it never weakens what it checks: no raised timeout, tolerance or wait, no skip, no looser assertion. The only way to weaken a check is "No way around".
- A deleted test names the test that still holds its guarantee, or says that it held none. A red test is deleted only after its cause is named as for any red check, and deleting it counts as weakening.

## No way around

- No new directive that silences a check: `eslint-disable` in any form, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `svelte-ignore`, `prettier-ignore`, `@vite-ignore`, and in Rust `#[allow]` or `#[expect]` in any form.
- No new skip, todo, ignore or expected failure of a test, in any form, and no raised timeout, tolerance or wait in one.
- No change to a lint, test, knip, ratchet or guard configuration that exempts a file or loosens a check, and no grown baseline or `pending` entry in a `module.json`.
- Where one of these is truly needed, the commit message says why and two reviewers accept it.

## Review

- Nothing lands without review by an agent or person that did not write the change and was not given the author's reasoning. Every change has an issue in lxorb/orden-issues, and the verdict is a comment there.
- The reviewer reads the change against these rules and the contract tests of the modules it touches, tries to break it, and may refuse it for complexity alone.
- Two reviewers read a change to `services/sync`, `packages/sync-core`, `apps/desktop/src/lib/sync-client` or `apps/desktop/src-tauri`, and a change to any module that writes what a person made to disk or to the account.
