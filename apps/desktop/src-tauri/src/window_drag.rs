use tauri_runtime::ResizeDirection;

type Edge = (&'static str, u32, ResizeDirection);

const EDGES: [Edge; 8] = [
    ("nw", 0, ResizeDirection::NorthWest),
    ("n", 1, ResizeDirection::North),
    ("ne", 2, ResizeDirection::NorthEast),
    ("e", 3, ResizeDirection::East),
    ("se", 4, ResizeDirection::SouthEast),
    ("s", 5, ResizeDirection::South),
    ("sw", 6, ResizeDirection::SouthWest),
    ("w", 7, ResizeDirection::West),
];
#[cfg(target_os = "linux")]
const MOVE: u32 = 8;
pub const SCRIPT: &str = include_str!("window_drag.js");
#[tauri::command]
pub async fn window_move_resize(
    webview: tauri::Webview,
    edge: Option<String>,
    at: Option<Pressed>,
) -> Result<(), String> {
    use tauri::Manager as _;

    orden_base::lane::off_the_runtime(move || -> Result<(), String> {
        let edge = edge
            .map(|named| {
                let found = EDGES.iter().find(|(one, _, _)| *one == named);
                found.ok_or_else(|| format!("{named} is not an edge"))
            })
            .transpose()?;
        let window = webview.window();
        if edge.is_some()
            && (window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false))
        {
            return Ok(());
        }
        let done = begin(&window, edge, at.map(|at| (at.x, at.y)));
        let (level, said) = match &done {
            Ok(said) => ("info", format!("window: {said}")),
            Err(error) => ("error", format!("window: no move or resize ({error})")),
        };
        orden_base::logs::say(webview.app_handle(), level, &said);
        done.map(|_| ())
    })
    .await
}
#[cfg(target_os = "linux")]
fn begin(
    window: &tauri::Window<orden_base::Engine>,
    edge: Option<&Edge>,
    at: Option<(i32, i32)>,
) -> Result<String, String> {
    let id = orden_web::host::window_id(window).ok_or("the window has no native window to move")?;
    orden_web::host::move_resize(id, edge.map_or(MOVE, |(_, code, _)| *code), at)
}
#[cfg(not(target_os = "linux"))]
fn begin(
    window: &tauri::Window<orden_base::Engine>,
    edge: Option<&Edge>,
    _at: Option<(i32, i32)>,
) -> Result<String, String> {
    match edge {
        None => window.start_dragging(),
        Some((_, _, direction)) => window.start_resize_dragging(*direction),
    }
    .map_err(|error| error.to_string())?;
    let what = edge.map_or("a move", |(named, _, _)| *named);
    Ok(format!("{what}, begun by the runtime"))
}
#[tauri::command(async)]
pub fn window_frame(webview: tauri::Webview) -> Result<(), String> {
    let window = webview.window();
    if !cfg!(target_os = "linux") || !window.is_resizable().unwrap_or(false) {
        return Ok(());
    }
    let id =
        orden_web::host::window_id(&window).ok_or("the window has no native window to frame")?;
    orden_web::host::bare(id);
    orden_web::host::frame(id, window.scale_factor().unwrap_or(1.0))
}
#[derive(Clone, Copy, Debug, serde::Deserialize)]
pub struct Pressed {
    x: i32,
    y: i32,
}
