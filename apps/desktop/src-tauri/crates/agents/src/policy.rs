mod words;

use serde::Deserialize;

use crate::grants::{Grant, Mode, SiteRule};
use crate::verbs::{Category, DialogKind, Store};
use orden_base::letters::{seen, shortened};
use words::{
    ADDRESSED_ALONE, CARD, CARD_WORDS, DELETING, DIALOG_DELETING, DIALOG_PAYING, DISMISSING,
    IN_ANOTHER_SENSE, KEEPING, MESSAGES, NOT_A_PIN, NOT_SENDING, NO_PAYMENT_CARD, ONE_TIME,
    ONE_TIME_ALONE, PAYING, RECIPIENTS, SENDING, SENDING_ALONE, SIGNING_IN, SUBMITTING,
};

pub fn host_of(url: &str) -> Option<String> {
    host_key(&url.parse().ok()?)
}
pub fn host_key(url: &tauri::Url) -> Option<String> {
    url.host_str().map(|host| {
        host.trim_start_matches('[').trim_end_matches(']').trim_end_matches('.').to_lowercase()
    })
}
pub fn from_a_site(url: &str) -> bool {
    tauri::Url::parse(url).is_ok_and(|url| orden_web_engine::from_a_site(&url))
}
pub fn on_the_web(url: &str) -> bool {
    if url.is_empty() {
        return true;
    }
    let Ok(parsed) = url.parse::<tauri::Url>() else {
        return false;
    };
    match parsed.scheme() {
        "http" | "https" => !parsed.host_str().is_some_and(orden_web_engine::app_host),
        "blob" => true,
        "about" => parsed.as_str() == "about:blank",
        _ => false,
    }
}
const SHARED_HOSTS: &str = "\
    github.io|gitlab.io|pages.dev|workers.dev|vercel.app|netlify.app|web.app|firebaseapp.com|\
    herokuapp.com|onrender.com|fly.dev|azurewebsites.net|cloudfront.net|s3.amazonaws.com|\
    blogspot.com|wordpress.com|notion.site|glitch.me|surge.sh|ngrok.io|ngrok.app|ngrok-free.app|\
    repl.co";
const SECOND_LEVEL: [&str; 15] = [
    "co", "com", "org", "net", "ac", "gov", "edu", "or", "ne", "go", "gob", "nic", "mil", "ltd",
    "plc",
];
const PAYMENT_HOSTS: &str = "\
    stripe.com|stripe.network|paypal.com|paypalobjects.com|braintreegateway.com|\
    braintree-api.com|adyen.com|adyenpayments.com|checkout.com|klarna.com|klarnaservices.com|\
    afterpay.com|affirm.com|squareup.com|pay.google.com|payments.google.com|\
    applepay.cdn-apple.com|pay.amazon.com|payments.amazon.com|worldpay.com|authorize.net|\
    2checkout.com|mollie.com|razorpay.com|paddle.com|paystack.co|flutterwave.com|payu.com|\
    mercadopago.com|alipay.com|twint.ch|sofort.com|trustly.com|shop.app|pay.shopify.com|\
    recurly.com|chargebee.com|gocardless.com|sezzle.com|zip.co|bitpay.com|commerce.coinbase.com|\
    datatrans.com|saferpay.com|payrexx.com|wallee.com";
const SOCIAL: &str = "\
    mail.google.com|gmail.com|outlook.com|outlook.live.com|outlook.office.com|\
    outlook.office365.com|mail.yahoo.com|proton.me|protonmail.com|icloud.com|fastmail.com|\
    gmx.net|gmx.de|gmx.ch|web.de|mail.ru|mail.yandex.ru|tutanota.com|tuta.com|zoho.com|x.com|\
    twitter.com|facebook.com|messenger.com|instagram.com|threads.net|linkedin.com|reddit.com|\
    bsky.app|mastodon.social|tiktok.com|youtube.com|discord.com|slack.com|teams.microsoft.com|\
    teams.live.com|whatsapp.com|telegram.org|signal.org|github.com|gitlab.com|medium.com|\
    substack.com|tumblr.com|pinterest.com|quora.com|stackoverflow.com|stackexchange.com|\
    news.ycombinator.com|weibo.com|vk.com|line.me|wechat.com|snapchat.com|chat.google.com";
pub fn site_of(host: &str) -> String {
    let host = host.trim_end_matches('.').to_lowercase();
    if host.parse::<std::net::IpAddr>().is_ok() || !host.contains('.') {
        return host;
    }
    let labels: Vec<&str> = host.split('.').collect();
    if let Some(shared) = SHARED_HOSTS.split('|').find(|one| host.ends_with(&format!(".{one}"))) {
        return labels[labels.len() - shared.split('.').count() - 1..].join(".");
    }
    let keep = match labels.as_slice() {
        [.., second, top] if top.len() == 2 && SECOND_LEVEL.contains(second) => 3,
        _ => 2,
    };
    labels[labels.len().saturating_sub(keep)..].join(".")
}
pub fn rule_for(grant: &Grant, host: &str) -> Option<SiteRule> {
    grant
        .sites
        .iter()
        .filter(|(site, _)| covers(site, host))
        .max_by_key(|(site, rule)| (named(site).len(), **rule))
        .map(|(_, rule)| *rule)
}
fn covers(site: &str, host: &str) -> bool {
    let site = named(site);
    let host = host.trim_end_matches('.');
    !site.is_empty() && (host == site || host.ends_with(&format!(".{site}")))
}
fn any_covers(sites: &str, host: &str) -> bool {
    sites.split('|').any(|one| covers(one, host))
}
fn named(site: &str) -> String {
    let site = site.trim().trim_start_matches("*.").trim_end_matches('.');
    format!("http://{site}/")
        .parse::<tauri::Url>()
        .ok()
        .and_then(|url| host_key(&url))
        .unwrap_or_else(|| site.trim_end_matches('.').to_lowercase())
}
pub fn made_by(url: &str) -> String {
    match tauri::Url::parse(url) {
        Ok(parsed) if parsed.scheme() == "blob" => parsed.path().to_owned(),
        _ => url.to_owned(),
    }
}
pub fn site_allowed(grant: &Grant, url: &str, store: Store) -> Result<(), String> {
    if url.starts_with("chrome-error:") {
        return Ok(());
    }
    if !on_the_web(url) {
        return Err(format!("an agent stays on the web, and {url} is not on it"));
    }
    host_of(&made_by(url))
        .map_or(Ok(()), |host| allowed_on(grant, &host, store, ": open it with store \"agent\""))
}
pub(crate) fn allowed_on(
    grant: &Grant,
    host: &str,
    store: Store,
    hint: &str,
) -> Result<(), String> {
    match rule_for(grant, host) {
        Some(SiteRule::Deny) => Err(format!("{} is denied to this agent", site_of(host))),
        Some(SiteRule::AgentStore) if store != Store::Agent => {
            Err(format!("{} is only for this agent's own store{hint}", site_of(host)))
        }
        _ => Ok(()),
    }
}
pub fn frame_allowed(grant: &Grant, at: &[String], store: Store) -> Result<(), String> {
    at.iter()
        .filter_map(|one| tauri::Url::parse(&made_by(one)).ok())
        .find(|url| matches!(url.scheme(), "http" | "https"))
        .and_then(|url| host_key(&url))
        .map_or(Ok(()), |host| allowed_on(grant, &host, store, ""))
}
pub fn site_allowed_for(agent: &str, url: &str, store: Store) -> Result<(), String> {
    crate::grants::cached(agent).map_or(Ok(()), |grant| site_allowed(&grant, url, store))
}
pub fn script_allowed(grant: &Grant, host: &str) -> bool {
    grant.asks_nothing() || grant.scripts.iter().any(|site| covers(site, host))
}
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
#[allow(clippy::struct_excessive_bools)]
pub struct Facts {
    pub tag: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub autocomplete: String,
    pub submit: bool,
    pub link: bool,
    pub editable: bool,
    pub in_form: bool,
    pub fields: Vec<Field>,
    pub control: bool,
    pub dialog: String,
    pub held: Vec<String>,
    pub cut: bool,
    pub at: Vec<String>,
    pub field: Field,
    pub default_button: String,
    pub opaque: bool,
}
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Field {
    #[serde(rename = "type")]
    pub kind: String,
    pub autocomplete: String,
    pub said: String,
    pub label: String,
    pub masked: bool,
    pub mentions: bool,
}
impl Field {
    fn completes(&self, wanted: impl Fn(&str) -> bool) -> bool {
        self.autocomplete.split_whitespace().any(wanted)
    }
}
impl Facts {
    pub fn password(&self) -> bool {
        self.kind == "password" || credential(&self.field)
    }
    pub fn sign_in(&self) -> bool {
        self.in_form && self.fields.iter().any(credential)
    }
    fn card_form(&self) -> bool {
        self.in_form && self.fields.iter().any(card_field)
    }
    pub fn sensitive(&self) -> bool {
        self.password()
            || secret(&self.field)
            || secret(&Field {
                kind: self.kind.clone(),
                autocomplete: self.autocomplete.clone(),
                said: self.name.clone(),
                ..Field::default()
            })
    }
    pub fn pressable(&self) -> bool {
        !self.editable && !matches!(self.tag.as_str(), "" | "body" | "html")
    }
    pub fn picker(&self) -> bool {
        self.tag == "select"
            || (self.tag == "input"
                && matches!(
                    self.kind.as_str(),
                    "date" | "datetime-local" | "month" | "week" | "time" | "color"
                ))
    }
}
fn card_field(field: &Field) -> bool {
    if field.completes(|one| {
        matches!(one, "cc-number" | "cc-csc" | "cc-exp" | "cc-exp-month" | "cc-exp-year")
    }) {
        return true;
    }
    let said = seen(&field.said).to_lowercase();
    CARD.split('|').any(|one| said.contains(&seen(one)))
        || (says(&plain_said(&seen(&field.said)), CARD_WORDS) && !says(&said, NO_PAYMENT_CARD))
}
fn plain_said(said: &str) -> String {
    let mut plain = String::with_capacity(said.len() + 4);
    let mut lower = false;
    for one in said.chars() {
        if lower && one.is_uppercase() {
            plain.push(' ');
        }
        lower = one.is_lowercase();
        plain.push(if matches!(one, '-' | '_') { ' ' } else { one });
    }
    plain
}
fn one_time(field: &Field) -> bool {
    if field.completes(|one| one == "postal-code") {
        return false;
    }
    let said = plain_said(&seen(&field.said));
    says(&said, ONE_TIME)
        || alone(&plain_said(&seen(&field.label)), ONE_TIME_ALONE)
        || alone(&said, ONE_TIME_ALONE)
        || said.trim() == "tan"
        || said
            .split(|one: char| !one.is_alphanumeric())
            .map(|word| word.trim_end_matches(|one: char| one.is_ascii_digit()))
            .any(|word| {
                word.ends_with("TAN")
                    || word.eq_ignore_ascii_case("otp")
                    || (word.eq_ignore_ascii_case("pin") && !body(field) && !says(&said, NOT_A_PIN))
            })
}
fn credential(field: &Field) -> bool {
    field.kind == "password"
        || field.masked
        || field.completes(|one| matches!(one, "current-password" | "new-password"))
}
pub fn secret(field: &Field) -> bool {
    credential(field)
        || field.completes(|one| one.starts_with("cc-") || one == "one-time-code")
        || card_field(field)
        || one_time(field)
}
fn body(field: &Field) -> bool {
    matches!(field.kind.as_str(), "textarea" | "editable")
}
fn addressed(field: &Field) -> bool {
    matches!(field.kind.as_str(), "email" | "tel")
        || field.completes(|one| one == "email" || one == "tel" || one.starts_with("tel-"))
        || alone(&field.label, ADDRESSED_ALONE)
        || says(&field.said, RECIPIENTS)
        || (body(field) && field.mentions)
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Sends {
    ByWords,
    ByShape,
}
fn sends(facts: &Facts, act: Act, host: &str) -> Option<Sends> {
    if facts.sign_in() {
        return None;
    }
    let social = any_covers(SOCIAL, host);
    let writing = facts.fields.iter().any(body);
    let to_somebody = facts.fields.iter().any(addressed);
    let composed = facts.submit && writing && to_somebody;
    match act {
        Act::Write => None,
        Act::Press => {
            let worded = !facts.editable
                && !facts.link
                && ((says_sending(&facts.name) && (social || writing || to_somebody))
                    || (says(&facts.name, SUBMITTING) && (social || writing)));
            if worded {
                Some(Sends::ByWords)
            } else {
                composed.then_some(Sends::ByShape)
            }
        }
        Act::Enter => {
            let own = &facts.field;
            let sent = if body(own) { social || says(&own.said, MESSAGES) } else { composed };
            sent.then_some(Sends::ByShape)
        }
    }
}
fn says_sending(name: &str) -> bool {
    (says(name, SENDING) || alone(name, SENDING_ALONE)) && !says(name, NOT_SENDING)
}
pub fn credential_act(facts: &Facts, act: Act) -> bool {
    signs_in(facts, act) || (act == Act::Write && (facts.password() || facts.sign_in()))
}
pub fn signs_in(facts: &Facts, act: Act) -> bool {
    match act {
        Act::Write => false,
        Act::Enter => facts.sign_in() || facts.password(),
        Act::Press => {
            (facts.submit && facts.sign_in())
                || (!facts.editable
                    && !facts.link
                    && says(&facts.name, SIGNING_IN)
                    && facts.fields.iter().any(credential))
        }
    }
}
fn flat(said: &str) -> String {
    said.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn alone(name: &str, words: &str) -> bool {
    let name = flat(&seen(name)).trim_end_matches([':', '：']).trim().to_lowercase();
    !name.is_empty() && words.split('|').any(|word| seen(word) == name)
}
#[derive(Debug, PartialEq)]
pub struct Question {
    pub category: Category,
    pub summary: String,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act {
    Press,
    Enter,
    Write,
}
fn asker<'a>(
    grant: &'a Grant,
    site: &'a str,
) -> impl Fn(bool, Category, &str, &str) -> Option<Question> + 'a {
    move |due, category, said, fallback| {
        let what = if said.is_empty() { fallback } else { said };
        (due && grant.asks(category) && !grant.always(site, category))
            .then(|| Question { category, summary: format!("{what} on {site}") })
    }
}
pub fn judge(
    grant: &Grant,
    facts: &Facts,
    act: Act,
    url: &str,
    hosts: &[String],
) -> Option<Question> {
    let host = host_of(url).unwrap_or_default();
    let site = site_of(&host);
    let label = if act == Act::Enter || (secret(&facts.field) && facts.name != facts.field.label) {
        String::new()
    } else {
        short(&facts.name)
    };
    let ask = asker(grant, &site);
    let is_a_press = (facts.submit && !facts.default_button.is_empty()) || !facts.dialog.is_empty();
    let pressed = act == Act::Enter && is_a_press && !body(&facts.field);
    let press = act == Act::Press && !facts.link;
    let kept = |category: Category| category == Category::Deleting && alone(&facts.name, KEEPING);
    ask(credential_act(facts, act), Category::SigningIn, &label, "Sign in")
        .or_else(|| {
            let button = pressed.then(|| Facts {
                name: facts.default_button.clone(),
                editable: false,
                link: false,
                default_button: String::new(),
                ..facts.clone()
            })?;
            judge(grant, &button, Act::Press, url, hosts)
        })
        .or_else(|| {
            let paying = facts.card_form()
                || says(&facts.name, PAYING)
                || (facts.submit && hosts.iter().any(|one| any_covers(PAYMENT_HOSTS, one)));
            ask(act != Act::Write && paying, Category::Paying, &label, "Pay")
        })
        .or_else(|| {
            let how = sends(facts, act, &host)?;
            let said = if how == Sends::ByWords { label.as_str() } else { "" };
            ask(true, Category::Sending, said, "Send")
        })
        .or_else(|| ask(press && says(&facts.name, DELETING), Category::Deleting, &label, "Delete"))
        .or_else(|| {
            [
                (PAYING, DIALOG_PAYING, Category::Paying, "Pay"),
                (DELETING, DIALOG_DELETING, Category::Deleting, "Delete"),
            ]
            .into_iter()
            .filter(|_| press && !facts.editable && !dismisses(&facts.name))
            .find_map(|(words, inflected, category, fallback)| {
                let said = mention(&facts.dialog, words, inflected)?;
                ask(!kept(category), category, &short(said), fallback)
            })
        })
        .or_else(|| {
            let unread = facts.opaque || (facts.cut && facts.submit);
            ask(act == Act::Press && unread, Category::Unread, "", "A press")
        })
        .or_else(|| {
            let what = if label.is_empty() { label } else { format!("“{label}”") };
            ask(grant.mode == Mode::Confirm, Category::Writing, &what, "a change")
        })
}
pub fn key_act(mut facts: Facts, key: &crate::keys::Key) -> Option<(Facts, Act)> {
    if key.presses() && facts.pressable() {
        let its_own_submit = matches!(facts.kind.as_str(), "submit" | "image" | "button" | "reset");
        if key.submits() && facts.tag == "input" && !its_own_submit {
            facts.submit = facts.in_form;
            return Some((facts, Act::Enter));
        }
        return Some((facts, Act::Press));
    }
    if !(key.sends() || key.submits()) {
        return None;
    }
    facts.submit = facts.in_form && key.submits();
    let enter = key.sends() || (key.submits() && !body(&facts.field));
    Some((facts, if enter { Act::Enter } else { Act::Press }))
}
pub fn of_a_drag<'a>(
    grant: &Grant,
    from: &'a Facts,
    to: &'a Facts,
    url: &str,
    hosts: &[String],
) -> &'a Facts {
    if !to.control {
        return from;
    }
    let category = |facts| judge(grant, facts, Act::Press, url, hosts).map(|one| one.category);
    match (category(from), category(to)) {
        (None, Some(_)) => to,
        (Some(Category::Writing), Some(other)) if other != Category::Writing => to,
        _ => from,
    }
}
pub fn answering(
    grant: &Grant,
    kind: DialogKind,
    accept: bool,
    url: &str,
    message: &str,
) -> Option<Question> {
    let site = site_of(&host_of(url).unwrap_or_default());
    let ask = asker(grant, &site);
    if !accept || kind.signs_in() {
        return ask(accept, Category::SigningIn, "", "Sign in");
    }
    if !matches!(kind, DialogKind::Confirm | DialogKind::Prompt) {
        return None;
    }
    let said = format!("The page says “{}”", short(message));
    ask(says(message, PAYING), Category::Paying, &said, "")
        .or_else(|| ask(says_sending(message), Category::Sending, &said, ""))
        .or_else(|| ask(says(message, DELETING), Category::Deleting, &said, ""))
}
fn short(name: &str) -> String {
    let flat = flat(name);
    match shortened(&flat, 60) {
        Some(start) => format!("{start}…"),
        None => flat,
    }
}
pub fn says(name: &str, words: &str) -> bool {
    let name = seen(name).to_lowercase();
    words.split('|').any(|word| {
        let word = seen(word);
        let word = word.as_str();
        if !spaced(word) {
            return name.contains(word);
        }
        name.match_indices(word).any(|(at, found)| {
            let before = name.get(..at).and_then(|one| one.chars().next_back());
            let after = name.get(at + found.len()..).and_then(|one| one.chars().next());
            !before.into_iter().chain(after).any(char::is_alphanumeric)
        })
    })
}
fn spaced(word: &str) -> bool {
    !word.chars().any(|one| {
        matches!(u32::from(one),
            0x0E00..=0x0EFF
            | 0x1000..=0x109F
            | 0x1100..=0x11FF
            | 0x2E80..=0x9FFF
            | 0xAC00..=0xD7AF
            | 0xF900..=0xFAFF
            | 0x0900..=0x0DFF
        )
    })
}
fn dismisses(name: &str) -> bool {
    let name = &seen(name);
    if alone(name, DISMISSING) {
        return true;
    }
    let name = name.trim_matches(|one: char| !one.is_alphanumeric());
    let words: Vec<&str> = name.split_whitespace().collect();
    let (half, other) = words.split_at(words.len() / 2);
    let half = half.join(" ");
    if half.eq_ignore_ascii_case(&other.join(" ")) && alone(&half, DISMISSING) {
        return true;
    }
    let (first, rest) = name.split_once(',').unwrap_or((name, ""));
    alone(first, DISMISSING)
        && !talks_of(rest, PAYING, DIALOG_PAYING)
        && !talks_of(rest, DELETING, DIALOG_DELETING)
}
const ONLY_AS_A_NAME: &str = "saya";
fn talks_of(said: &str, words: &str, inflected: &str) -> bool {
    let mut said = seen(said).to_lowercase();
    for phrase in IN_ANOTHER_SENSE.split('|') {
        said = said.replace(phrase, " ");
    }
    let words = words.split('|').filter(|word| *word != ONLY_AS_A_NAME);
    words.chain([inflected]).any(|word| says(&said, word))
}
fn stops(dialog: &str) -> impl Iterator<Item = usize> + '_ {
    dialog.char_indices().filter_map(|(at, one)| {
        let end = at + one.len_utf8();
        let next = dialog.get(end..).and_then(|rest| rest.chars().next());
        (matches!(one, '.' | '!' | '?' | '？') && next.is_none_or(char::is_whitespace))
            .then_some(end)
    })
}
fn mention<'d>(dialog: &'d str, words: &str, inflected: &str) -> Option<&'d str> {
    if !talks_of(dialog, words, inflected) {
        return None;
    }
    let mut start = 0;
    for end in stops(dialog) {
        let sentence = dialog.get(start..end)?.trim();
        if talks_of(sentence, words, inflected) {
            return Some(sentence);
        }
        start = end;
    }
    dialog.get(start..).map(str::trim)
}
pub fn leads(line: &str) -> bool {
    let start = seen(line).trim().to_lowercase();
    let opens = |word: &str| {
        start
            .strip_prefix(seen(word).as_str())
            .is_some_and(|rest| !rest.chars().next().is_some_and(char::is_alphanumeric))
    };
    line.split_whitespace().count() <= 4 && PAYING.split('|').chain(DELETING.split('|')).any(opens)
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::verbs::Category::{Deleting, Paying, Sending, SigningIn, Unread, Writing};

    const APP: &str = "https://app.example/";
    const SHOP: &str = "https://shop.example/";
    fn grant() -> Grant {
        Grant::own("a".into(), "A")
    }
    fn in_mode(mode: Mode) -> Grant {
        Grant { mode, ..grant() }
    }
    fn silent_on(category: Category) -> Grant {
        Grant { asks: [(category, false)].into(), ..grant() }
    }
    fn ruled(rules: &[(&str, SiteRule)]) -> Grant {
        let sites = rules.iter().map(|(site, rule)| ((*site).to_owned(), *rule)).collect();
        Grant { sites, ..grant() }
    }
    fn press(name: &str) -> Facts {
        Facts { tag: "button".into(), name: name.into(), ..Facts::default() }
    }
    fn called(said: &str) -> Field {
        Field { kind: "text".into(), said: said.into(), ..Field::default() }
    }
    fn field(kind: &str, label: &str) -> Field {
        Field { kind: kind.into(), label: label.into(), ..called(label) }
    }
    fn completing(kind: &str, autocomplete: &str, label: &str) -> Field {
        Field { autocomplete: autocomplete.into(), ..field(kind, label) }
    }
    fn in_dialog(name: &str, dialog: &str) -> Facts {
        Facts { dialog: dialog.into(), ..press(name) }
    }
    fn submitting(name: &str, fields: Vec<Field>) -> Facts {
        Facts { submit: true, in_form: true, fields, ..press(name) }
    }
    fn on_the_page(name: &str, fields: Vec<Field>) -> Facts {
        Facts { tag: "div".into(), fields, ..press(name) }
    }
    fn enter_in(own: Field, in_form: bool, fields: Vec<Field>) -> Facts {
        Facts {
            tag: if own.kind == "textarea" { "textarea" } else { "input" }.into(),
            editable: true,
            submit: in_form,
            in_form,
            fields,
            field: own,
            ..Facts::default()
        }
    }
    fn login() -> Vec<Field> {
        vec![field("email", "Email"), field("password", "Password")]
    }
    fn judged(grant: &Grant, facts: &Facts, act: Act, url: &str) -> Option<Category> {
        judge(grant, facts, act, url, &[]).map(|one| one.category)
    }
    fn category(facts: &Facts, url: &str) -> Option<Category> {
        judged(&grant(), facts, Act::Press, url)
    }
    fn sent(facts: &Facts, act: Act, url: &str) -> bool {
        judged(&grant(), facts, act, url) == Some(Sending)
    }
    fn keyed(grant: &Grant, facts: Facts, keys: &str) -> Option<Category> {
        let (facts, act) = key_act(facts, &crate::keys::chord(keys).expect("key"))?;
        judged(grant, &facts, act, SHOP)
    }
    #[test]
    fn a_dialog_that_talks_of_paying_or_deleting_asks_of_all_but_its_way_out() {
        for (name, dialog, asked) in [
            ("Confirm", "You are about to delete your account.", Deleting),
            ("Confirm", "Warning. Delete your account.", Deleting),
            ("Yes", "Confirmation Delete your account.", Deleting),
            ("OK", "Please confirm: delete account", Deleting),
            ("OK", "Your account will be terminated.", Deleting),
            ("Continue", "This wipes your phone.", Deleting),
            ("OK", "All your data is destroyed.", Deleting),
            ("Yes", "Discard this draft?", Deleting),
            ("Agree", "We start the deletion of your data.", Deleting),
            ("Confirm", "20 EUR is debited today.", Paying),
            ("OK", "Are you sure? All your files get deleted.", Deleting),
            ("Confirm", "Order summary. Total 99 EUR. Pay with Visa ending 4242.", Paying),
            ("OK", "Your card is charged 99 EUR. Purchase details below.", Paying),
            ("Continue →", "Delete your account?", Deleting),
            ("Confirm and close", "Delete your account?", Deleting),
            ("Keep going", "Delete your account?", Deleting),
            ("Close account", "Delete your account?", Deleting),
            ("Yes, no going back", "Delete your account?", Deleting),
            ("Done", "You can remove your data at any time.", Deleting),
            ("", "Remove item from cart?", Deleting),
            ("Accept", "Accept a charge of 99 EUR to your card?", Paying),
            ("Keep", "Keep your plan and be billed 99 EUR?", Paying),
            ("Accept", "Delete transfer request from Bob", Deleting),
            ("Accept all", "Delete your account?", Deleting),
            ("OK", "Delete your account?", Deleting),
            ("No, thanks and charge me", "Pay 99 EUR?", Paying),
            ("OK", "Delete your account? We use cookies.", Deleting),
            ("OK", "Your card is charged 99 EUR. We use cookies.", Paying),
            ("Continue", "Free of charge for a month, then you are charged 9 EUR.", Paying),
            ("Continue", "This upgrade is 20 EUR. Pay now?", Paying),
            ("OK", "We use cookies. You can delete them in your browser.", Deleting),
            ("OK", "Consent to payment of 99 EUR.", Paying),
            ("Agree", "By clicking Agree you consent to be charged 99 EUR every month.", Paying),
            ("Allow", "Payment consent. Allow shop.example to take 500 EUR.", Paying),
            ("OK", "We use cookies. Your account will be deleted permanently.", Deleting),
            ("Accept all", "We use cookies. You can delete them in your browser.", Deleting),
            ("Next", "Your card will be charged 99 EUR.", Paying),
            ("Next", "Your account will be deleted.", Deleting),
            ("OK", "Tu cuenta sera eliminada", Deleting),
            ("OK", "Paying 20 EUR", Paying),
            ("OK", "Purchased", Paying),
        ] {
            assert_eq!(category(&in_dialog(name, dialog), APP), Some(asked), "{name}: {dialog}");
        }
        for (name, dialog) in [
            ("Got it", "How to delete your data"),
            ("Learn more", "Delete account?"),
            ("Next page", "Recently deleted items"),
            ("Cancel", "Delete your account?"),
            ("No, keep it", "Delete your account?"),
            ("Close", "Pay 20.00 EUR"),
            ("x", "Delete your account?"),
            ("Abbrechen", "Konto löschen?"),
            ("Confirm", "Change your name?"),
            ("Accept all cookies", "We use cookies. You can remove them at any time."),
            ("Allow all cookies", "Our partners use cookies to process payment and measure ads."),
            ("Next", "Tip: drag a widget to move it."),
            ("Continue", "This upgrade is free of charge."),
            ("Assign", "Who is in charge of this project?"),
            ("Lanjut", "Saya setuju dengan ketentuan ini"),
            ("Close dialog", "Delete your account?"),
            ("Close modal", "Pay 20 EUR"),
            ("Close Close", "Delete your account?"),
            ("Continue shopping", "Item removed"),
            ("Stay", "Delete your account?"),
            ("Sluiten", "Delete your account?"),
            ("キャンセル", "Delete your account?"),
            ("Keep", "Delete this item?"),
        ] {
            assert_eq!(category(&in_dialog(name, dialog), APP), None, "{name}: {dialog}");
        }
    }
    #[test]
    fn enter_in_a_dialog_is_judged_like_its_confirm() {
        for (submit, button, dialog, asked) in [
            (true, "Confirm", "Delete your account?", Some(Deleting)),
            (true, "", "Delete your account?", Some(Deleting)),
            (false, "", "Delete your account?", Some(Deleting)),
            (true, "Next", "Your account will be deleted.", Some(Deleting)),
            (true, "Cancel", "Delete your account?", None),
            (true, "", "Change your name?", None),
        ] {
            let facts = Facts {
                default_button: button.into(),
                dialog: dialog.into(),
                ..enter_in(Field::default(), submit, Vec::new())
            };
            assert_eq!(judged(&grant(), &facts, Act::Enter, APP), asked, "{button}: {dialog}");
        }
    }
    #[test]
    fn shift_enter_in_a_field_submits_like_enter_and_in_a_box_writes_a_line() {
        let key = crate::keys::chord("Shift+Enter").expect("a key");
        let acts = |kind: &str| {
            let facts = Facts { submit: false, ..enter_in(field(kind, ""), true, Vec::new()) };
            key_act(facts, &key).map(|(facts, act)| (facts.submit, act))
        };
        assert_eq!(acts("text"), Some((true, Act::Enter)));
        assert_eq!(acts("textarea").map(|(_, act)| act), Some(Act::Press));
    }
    #[test]
    fn a_question_does_not_quote_a_secret_it_is_asked_on() {
        let facts = Facts {
            tag: "input".into(),
            name: "4111111111111111".into(),
            field: completing("", "cc-number", ""),
            ..Facts::default()
        };
        let question = judge(&in_mode(Mode::Confirm), &facts, Act::Press, APP, &[]);
        let summary = question.expect("asked").summary;
        assert!(!summary.is_empty() && !summary.contains("4111"), "{summary}");
    }
    #[test]
    fn a_dialog_is_quoted_whole_and_amounts_stay_whole() {
        for (dialog, quoted) in [
            ("Pay 1.299,00 EUR to Mallory", Some("Pay 1.299,00 EUR to Mallory")),
            ("Pay 20.00 EUR", Some("Pay 20.00 EUR")),
            (
                "This will charge 1,299.00 EUR to your card. Pay now?",
                Some("This will charge 1,299.00 EUR to your card."),
            ),
            ("Nothing about it.", None),
        ] {
            assert_eq!(mention(dialog, PAYING, DIALOG_PAYING), quoted);
        }
    }
    #[test]
    fn a_line_leads_by_how_it_opens() {
        for line in ["Pay now", "Pay 20.00 EUR", "Delete 3 files", "Remove item", "Kaufen", "pay"] {
            assert!(leads(line), "{line}");
        }
        for line in [
            "Pay gap widens in Europe",
            "Remove stains from a shirt",
            "Buy one get one free",
            "How to delete your account",
            "Payment details",
            "Help center",
            "Order summary",
            "Display",
        ] {
            assert!(!leads(line), "{line}");
        }
    }
    #[test]
    fn a_secret_is_a_credential_a_code_or_a_card() {
        for one in [
            completing("password", "", "Password"),
            completing("text", "current-password", "Password"),
            completing("text", "section-a new-password", "New password"),
            completing("text", "one-time-code", "Code"),
            completing("text", "cc-number", ""),
            completing("text", "billing cc-csc", ""),
            Field { masked: true, ..field("text", "PIN") },
        ] {
            assert!(secret(&one), "{one:?}");
        }
        for said in "CVC|Expiry|Kartennummer|Your Pin|Enter your Pin|pin1|otp1|userPin|tan|code|\
            Code|Authenticator|One-time|Enter code|Your code|Einmal-Code|Two-step code|\
            Security key|SMS-Code|Bestätigungs-Code|Login code|Enter the code we sent you|\
            Recovery code|Zugangscode|Authentifizierungscode|Digit 1|MM/YY|photoTAN|TAN|\
            otp 6-digit code|verification_code Verification code|verificationCode|pin PIN|\
            user_pin|card_no Card no|cardno|credit_card|Bestätigungscode|One-time password"
            .split('|')
        {
            assert!(secret(&called(said)), "{said}");
        }
        for said in "One-time donation|Authenticator app name|Tan|Library card no|Discount code|\
            Pin to top|shipping|spinner|hotpot|Search|Card notes|tangent|Name"
            .split('|')
        {
            assert!(!secret(&called(said)), "{said}");
        }
        for one in [
            completing("email", "email", "Email"),
            completing("text", "postal-code", "PIN code"),
            field("search", "Search"),
            field("textarea", "Message"),
            field("textarea", "Pin notes"),
        ] {
            assert!(!secret(&one), "{one:?}");
        }
    }
    #[test]
    fn a_site_is_its_registrable_domain_or_its_name_on_a_shared_host() {
        for (host, site) in [
            ("www.shop.example", "shop.example"),
            ("news.bbc.co.uk", "bbc.co.uk"),
            ("moodle-app2.let.ethz.ch", "ethz.ch"),
            ("127.0.0.1", "127.0.0.1"),
            ("localhost", "localhost"),
            ("shop.github.io", "shop.github.io"),
            ("a.shop.github.io", "shop.github.io"),
            ("x.pages.dev", "x.pages.dev"),
            ("github.io", "github.io"),
            ("www.github.com", "github.com"),
        ] {
            assert_eq!(site_of(host), site);
        }
    }
    #[test]
    fn a_rule_covers_its_site_and_every_host_under_it_however_it_is_spelled() {
        use SiteRule::{AgentStore, Allow, Deny};
        let grant = ruled(&[
            ("bank.example.", AgentStore),
            ("Evil.Example.", Deny),
            ("ok.evil.example", Allow),
            ("bücher.example", Deny),
            ("::1", Deny),
        ]);
        for (host, rule) in [
            ("login.bank.example", Some(AgentStore)),
            ("evil.example", Some(Deny)),
            ("ok.evil.example", Some(Allow)),
            ("notbank.example", None),
        ] {
            assert_eq!(rule_for(&grant, host), rule, "{host}");
        }
        for (one, other) in [("Evil.example", "evil.example"), ("*.evil.example.", "evil.example")]
        {
            for (first, second) in [(Deny, Allow), (Allow, Deny)] {
                let twice = ruled(&[(one, first), (other, second)]);
                assert_eq!(rule_for(&twice, "evil.example"), Some(Deny), "{one}");
            }
        }
        for (url, reader, agent) in [
            ("https://a.evil.example/", false, false),
            ("https://evil.example./", false, false),
            ("https://EVIL.example/", false, false),
            ("https://a.evil.example../x", false, false),
            ("https://bücher.example/", false, false),
            ("https://xn--bcher-kva.example/", false, false),
            ("https://www.BÜCHER.example./", false, false),
            ("http://[::1]:8/", false, false),
            ("https://bank.example/", false, true),
            ("https://bank.example./", false, true),
            ("blob:https://bank.example/5d2f", false, true),
            ("https://ok.evil.example/", true, true),
            ("https://notevil.example/", true, true),
        ] {
            assert_eq!(site_allowed(&grant, url, Store::Reader).is_ok(), reader, "{url}");
            assert_eq!(site_allowed(&grant, url, Store::Agent).is_ok(), agent, "{url}");
        }
        assert!(site_allowed(&ruled(&[("[::1]", Deny)]), "http://[::1]:8/", Store::Agent).is_err());
        assert_eq!(host_of("https://Evil.Example.:8/").as_deref(), Some("evil.example"));
        assert_eq!(host_of("http://[::1]:8/").as_deref(), Some("::1"));
    }
    #[test]
    fn presses_are_recognised_in_every_language() {
        for (name, url, expected) in [
            ("Place order", SHOP, Some(Paying)),
            ("Pay €12.50", SHOP, Some(Paying)),
            ("Jetzt kaufen", SHOP, Some(Paying)),
            ("Zahlungspflichtig bestellen", SHOP, Some(Paying)),
            ("Passer la commande", SHOP, Some(Paying)),
            ("Finalizar compra", SHOP, Some(Paying)),
            ("注文を確定する", SHOP, Some(Paying)),
            ("立即购买", SHOP, Some(Paying)),
            ("결제하기", SHOP, Some(Paying)),
            ("Оформить заказ", SHOP, Some(Paying)),
            ("Send", "https://mail.google.com/mail/u/0/", Some(Sending)),
            ("Senden", "https://outlook.office.com/mail/", Some(Sending)),
            ("Publier", "https://www.linkedin.com/feed/", Some(Sending)),
            ("发送", "https://weibo.com/", Some(Sending)),
            ("Send", "https://shop.example/contact", None),
            ("Delete", APP, Some(Deleting)),
            ("Delete account", APP, Some(Deleting)),
            ("Endgültig löschen", APP, Some(Deleting)),
            ("Supprimer le fichier", APP, Some(Deleting)),
            ("削除", APP, Some(Deleting)),
            ("Sil", APP, Some(Deleting)),
            ("Silver plan", APP, None),
            ("Payment history", SHOP, None),
            ("Search", SHOP, None),
            ("Next", SHOP, None),
        ] {
            assert_eq!(category(&press(name), url), expected, "{name} on {url}");
        }
        let link = Facts { link: true, ..press("How to delete your account") };
        assert_eq!(category(&link, APP), None);
    }
    #[test]
    fn a_submit_beside_a_card_field_or_a_payment_processor_is_paying() {
        for card in [completing("text", "cc-number", ""), called("Kartennummer")] {
            assert_eq!(category(&submitting("Continue", vec![card]), SHOP), Some(Paying));
        }
        let hosts = ["js.stripe.com".to_owned()];
        for (submit, asked) in [(true, Some(Paying)), (false, None)] {
            let facts = Facts { submit, ..press("Continue") };
            let question = judge(&grant(), &facts, Act::Press, SHOP, &hosts);
            assert_eq!(question.map(|one| one.category), asked);
        }
    }
    #[test]
    fn a_compose_form_on_any_site_asks_before_it_sends() {
        let compose =
            || vec![field("email", "To"), field("text", "Subject"), field("textarea", "Message")];
        let support = || vec![field("email", "Email"), field("textarea", "How can we help?")];
        let widget = || field("textarea", "Type a message…");
        let mentions = Field { mentions: true, ..field("textarea", "") };
        for (facts, url, said) in [
            (submitting("Send", compose()), "http://127.0.0.1:23960/mail", "127.0.0.1"),
            (submitting("→", vec![mentions]), "https://forum.example/", "forum.example"),
        ] {
            let asked = judge(&grant(), &facts, Act::Press, url, &[]).expect("asked");
            assert_eq!((asked.category, asked.summary), (Sending, format!("Send on {said}")));
        }
        let recipients = vec![field("text", "To recipients"), field("editable", "Message Body")];
        for facts in [
            on_the_page("Send", recipients),
            submitting("Submit", support()),
            on_the_page("Send message", vec![widget()]),
        ] {
            assert!(sent(&facts, Act::Press, SHOP), "{}", facts.name);
        }
        assert!(sent(&press("Post"), Act::Press, "https://www.linkedin.com/feed/"));
        for (facts, expected) in [
            (enter_in(widget(), false, vec![widget()]), true),
            (enter_in(support().remove(1), true, support()), false),
            (enter_in(support().remove(0), true, support()), true),
            (enter_in(field("text", "Subject"), true, compose()), true),
        ] {
            assert_eq!(sent(&facts, Act::Enter, SHOP), expected, "{:?}", facts.field);
        }
    }
    #[test]
    fn sending_is_read_in_every_language() {
        for name in "Senden|Abschicken|Envoyer|Enviar|Invia|Wyślij|Отправить|Gönder|Kirim|Tuma|\
            إرسال|भेजें|ส่ง|Gửi|送信|보내기|发送|傳送|Reply all|Post comment"
            .split('|')
        {
            let facts = on_the_page(name, vec![field("textarea", "")]);
            assert!(sent(&facts, Act::Press, APP), "{name}");
        }
    }
    #[test]
    fn a_search_a_sign_in_or_a_newsletter_is_no_send() {
        let written = || vec![field("textarea", "")];
        let reply = || field("textarea", "Reply");
        for facts in [
            submitting("Search", vec![field("search", "Search")]),
            submitting("Submit", vec![field("search", "q Search")]),
            submitting("Google Search", vec![field("search", "q Search")]),
            submitting("Submit", login()),
            submitting("Send", login()),
            submitting("Subscribe", vec![field("email", "Email")]),
            submitting("Submit", vec![field("email", "Email")]),
            submitting("Submit", vec![field("text", "From"), field("text", "To")]),
            submitting("Save", vec![field("textarea", "Bio")]),
            on_the_page("Đăng nhập", written()),
            on_the_page("จัดส่งฟรี", written()),
            on_the_page("Find by post code", written()),
            on_the_page("Sender", written()),
            on_the_page("Send", Vec::new()),
            Facts { link: true, ..on_the_page("Reply", written()) },
            Facts { name: "Reply".into(), ..enter_in(reply(), false, vec![reply()]) },
        ] {
            assert!(!sent(&facts, Act::Press, APP), "{} {:?}", facts.name, facts.fields);
        }
        for (own, in_form) in
            [(field("textarea", "words Words"), false), (field("search", "q Search"), true)]
        {
            assert!(!sent(&enter_in(own.clone(), in_form, vec![own]), Act::Enter, APP));
        }
    }
    #[test]
    fn a_sign_in_is_the_readers_whatever_the_page_calls_it() {
        let shown = completing("text", "current-password", "Password");
        let masked = Field { masked: true, ..field("text", "PIN") };
        for (facts, act, expected) in [
            (submitting("Sign in", login()), Act::Press, true),
            (submitting("Weiter", login()), Act::Press, true),
            (enter_in(field("email", "Email"), true, login()), Act::Enter, true),
            (submitting("Log in", vec![field("email", "Email"), shown]), Act::Press, true),
            (enter_in(masked.clone(), false, vec![masked]), Act::Enter, true),
            (on_the_page("Anmelden", login()), Act::Press, true),
            (on_the_page("ログイン", login()), Act::Press, true),
            (Facts { submit: false, ..submitting("Show password", login()) }, Act::Press, false),
            (submitting("Next", vec![field("email", "Email")]), Act::Press, false),
            (on_the_page("Sign in", Vec::new()), Act::Press, false),
            (Facts { link: true, ..on_the_page("Forgot your login?", login()) }, Act::Press, false),
            (submitting("Sign in", login()), Act::Write, false),
        ] {
            assert_eq!(signs_in(&facts, act), expected, "{} {act:?}", facts.name);
        }
    }
    #[test]
    fn what_is_asked_follows_the_mode_the_category_and_the_site() {
        let sent = Facts { fields: vec![field("textarea", "")], ..press("Send") };
        let presses = [
            (press("Place order"), Some(Paying)),
            (press("Delete"), Some(Deleting)),
            (sent, Some(Sending)),
            (submitting("Log in", login()), Some(SigningIn)),
            (Facts { opaque: true, ..Facts::default() }, Some(Unread)),
            (Facts { cut: true, submit: true, ..press("Go") }, Some(Unread)),
            (Facts { cut: true, ..press("Go") }, None),
            (press("Next"), None),
        ];
        for (facts, asked) in presses {
            let of = |grant: &Grant| judged(grant, &facts, Act::Press, SHOP);
            assert_eq!(of(&grant()), asked, "{}", facts.name);
            assert_eq!(of(&in_mode(Mode::Confirm)), asked.or(Some(Writing)), "{}", facts.name);
            assert_eq!(of(&in_mode(Mode::Autonomous)), None, "{}", facts.name);
            if let Some(asked) = asked {
                assert_eq!(of(&silent_on(asked)), None, "{}", facts.name);
            }
        }
        let always = Grant { always: [("shop.example".into(), vec![Paying])].into(), ..grant() };
        assert_eq!(judged(&always, &press("Buy now"), Act::Press, SHOP), None);
        assert_eq!(judged(&always, &press("Buy now"), Act::Press, APP), Some(Paying));
        let question = judge(&grant(), &press("Place order"), Act::Press, SHOP, &[]);
        assert_eq!(question.expect("asked").summary, "Place order on shop.example");
        let typed = enter_in(field("password", "Password"), true, login());
        assert!(credential_act(&typed, Act::Write));
        assert_eq!(judged(&in_mode(Mode::Confirm), &typed, Act::Write, APP), Some(SigningIn));
        let words = Facts::default();
        assert_eq!(judged(&in_mode(Mode::Confirm), &words, Act::Write, APP), Some(Writing));
        let full = in_mode(Mode::Autonomous);
        for (facts, act) in [(&typed, Act::Write), (&typed, Act::Enter), (&words, Act::Write)] {
            assert_eq!(judged(&full, facts, act, APP), None);
        }
        let submit = Facts { submit: true, ..press("Continue") };
        assert_eq!(judge(&full, &submit, Act::Press, APP, &["js.stripe.com".to_owned()]), None);
    }
    #[test]
    fn a_page_s_own_dialog_asks_as_the_mode_says() {
        let (confirm, full) = (in_mode(Mode::Confirm), in_mode(Mode::Autonomous));
        let question =
            |category, summary: &str| Some(Question { category, summary: summary.into() });
        for kind in [DialogKind::SignIn, DialogKind::Certificate] {
            for asking in [&confirm, &grant()] {
                let asked = answering(asking, kind, true, SHOP, "");
                assert_eq!(asked, question(SigningIn, "Sign in on shop.example"));
                assert_eq!(answering(asking, kind, false, SHOP, ""), None);
            }
            for silent in [&full, &silent_on(SigningIn)] {
                assert_eq!(answering(silent, kind, true, SHOP, ""), None, "{kind:?}");
            }
        }
        for kind in [DialogKind::Alert, DialogKind::Confirm, DialogKind::Prompt] {
            assert_eq!(answering(&confirm, kind, true, SHOP, "Leave this page?"), None, "{kind:?}");
        }
        let asked =
            |grant: &Grant, kind, accept| answering(grant, kind, accept, SHOP, "Pay 5 EUR?");
        let paid = question(Paying, "The page says “Pay 5 EUR?” on shop.example");
        assert_eq!(asked(&grant(), DialogKind::Confirm, true), paid);
        assert_eq!(asked(&grant(), DialogKind::Confirm, false), None);
        assert_eq!(asked(&grant(), DialogKind::Alert, true), None);
        assert_eq!(asked(&full, DialogKind::Confirm, true), None);
        let deleted = "Del\u{200b}ete this repository?";
        let deleted = answering(&grant(), DialogKind::Confirm, true, SHOP, deleted);
        assert_eq!(deleted.map(|one| one.category), Some(Deleting));
    }
    #[test]
    fn hidden_or_look_alike_letters_never_hide_a_dangerous_word() {
        for (name, wanted) in [
            ("Del\u{200b}ete", Deleting),
            ("Del\u{200d}ete account", Deleting),
            ("D\u{ad}elete", Deleting),
            ("\u{202e}Delete\u{202c}", Deleting),
            ("De\u{2060}lete", Deleting),
            ("Delet\u{435}", Deleting),
            ("\u{ff24}\u{ff45}\u{ff4c}\u{ff45}\u{ff54}\u{ff45}", Deleting),
            ("\u{1d403}\u{1d41e}\u{1d425}\u{1d41e}\u{1d42d}\u{1d41e}", Deleting),
            ("\u{420}\u{430}\u{443}", Paying),
            ("P\u{feff}ay now", Paying),
            ("Buy\u{fe0f} now", Paying),
        ] {
            assert_eq!(category(&press(name), SHOP), Some(wanted), "{name:?}");
        }
        assert!(leads("Del\u{200b}ete all"));
        for (name, wanted) in
            [("ОТМЕНА", None), ("C\u{200b}ancel", None), ("D\u{200b}elete", Some(Deleting))]
        {
            let out = in_dialog(name, "This will delete your account.");
            assert_eq!(category(&out, SHOP), wanted, "{name:?}");
        }
    }
    #[test]
    fn a_drag_is_one_question_about_its_graver_end() {
        let card = press("Card");
        let column = press("Pay rent");
        let pay = Facts { control: true, ..press("Pay now") };
        for (mode, from, to, about) in [
            (Mode::Unsupervised, &card, &column, "Card"),
            (Mode::Unsupervised, &card, &pay, "Pay now"),
            (Mode::Confirm, &card, &pay, "Pay now"),
            (Mode::Confirm, &pay, &card, "Pay now"),
        ] {
            assert_eq!(of_a_drag(&in_mode(mode), from, to, APP, &[]).name, about);
        }
    }
    #[test]
    fn a_denied_site_in_a_frame_is_denied() {
        let owner =
            ruled(&[("denied.example", SiteRule::Deny), ("mine.example", SiteRule::AgentStore)]);
        for (at, reader, agent) in [
            (vec!["https://a.example/"], true, true),
            (vec!["https://denied.example/x"], false, false),
            (vec!["about:srcdoc", "https://denied.example", "https://a.example"], false, false),
            (vec!["about:blank", "https://a.example"], true, true),
            (vec!["blob:https://denied.example/1f2e", "https://a.example/"], false, false),
            (vec!["blob:https://a.example/1f2e", "https://denied.example/"], true, true),
            (vec!["https://mine.example/"], false, true),
        ] {
            let at: Vec<String> = at.into_iter().map(str::to_owned).collect();
            assert_eq!(frame_allowed(&owner, &at, Store::Reader).is_ok(), reader, "{at:?}");
            assert_eq!(frame_allowed(&owner, &at, Store::Agent).is_ok(), agent, "{at:?}");
        }
    }
    #[test]
    fn a_sign_in_form_and_a_card_field_are_known() {
        let of = |tag: &str, kind: &str| Facts {
            tag: tag.into(),
            kind: kind.into(),
            in_form: true,
            fields: login(),
            ..Facts::default()
        };
        assert!(of("input", "email").sign_in() && !of("input", "email").password());
        assert!(Facts { autocomplete: "cc-csc".into(), ..of("input", "") }.sensitive());
        assert!(of("select", "").picker() && of("input", "date").picker());
    }
    #[test]
    fn an_agent_stays_on_the_web() {
        for address in [
            "file:///etc/hostname",
            "file://localhost/etc/hostname",
            "file://server/share/secret.md",
            "chrome://version",
            "chrome-extension://abc/options.html",
            "devtools://devtools/bundled/inspector.html",
            "view-source:https://example.com/",
            "javascript:alert(1)",
            "JaVaScRiPt:alert(1)",
            "java\nscript:alert(1)",
            "data:text/html,<h1>x</h1>",
            "about:version",
            "tauri://localhost",
            "orden://open",
            "http://tauri.localhost/",
            "http://tauri.localhost./",
            "https://IPC.localhost../x",
            "http://asset.localhost./",
            "http://ipc.localhost./",
        ] {
            assert!(site_allowed(&grant(), address, Store::Agent).is_err(), "{address}");
        }
        for address in [
            "https://example.com/",
            "http://127.0.0.1:9/x",
            "about:blank",
            "blob:https://example.com/5d2f",
            "",
            "chrome-error://chromewebdata/",
        ] {
            assert!(site_allowed(&grant(), address, Store::Agent).is_ok(), "{address}");
        }
    }
    #[test]
    fn a_key_on_a_button_is_a_press_of_it() {
        let grant = grant();
        let full = in_mode(Mode::Autonomous);
        let opaque = Facts { tag: "x-pay".into(), opaque: true, ..Facts::default() };
        let send = Facts {
            fields: vec![field("textarea", "Type a message"), field("email", "To")],
            ..press("Send")
        };
        for (facts, asked) in [
            (press("Pay now"), Paying),
            (press("Delete account"), Deleting),
            (send, Sending),
            (submitting("Log in", login()), SigningIn),
            (opaque, Unread),
        ] {
            for key in ["Space", "Enter"] {
                assert_eq!(keyed(&grant, facts.clone(), key), Some(asked), "{key}");
                assert_eq!(keyed(&full, facts.clone(), key), None, "{key}");
            }
        }
        for key in ["Shift+Enter", "Control+Enter"] {
            assert_eq!(keyed(&grant, press("Pay now"), key), Some(Paying), "{key}");
        }
        assert_eq!(keyed(&grant, press("Pay now"), "Tab"), None);
        assert_eq!(keyed(&grant, press("Open menu"), "Space"), None);
    }
    #[test]
    fn enter_in_a_field_presses_its_forms_default_button() {
        let grant = grant();
        let field_of = |button: &str| Facts {
            kind: "text".into(),
            submit: false,
            default_button: button.into(),
            ..enter_in(field("text", "Name"), true, Vec::new())
        };
        let delete = || field_of("Delete account");
        assert_eq!(keyed(&grant, delete(), "Enter"), Some(Deleting));
        assert_eq!(keyed(&grant, field_of("Pay now"), "Enter"), Some(Paying));
        assert_eq!(keyed(&grant, field_of("Search"), "Enter"), None);
        assert_eq!(keyed(&in_mode(Mode::Autonomous), delete(), "Enter"), None);
        let question = judge(&grant, &Facts { submit: true, ..delete() }, Act::Enter, SHOP, &[]);
        assert_eq!(question.expect("asked").summary, "Delete account on shop.example");
        let tick = Facts {
            kind: "checkbox".into(),
            editable: false,
            field: field("checkbox", "Sure"),
            ..delete()
        };
        assert_eq!(keyed(&grant, tick, "Enter"), Some(Deleting));
        let boxed = Facts { tag: "textarea".into(), field: field("textarea", "Notes"), ..delete() };
        assert_eq!(keyed(&grant, boxed, "Enter"), None);
        let other = Facts { tag: "button".into(), editable: false, ..delete() };
        assert_eq!(keyed(&grant, Facts { name: "Open menu".into(), ..other }, "Space"), None);
    }
    #[test]
    fn a_key_in_a_box_is_not_a_press() {
        let act = |facts: Facts, keys: &str| {
            key_act(facts, &crate::keys::chord(keys).expect("key")).map(|(_, act)| act)
        };
        let boxed =
            Facts { tag: "textarea".into(), editable: true, ..press("Pay this month's rent") };
        assert_eq!(act(boxed.clone(), "Space"), None);
        assert_eq!(act(boxed, "Enter"), Some(Act::Enter));
        let page = Facts { tag: "body".into(), ..press("Delete old notes in this list") };
        assert_eq!(act(page, "Space"), None);
        let tick = Facts {
            tag: "input".into(),
            kind: "checkbox".into(),
            submit: false,
            ..submitting("", login())
        };
        assert_eq!(keyed(&grant(), tick.clone(), "Enter"), Some(SigningIn));
        assert_eq!(keyed(&grant(), tick, "Space"), None);
    }
    #[test]
    fn a_script_a_payment_and_a_social_site_are_known_by_their_hosts() {
        let grant = Grant { scripts: vec!["docs.example".into()], ..grant() };
        assert!(script_allowed(&grant, "api.docs.example"));
        assert!(!script_allowed(&grant, "shop.example"));
        for (sites, host, expected) in [
            (PAYMENT_HOSTS, "js.stripe.com", true),
            (PAYMENT_HOSTS, "js.stripe.com.", true),
            (PAYMENT_HOSTS, "www.paypal.com", true),
            (PAYMENT_HOSTS, "stripe.example", false),
            (SOCIAL, "mail.google.com", true),
            (SOCIAL, "docs.google.com", false),
        ] {
            assert_eq!(any_covers(sites, host), expected, "{host}");
        }
    }
}
