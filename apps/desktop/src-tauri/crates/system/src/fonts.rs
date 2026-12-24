use std::collections::BTreeMap;

use serde::Serialize;

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct Family {
    name: String,
    mono: bool,
}
#[tauri::command]
pub async fn font_families() -> Vec<Family> {
    orden_base::lane::off_the_runtime(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        families(db.faces().map(|face| {
            let name = face.families.first().map(|(name, _)| name.clone()).unwrap_or_default();
            (name, face.monospaced)
        }))
    })
    .await
}
fn families(faces: impl Iterator<Item = (String, bool)>) -> Vec<Family> {
    let mut found: BTreeMap<String, (String, bool)> = BTreeMap::new();
    for (name, mono) in faces {
        let name = name.trim().to_owned();
        if name.is_empty() || name.starts_with('.') {
            continue;
        }
        let entry = found.entry(name.to_lowercase()).or_insert((name, false));
        entry.1 |= mono;
    }
    found.into_values().map(|(name, mono)| Family { name, mono }).collect()
}
#[cfg(test)]
mod tests {
    use super::families;

    #[test]
    fn each_family_is_one_row_and_a_hidden_or_nameless_face_is_none() {
        let faces = [
            ("Noto Sans", false),
            ("Noto Sans", false),
            ("noto sans", false),
            ("DejaVu Sans Mono", false),
            ("DejaVu Sans Mono", true),
            (".SF NS", false),
            ("", true),
            ("  ", false),
        ];
        let rows = families(faces.into_iter().map(|(name, mono)| (name.to_owned(), mono)));
        let rows: Vec<_> = rows.iter().map(|one| (one.name.as_str(), one.mono)).collect();
        assert_eq!(rows, [("DejaVu Sans Mono", true), ("Noto Sans", false)]);
    }
}
