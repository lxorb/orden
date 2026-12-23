use orden_base::kept::Kept;
use orden_base::letters::{dashed, within};
use serde::{Deserialize, Serialize};

use crate::types::{Server, Transport};

const LONGEST_ID: usize = 24;
const OWN: [&str; 1] = ["orden"];
#[derive(Serialize, Deserialize)]
pub struct Servers {
    #[serde(default)]
    pub servers: Vec<Server>,
}
pub static SERVERS: Kept<Servers> =
    Kept::new("mcp-servers.json", |_, _| Servers { servers: Vec::new() });
pub fn valid_id(id: &str) -> bool {
    !OWN.contains(&id)
        && (1..=LONGEST_ID).contains(&id.len())
        && id.bytes().all(|one| one.is_ascii_lowercase() || one.is_ascii_digit() || one == b'-')
}
pub fn new_id(name: &str, taken: impl Fn(&str) -> bool) -> String {
    let taken = |id: &str| OWN.contains(&id) || taken(id);
    let mut slug = dashed(name, LONGEST_ID);
    if slug.is_empty() {
        slug.push_str("server");
    }
    if !taken(&slug) {
        return slug;
    }
    (2_u32..=9999)
        .map(|count| {
            let tail = format!("-{count}");
            let room = LONGEST_ID - tail.len();
            format!("{}{tail}", within(&slug, room).trim_end_matches('-'))
        })
        .find(|candidate| !taken(candidate))
        .unwrap_or_default()
}
pub fn checked(server: &Server) -> Result<(), String> {
    if OWN.contains(&server.id.as_str()) {
        return Err(format!("{} names Orden's own tools, so no server takes it", server.id));
    }
    if !valid_id(&server.id) {
        return Err("a server's id is up to 24 small letters, digits and dashes".to_owned());
    }
    if server.name.trim().is_empty() {
        return Err("the server needs a name".to_owned());
    }
    match &server.transport {
        Transport::Stdio { command, env, .. } => {
            if command.trim().is_empty() {
                return Err("the server needs a command to run".to_owned());
            }
            if let Some(bad) = env.iter().find(|name| name.is_empty() || name.contains(['=', '\0']))
            {
                return Err(format!("'{bad}' cannot name an environment variable"));
            }
        }
        Transport::Http { url, headers } => {
            let parsed =
                reqwest::Url::parse(url).map_err(|_| format!("'{url}' is no web address"))?;
            if !matches!(parsed.scheme(), "http" | "https") {
                return Err(format!("'{url}' is no web address"));
            }
            if let Some(bad) = headers
                .iter()
                .find(|name| reqwest::header::HeaderName::from_bytes(name.as_bytes()).is_err())
            {
                return Err(format!("'{bad}' cannot name a header"));
            }
        }
    }
    Ok(())
}
