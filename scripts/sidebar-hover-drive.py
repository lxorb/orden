import argparse
import pathlib
from typing import Any
from native_app import Driven, Hand, run, to_screen, waited

ROWS = """return [...document.querySelectorAll('aside [data-panel] .orden-row:not(.is-on)')].filter((one) => one.getBoundingClientRect().height > 0 && one.innerText.trim()).slice(0, 4).map((one) => { const b = one.getBoundingClientRect(); return { text: one.innerText.trim().slice(0, 24), x: b.x, y: b.y, h: b.height } })"""
def at(x: float, y: float) -> str:
    return f"return (() => {{ const e = document.elementFromPoint({x}, {y}); const r = e && e.closest('.orden-row'); return r ? {{ bg: getComputedStyle(r).backgroundColor, hover: r.matches(':hover') }} : null }})()"
def rests(row: Any) -> Any:
    return row if isinstance(row, dict) and not row.get("hover", True) else None
def lit(row: Any, before: Any) -> Any:
    return row if isinstance(row, dict) and row.get("hover") and before and row["bg"] != before["bg"] else None
def walk(app: Driven, _: argparse.Namespace) -> None:
    notes = pathlib.Path(app.env["ORDEN_SPACES_DIR"]) / "Notes"
    notes.mkdir()
    for name in ("Alpha", "Beta", "Gamma"):
        (notes / f"{name}.md").write_text(f"# {name}\n\nWords.\n", encoding="utf-8")
    app.start()
    app.eval(
        "const app = window.ordenApp; const kinds = app.hiddenKinds;"
        " kinds.hidden = [...new Set([...kinds.hidden, 'experimental', 'experimental-chats'])];"
        " app.account.user = { id: 'u1', email: 'wren@example.com', name: 'Wren' }; app.account.token = 'drive';"
        " localStorage.setItem('orden:space-chats', JSON.stringify({ [orden.workspace.activeSpace.root]: true }));"
        " dispatchEvent(new StorageEvent('storage', { key: 'orden:space-chats' })); return true"
    )
    app.front()
    hand, spot = Hand(), to_screen(app)
    for panel in ("tree", "chats"):
        app.eval(f"orden.workspace.showPanel('{panel}'); return true")
        rows = waited(lambda: app.eval(ROWS) or None, 20) or []
        print(f"{panel}: rows {[one['text'] for one in rows]}", flush=True)
        if not rows:
            app.wrong.append(f"the {panel} panel showed no row")
        for row in rows:
            x, y = row["x"] + 40, row["y"] + row["h"] / 2
            hand.move(*spot(900, 500))
            before = waited(lambda: rests(app.eval(at(x, y))), 5)
            hand.move(*spot(x, y))
            after = waited(lambda: lit(app.eval(at(x, y)), before), 5) or app.eval(at(x, y))
            print(f"{panel} {row['text']!r}: {before} -> {after}", flush=True)
            if not lit(after, before):
                app.wrong.append(f"the {panel} row {row['text']!r} did not light under the pointer")
if __name__ == "__main__":
    run(walk)
