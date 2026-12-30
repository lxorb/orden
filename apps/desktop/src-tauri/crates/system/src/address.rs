use tauri::Url;

const HANDED: [&str; 4] = ["http", "https", "mailto", "tel"];
fn handed(address: &str) -> Result<Url, String> {
    let url = Url::parse(address).map_err(|why| format!("{address} is no address: {why}"))?;
    if HANDED.contains(&url.scheme()) {
        Ok(url)
    } else {
        Err(format!("Orden hands no {} address to the system", url.scheme()))
    }
}
#[tauri::command]
pub async fn open_address(address: String) -> Result<(), String> {
    let url = handed(&address)?;
    orden_base::lane::off_the_runtime(move || orden_base::outside::open(url.as_str()))
        .await
        .map_err(|why| format!("{address} could not be opened: {why}"))
}
#[tauri::command]
pub async fn show_in_folder(path: String) -> Result<(), String> {
    orden_base::lane::off_the_runtime(move || orden_base::outside::show(path)).await
}
#[cfg(test)]
mod tests {
    use super::handed;

    #[test]
    fn only_a_web_mail_or_phone_address_is_handed_to_the_system() {
        for one in
            ["https://example.com/a", "http://example.com", "mailto:a@example.com", "tel:+41"]
        {
            assert!(handed(one).is_ok(), "{one}");
        }
        for one in ["file:///etc/passwd", "javascript:alert(1)", "orden://note", "not an address"] {
            assert!(handed(one).is_err(), "{one}");
        }
    }
}
