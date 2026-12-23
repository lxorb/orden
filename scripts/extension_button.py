from native_app import App, press

ESCAPE = "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true"
def pressed(app: App, extension: str) -> None:
    button = f"button[data-extension='{extension}']"
    on = f"!!document.querySelector(\"{button}.is-on\")"
    app.eval(ESCAPE)
    if app.until(f"!{on}", 5) is not True:
        raise SystemExit(f"Escape left the popup of {extension} open")
    press(app, button, on, 30)
def list_opened(app: App) -> None:
    on = "!!document.querySelector('[role=dialog][aria-label=Extensions]')"
    if app.eval(on) is not True:
        press(app, "[data-opens=extensions]", on, 30)
