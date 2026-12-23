pub fn script() -> String {
    [("__ORDEN_REGION__", tag(&given())), ("__ORDEN_LANGUAGE__", spoken())]
        .into_iter()
        .filter_map(|(name, told)| Some(format!("window.{name} = '{}'\n", told?)))
        .collect()
}
fn language(name: &str) -> Option<String> {
    let mut parts = name.split(['.', '@']).next()?.split(['_', '-']).peekable();
    let language = parts.next()?;
    if !matches!(language.len(), 2 | 3) || !language.bytes().all(|one| one.is_ascii_alphabetic()) {
        return None;
    }
    let mut said = language.to_lowercase();
    let script =
        parts.next_if(|one| one.len() == 4 && one.bytes().all(|one| one.is_ascii_alphabetic()));
    if let Some((first, rest)) = script.and_then(|one| one.split_at_checked(1)) {
        said = format!("{said}-{}{}", first.to_uppercase(), rest.to_lowercase());
    }
    if let Some(country) = parts.next_if(|one| is_country(one)) {
        said = format!("{said}-{}", country.to_uppercase());
    }
    Some(said)
}
fn tag(name: &str) -> Option<String> {
    let (id, keywords) = name.split_once('@').unwrap_or((name, ""));
    let mut parts = id.split('.').next()?.split(['_', '-']);
    let language = parts.next()?;
    if !matches!(language.len(), 2 | 3) || !language.bytes().all(|one| one.is_ascii_alphabetic()) {
        return None;
    }
    let chosen = keywords
        .split(';')
        .find_map(|one| one.strip_prefix("rg="))
        .and_then(|one| one.get(..2))
        .filter(|one| is_country(one));
    Some(match chosen.or_else(|| parts.find(|one| is_country(one))) {
        Some(country) => format!("{}-{}", language.to_lowercase(), country.to_uppercase()),
        None => language.to_lowercase(),
    })
}
fn is_country(part: &str) -> bool {
    match part.len() {
        2 => part.bytes().all(|one| one.is_ascii_alphabetic()),
        3 => part.bytes().all(|one| one.is_ascii_digit()),
        _ => false,
    }
}
#[cfg(target_os = "macos")]
fn given() -> String {
    objc2_foundation::NSLocale::currentLocale().localeIdentifier().to_string()
}
#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
fn given() -> String {
    let mut name = [0u16; 85];
    let written = unsafe { windows::Win32::Globalization::GetUserDefaultLocaleName(&mut name) };
    let end = usize::try_from(written).unwrap_or(0).saturating_sub(1);
    String::from_utf16_lossy(name.get(..end).unwrap_or_default())
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn given() -> String {
    named(|name| std::env::var(name).ok()).unwrap_or_default()
}
#[cfg(target_os = "macos")]
fn spoken() -> Option<String> {
    language(&objc2_foundation::NSLocale::preferredLanguages().firstObject()?.to_string())
}
#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
fn spoken() -> Option<String> {
    use windows::Win32::Globalization::{GetUserDefaultUILanguage, LCIDToLocaleName};
    let mut name = [0u16; 85];
    let written = unsafe {
        LCIDToLocaleName(u32::from(GetUserDefaultUILanguage()), Some(name.as_mut_slice()), 0)
    };
    let end = usize::try_from(written).unwrap_or(0).saturating_sub(1);
    language(&String::from_utf16_lossy(name.get(..end).unwrap_or_default()))
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn spoken() -> Option<String> {
    spoken_in(|name| std::env::var(name).ok())
}
#[cfg(any(test, not(any(target_os = "macos", target_os = "windows"))))]
fn spoken_in(of: impl Fn(&str) -> Option<String>) -> Option<String> {
    let set = |name: &str| of(name).filter(|one| !one.is_empty());
    let own = language(&["LC_ALL", "LC_MESSAGES", "LANG"].into_iter().find_map(set)?)?;
    Some(set("LANGUAGE").and_then(|list| list.split(':').find_map(language)).unwrap_or(own))
}
#[cfg(any(test, not(any(target_os = "macos", target_os = "windows"))))]
fn named(of: impl Fn(&str) -> Option<String>) -> Option<String> {
    ["LC_ALL", "LC_TIME", "LANG"]
        .into_iter()
        .find_map(|name| of(name).filter(|one| !one.is_empty()))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_system_locale_is_read_as_its_language_and_country() {
        for (name, read) in [
            ("de_CH.UTF-8", Some("de-CH")),
            ("de_DE@euro", Some("de-DE")),
            ("en_US@rg=chzzzz", Some("en-CH")),
            ("en_US@calendar=gregorian;rg=dezzzz", Some("en-DE")),
            ("zh-Hant-TW", Some("zh-TW")),
            ("es_419", Some("es-419")),
            ("es-ES_tradnl", Some("es-ES")),
            ("fr", Some("fr")),
            ("C.UTF-8", None),
            ("POSIX", None),
            ("", None),
            ("en'-alert(1)", None),
            ("e'_US", None),
        ] {
            assert_eq!(tag(name).as_deref(), read, "{name}");
        }
    }
    #[test]
    fn the_locale_of_dates_wins_over_the_language() {
        let read = |held: &[(&str, &str)]| {
            named(|name| held.iter().find(|one| one.0 == name).map(|one| one.1.to_owned()))
        };
        assert_eq!(read(&[("LANG", "en_US"), ("LC_TIME", "de_CH")]).as_deref(), Some("de_CH"));
        assert_eq!(read(&[("LANG", "en_US"), ("LC_TIME", "")]).as_deref(), Some("en_US"));
        assert_eq!(read(&[("LC_TIME", "de_CH"), ("LC_ALL", "C")]).as_deref(), Some("C"));
        assert_eq!(read(&[]), None);
    }
    #[test]
    fn a_system_language_keeps_its_script_and_country() {
        for (name, read) in [
            ("de_CH.UTF-8", Some("de-CH")),
            ("gsw-CH", Some("gsw-CH")),
            ("gsw", Some("gsw")),
            ("zh-Hant-TW", Some("zh-Hant-TW")),
            ("zh_hans", Some("zh-Hans")),
            ("sr_RS@latin", Some("sr-RS")),
            ("es_419", Some("es-419")),
            ("es-ES_tradnl", Some("es-ES")),
            ("en_US@rg=chzzzz", Some("en-US")),
            ("C.UTF-8", None),
            ("POSIX", None),
            ("", None),
            ("en'-alert(1)", None),
            ("de-C'H", Some("de")),
        ] {
            assert_eq!(language(name).as_deref(), read, "{name}");
        }
    }
    #[test]
    fn the_language_of_messages_wins_over_the_locale_of_dates() {
        let read = |held: &[(&str, &str)]| {
            spoken_in(|name| held.iter().find(|one| one.0 == name).map(|one| one.1.to_owned()))
        };
        assert_eq!(read(&[("LANG", "de_CH.UTF-8")]).as_deref(), Some("de-CH"));
        assert_eq!(read(&[("LANG", "en_US"), ("LC_TIME", "de_CH")]).as_deref(), Some("en-US"));
        assert_eq!(read(&[("LANG", "en_US"), ("LC_MESSAGES", "fr_CA")]).as_deref(), Some("fr-CA"));
        assert_eq!(
            read(&[("LANG", "en_US"), ("LANGUAGE", "gsw:de_CH:en")]).as_deref(),
            Some("gsw")
        );
        assert_eq!(read(&[("LANG", "en_US"), ("LANGUAGE", ":C:")]).as_deref(), Some("en-US"));
        assert_eq!(read(&[("LANG", "de_CH"), ("LC_ALL", "C")]).as_deref(), None);
        assert_eq!(read(&[("LANGUAGE", "de")]).as_deref(), None);
        assert_eq!(read(&[]), None);
    }
}
