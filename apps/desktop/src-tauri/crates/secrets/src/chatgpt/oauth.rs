use std::fmt::Write as _;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use serde::Deserialize;
use sha2::{Digest, Sha256};

pub const AUTHORIZE: &str = "https://auth.openai.com/api/accounts/authorize";
pub const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
pub const CONFIGURATION: &str = "https://auth.openai.com/.well-known/openid-configuration";
pub const REGISTERING: &str = "dynamic_agent_client";
pub const RESOURCE: &str = "https://api.openai.com/v1";
pub const SCOPE: &str =
    "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
pub const NAME: &str = "Orden";
pub const CALLBACK_PATH: &str = "/auth/callback";
pub struct Attempt {
    pub verifier: String,
    pub state: String,
    pub nonce: String,
}
impl Attempt {
    pub fn from_random(random: &[u8; 96]) -> Self {
        Self {
            verifier: URL_SAFE_NO_PAD.encode(&random[..48]),
            state: URL_SAFE_NO_PAD.encode(&random[48..72]),
            nonce: URL_SAFE_NO_PAD.encode(&random[72..]),
        }
    }
    pub fn challenge(&self) -> String {
        URL_SAFE_NO_PAD.encode(Sha256::digest(self.verifier.as_bytes()))
    }
}
pub fn redirect(port: u16) -> String {
    format!("http://127.0.0.1:{port}{CALLBACK_PATH}")
}
pub fn encoded(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
    out
}
pub fn form(pairs: &[(&str, &str)]) -> String {
    pairs
        .iter()
        .map(|(name, value)| format!("{}={}", encoded(name), encoded(value)))
        .collect::<Vec<_>>()
        .join("&")
}
pub fn authorize_url(attempt: &Attempt, port: u16, host: &str, client: Option<&str>) -> String {
    let redirect = redirect(port);
    let challenge = attempt.challenge();
    let mut pairs = vec![
        ("response_type", "code"),
        ("client_id", client.unwrap_or(REGISTERING)),
        ("redirect_uri", redirect.as_str()),
        ("scope", SCOPE),
        ("resource", RESOURCE),
        ("state", attempt.state.as_str()),
        ("nonce", attempt.nonce.as_str()),
        ("code_challenge", challenge.as_str()),
        ("code_challenge_method", "S256"),
        ("ext_agent_host_id", host),
    ];
    if client.is_none() {
        pairs.push(("agent_name_hint", NAME));
    }
    format!("{AUTHORIZE}?{}", form(&pairs))
}
#[derive(Debug, Deserialize)]
pub struct Tokens {
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub id_token: Option<String>,
    #[serde(default)]
    pub expires_in: Option<u64>,
}
pub fn token_error(body: &[u8]) -> Option<String> {
    let value: serde_json::Value = serde_json::from_slice(body).ok()?;
    let error = value.get("error")?;
    let code = error.as_str().or_else(|| error.get("code").and_then(serde_json::Value::as_str))?;
    Some(code.to_owned())
}
pub fn grant_gone(code: &str) -> bool {
    matches!(
        code,
        "invalid_grant"
            | "invalid_refresh_token"
            | "token_expired"
            | "refresh_token_expired"
            | "refresh_token_reused"
            | "refresh_token_invalidated"
    )
}
pub fn email_in(id_token: &str) -> Option<String> {
    let payload = id_token.split('.').nth(1)?;
    let bytes = URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    let claims: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    claims.get("email").and_then(serde_json::Value::as_str).map(str::to_owned)
}
#[cfg(test)]
mod tests {
    use super::*;

    fn attempt() -> Attempt {
        let mut random = [0_u8; 96];
        for (at, byte) in random.iter_mut().enumerate() {
            *byte = u8::try_from(at).unwrap_or(0);
        }
        Attempt::from_random(&random)
    }
    #[test]
    fn a_first_sign_in_registers_with_the_app_s_name_and_host() {
        let url = authorize_url(&attempt(), 1455, "urn:uuid:x", None);
        assert!(url.starts_with("https://auth.openai.com/api/accounts/authorize?"));
        assert!(url.contains("client_id=dynamic_agent_client"));
        assert!(url.contains("agent_name_hint=Orden"));
        assert!(url.contains("ext_agent_host_id=urn%3Auuid%3Ax"));
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback"));
        assert!(url.contains("scope=openid%20profile%20email%20offline_access%20resource.invoke%20chatgpt.tokens.use.direct"));
        assert!(url.contains("resource=https%3A%2F%2Fapi.openai.com%2Fv1"));
        assert!(url.contains("code_challenge_method=S256"));
    }
    #[test]
    fn a_later_sign_in_is_the_issued_client() {
        let url = authorize_url(&attempt(), 50123, "urn:uuid:x", Some("oaiapp_1"));
        assert!(url.contains("client_id=oaiapp_1"));
        assert!(!url.contains("dynamic_agent_client"));
        assert!(url.contains("127.0.0.1%3A50123"));
    }
    #[test]
    fn the_challenge_is_s256_of_the_verifier() {
        let example = Attempt {
            verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk".to_owned(),
            state: String::new(),
            nonce: String::new(),
        };
        assert_eq!(example.challenge(), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        assert!(attempt().verifier.len() >= 43);
    }
    #[test]
    fn an_id_token_names_whose_plan_it_is() {
        let payload = URL_SAFE_NO_PAD.encode(br#"{"email":"reader@example.com","sub":"x"}"#);
        assert_eq!(email_in(&format!("h.{payload}.s")), Some("reader@example.com".to_owned()));
        assert_eq!(email_in("not a token"), None);
    }
    #[test]
    fn a_refresh_that_is_gone_is_told_from_one_that_failed() {
        assert_eq!(token_error(br#"{"error":"invalid_grant"}"#).as_deref(), Some("invalid_grant"));
        assert_eq!(
            token_error(br#"{"error":{"code":"token_expired","message":"x"}}"#).as_deref(),
            Some("token_expired")
        );
        assert!(grant_gone("invalid_grant"));
        assert!(!grant_gone("invalid_client"));
        assert_eq!(token_error(b"<html>"), None);
    }
}
