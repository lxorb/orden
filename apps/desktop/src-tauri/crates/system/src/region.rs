pub fn script() -> String {
    [("__ORDEN_REGION__", tag(&given())), ("__ORDEN_LANGUAGE__", spoken())]
        .into_iter()
        .filter_map(|(name, told)| Some(format!("window.{name} = '{}'\n", told?)))
        .collect()
}
fn read(name: &str) -> Option<(String, Vec<&str>)> {
    let mut parts = name.split(['.', '@']).next()?.split(['_', '-']);
    let language = parts.next().filter(|one| matches!(one.len(), 2 | 3) && is_word(one))?;
    Some((language.to_lowercase(), parts.collect()))
}
fn language(name: &str) -> Option<String> {
    let (mut said, mut parts) = read(name)?;
    let script = parts.first().copied().filter(|one| one.len() == 4 && is_word(one));
    if let Some((first, rest)) = script.and_then(|one| one.split_at_checked(1)) {
        said = format!("{said}-{}{}", first.to_uppercase(), rest.to_lowercase());
        parts.remove(0);
    }
    if let Some(country) = parts.first().filter(|one| is_country(one)) {
        said = format!("{said}-{}", country.to_uppercase());
    }
    Some(said)
}
fn tag(name: &str) -> Option<String> {
    let (language, parts) = read(name)?;
    let chosen = name
        .split_once('@')
        .and_then(|(_, keywords)| keywords.split(';').find_map(|one| one.strip_prefix("rg=")))
        .and_then(|one| one.get(..2));
    Some(match chosen.into_iter().chain(parts).find(|one| is_country(one)) {
        Some(country) => format!("{language}-{}", country.to_uppercase()),
        None => language,
    })
}
fn is_word(part: &str) -> bool {
    part.bytes().all(|one| one.is_ascii_alphabetic())
}
fn is_country(part: &str) -> bool {
    match part.len() {
        2 => is_word(part),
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
    unsafe { windows::Win32::Globalization::GetUserDefaultLocaleName(&mut name) };
    crate::win_apps::until_nul(&name)
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn given() -> String {
    first_of(["LC_ALL", "LC_TIME", "LANG"], |name| std::env::var(name).ok()).unwrap_or_default()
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
    unsafe {
        LCIDToLocaleName(u32::from(GetUserDefaultUILanguage()), Some(name.as_mut_slice()), 0)
    };
    language(&crate::win_apps::until_nul(&name))
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn spoken() -> Option<String> {
    spoken_in(|name| std::env::var(name).ok())
}
#[cfg(any(test, not(any(target_os = "macos", target_os = "windows"))))]
fn spoken_in(of: impl Fn(&str) -> Option<String>) -> Option<String> {
    let own = language(&first_of(["LC_ALL", "LC_MESSAGES", "LANG"], &of)?)?;
    Some(of("LANGUAGE").and_then(|list| list.split(':').find_map(language)).unwrap_or(own))
}
#[cfg(any(test, not(any(target_os = "macos", target_os = "windows"))))]
fn first_of(names: [&str; 3], of: impl Fn(&str) -> Option<String>) -> Option<String> {
    names.into_iter().find_map(|name| of(name).filter(|one| !one.is_empty()))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_system_locale_is_read_as_a_region_and_as_a_language() {
        for (name, region, spoken) in [
            ("de_CH.UTF-8", Some("de-CH"), Some("de-CH")),
            ("de_DE@euro", Some("de-DE"), Some("de-DE")),
            ("en_US@rg=chzzzz", Some("en-CH"), Some("en-US")),
            ("en_US@calendar=gregorian;rg=dezzzz", Some("en-DE"), Some("en-US")),
            ("zh-Hant-TW", Some("zh-TW"), Some("zh-Hant-TW")),
            ("zh_hans", Some("zh"), Some("zh-Hans")),
            ("sr_RS@latin", Some("sr-RS"), Some("sr-RS")),
            ("es_419", Some("es-419"), Some("es-419")),
            ("es-ES_tradnl", Some("es-ES"), Some("es-ES")),
            ("gsw-CH", Some("gsw-CH"), Some("gsw-CH")),
            ("fr", Some("fr"), Some("fr")),
            ("C.UTF-8", None, None),
            ("POSIX", None, None),
            ("", None, None),
            ("en'-alert(1)", None, None),
            ("e'_US", None, None),
            ("de-C'H", Some("de"), Some("de")),
        ] {
            assert_eq!(tag(name).as_deref(), region, "{name}");
            assert_eq!(language(name).as_deref(), spoken, "{name}");
        }
    }
    #[test]
    fn dates_and_messages_each_follow_their_own_variable_first() {
        for (held, dates, messages) in [
            (&[("LANG", "en_US"), ("LC_TIME", "de_CH")][..], Some("de_CH"), Some("en-US")),
            (&[("LANG", "en_US"), ("LC_TIME", "")], Some("en_US"), Some("en-US")),
            (&[("LC_TIME", "de_CH"), ("LC_ALL", "C")], Some("C"), None),
            (&[("LANG", "en_US"), ("LC_MESSAGES", "fr_CA")], Some("en_US"), Some("fr-CA")),
            (&[("LANG", "en_US"), ("LANGUAGE", "gsw:de_CH:en")], Some("en_US"), Some("gsw")),
            (&[("LANG", "en_US"), ("LANGUAGE", ":C:")], Some("en_US"), Some("en-US")),
            (&[("LANGUAGE", "de")], None, None),
            (&[], None, None),
        ] {
            let of = |name: &str| held.iter().find(|one| one.0 == name).map(|one| one.1.to_owned());
            let first = first_of(["LC_ALL", "LC_TIME", "LANG"], of);
            assert_eq!(first.as_deref(), dates, "{held:?}");
            assert_eq!(spoken_in(of).as_deref(), messages, "{held:?}");
        }
    }
}
