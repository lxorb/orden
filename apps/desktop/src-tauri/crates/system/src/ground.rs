use tauri::utils::config::Color;
use tauri::{AppHandle, Manager};

use orden_base::kept::Word;
use orden_base::paths::config_dir;
use orden_base::Held as _;

static GROUND: Word = Word::new("ground.txt");
const MOST: usize = 64;
static WORN: std::sync::Mutex<Option<Color>> = std::sync::Mutex::new(None);
pub fn worn() -> Option<Color> {
    *WORN.held()
}
fn wear(ground: Option<Color>) -> Option<Color> {
    if ground.is_some() {
        *WORN.held() = ground;
    }
    ground
}
#[tauri::command(async)]
pub fn remember_ground(
    app: AppHandle,
    colour: String,
    paint: Option<String>,
) -> Result<(), String> {
    let paint = paint.unwrap_or_default();
    if [&colour, &paint].iter().any(|one| one.len() > MOST || one.contains('\n')) {
        return Err("that is not a colour".into());
    }
    let said = format!("{colour}\n{paint}");
    GROUND.keep(&config_dir(&app)?, &said)?;
    if let Some(ground) = wear(painted(&said)) {
        for window in app.windows().into_values() {
            let _ = window.set_background_color(Some(ground));
        }
    }
    Ok(())
}
pub fn remembered(app: &AppHandle) -> Option<Color> {
    wear(painted(&GROUND.read(&config_dir(app).ok()?).ok()??))
}
fn painted(said: &str) -> Option<Color> {
    let mut lines = said.lines().map(str::trim);
    let ground = lines.next().unwrap_or_default();
    colour_of(ground).or_else(|| colour_of(lines.next().unwrap_or_default()))
}
fn colour_of(said: &str) -> Option<Color> {
    let inside =
        said.strip_prefix("rgba(").or_else(|| said.strip_prefix("rgb("))?.strip_suffix(')')?;
    let parts: Vec<&str> = inside.split(',').map(str::trim).collect();
    let (colour, alpha) = match parts[..] {
        [red, green, blue] => ([red, green, blue], "1"),
        [red, green, blue, alpha] => ([red, green, blue], alpha),
        _ => return None,
    };
    let [red, green, blue] = colour.map(|one| one.parse::<u8>().ok());
    let solid = alpha.parse::<f32>().is_ok_and(|one| one >= 1.0);
    solid.then_some(Color(red?, green?, blue?, 255))
}
#[cfg(test)]
mod tests {
    use super::{colour_of, painted};
    use tauri::utils::config::Color;

    #[test]
    fn a_resolved_colour_is_the_colour_it_says() {
        assert_eq!(colour_of("rgb(14, 16, 19)"), Some(Color(14, 16, 19, 255)));
        assert_eq!(colour_of("rgb(251,252,253)"), Some(Color(251, 252, 253, 255)));
        assert_eq!(colour_of("rgba(14, 16, 19, 1)"), Some(Color(14, 16, 19, 255)));
    }
    #[test]
    fn a_window_is_painted_its_ground_or_the_colour_beneath_a_ground_seen_through() {
        assert_eq!(painted("rgb(14, 16, 19)"), Some(Color(14, 16, 19, 255)));
        assert_eq!(painted("rgb(14, 16, 19)\nrgb(1, 2, 3)"), Some(Color(14, 16, 19, 255)));
        assert_eq!(painted("rgba(0, 0, 0, 0)\nrgb(35, 41, 50)"), Some(Color(35, 41, 50, 255)));
        assert_eq!(painted("rgba(0, 0, 0, 0)\n"), None);
        assert_eq!(painted(""), None);
    }
    #[test]
    fn what_is_seen_through_or_is_no_colour_is_no_ground() {
        for said in [
            "",
            "rgba(0, 0, 0, 0)",
            "rgba(14, 16, 19, 0.5)",
            "transparent",
            "rgb(",
            "rgb(14, 16)",
            "rgb(14, 16, 19",
            "rgb(14, 16, 19, 1, 1)",
            "rgb(300, 16, 19)",
            "rgb(-1, 16, 19)",
            "#0e1013",
            "var(--bg)",
            "rgb(a, b, c)",
        ] {
            assert_eq!(colour_of(said), None, "{said}");
        }
    }
}
