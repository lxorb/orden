use std::io::{BufRead as _, BufReader, ErrorKind, Write as _};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};

const LONGEST: Duration = Duration::from_secs(300);
#[derive(Debug, PartialEq, Eq)]
pub struct CameBack {
    pub code: String,
    pub client: Option<String>,
}
pub struct SigningIn<'a> {
    pub path: &'a str,
    pub state: &'a str,
    pub to: &'a str,
}
impl SigningIn<'_> {
    pub fn waited_for(
        &self,
        listener: &TcpListener,
        stopped: impl Fn() -> bool,
    ) -> Result<Option<CameBack>, String> {
        listener.set_nonblocking(true).map_err(|error| error.to_string())?;
        let started = Instant::now();
        while started.elapsed() < LONGEST {
            if stopped() {
                return Err("stopped".to_owned());
            }
            match listener.accept() {
                Ok((stream, _)) => {
                    if let Some(said) = self.answered(stream) {
                        return said.map(Some);
                    }
                }
                Err(error) if error.kind() == ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(100));
                }
                Err(error) => return Err(error.to_string()),
            }
        }
        Ok(None)
    }
    fn answered(&self, mut stream: TcpStream) -> Option<Result<CameBack, String>> {
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let mut line = String::new();
        BufReader::new(&stream).read_line(&mut line).ok()?;
        let said = self.read(&line);
        let (status, words) = match &said {
            Some(Ok(_)) => {
                ("200 OK", format!("Orden is signed in{}. This tab can be closed.", self.to))
            }
            Some(Err(_)) => ("200 OK", format!("Orden was not signed in{}.", self.to)),
            None => ("404 Not Found", String::new()),
        };
        let page = format!(
            "<!doctype html><meta charset=utf-8><title>Orden</title>\
             <p style=\"font:16px system-ui;margin:3em;text-align:center\">{words}</p>"
        );
        let _ = write!(
            stream,
            "HTTP/1.1 {status}\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{page}",
            page.len()
        );
        said
    }
    fn read(&self, line: &str) -> Option<Result<CameBack, String>> {
        let mut parts = line.split_whitespace();
        let (Some("GET"), Some(target)) = (parts.next(), parts.next()) else {
            return None;
        };
        let url = reqwest::Url::parse(&format!("http://localhost{target}")).ok()?;
        let said = |name: &str| {
            url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned())
        };
        if url.path() != self.path || said("state").as_deref() != Some(self.state) {
            return None;
        }
        if let Some(error) = said("error") {
            return Some(Err(said("error_description").unwrap_or(error)));
        }
        let code = said("code").filter(|one| !one.is_empty());
        let client = said("client_id").filter(|one| !one.is_empty());
        Some(
            code.map(|code| CameBack { code, client })
                .ok_or_else(|| "no code came back".to_owned()),
        )
    }
}
#[cfg(test)]
mod tests {
    use super::{CameBack, SigningIn};

    #[test]
    fn only_this_sign_in_s_callback_is_taken() {
        let read = |target: &str| {
            let signing_in = SigningIn { path: "/callback", state: "s1", to: "" };
            signing_in.read(&format!("GET {target} HTTP/1.1"))
        };
        let came = |client: Option<&str>| {
            Some(Ok(CameBack { code: "a/b".to_owned(), client: client.map(str::to_owned) }))
        };
        assert_eq!(read("/callback?code=a%2Fb&state=s1"), came(None));
        assert_eq!(read("/callback?code=a%2Fb&state=s1&client_id=app_9"), came(Some("app_9")));
        assert_eq!(read("/callback?code=a&state=other"), None);
        assert_eq!(read("/callback?code=a"), None);
        assert_eq!(read("/favicon.ico?state=s1"), None);
        let refused = |why: &str| Some(Err(why.to_owned()));
        assert_eq!(read("/callback?state=s1"), refused("no code came back"));
        assert_eq!(read("/callback?error=access_denied&state=s1"), refused("access_denied"));
        assert_eq!(
            read("/callback?error=access_denied&error_description=You+said+no&state=s1"),
            refused("You said no")
        );
    }
}
