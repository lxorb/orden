use serde::Serialize;
use std::net::{IpAddr, ToSocketAddrs as _};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::time::Duration;
use tauri::{AppHandle, Manager as _, Url};

pub const SCRIPT: &str = include_str!("web_load.js");
pub const BINDING: &str = "ordenPainted";
const SLOW: Duration = Duration::from_secs(5);
const SAVES: Duration = Duration::from_secs(1);
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Why {
    Offline,
    Unknown,
    Refused,
    Broken,
    Unreachable,
    Slow,
    Certificate,
    Blocked,
    Loops,
    Download,
    Stopped,
    Empty,
    Other,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "at", rename_all = "lowercase")]
pub enum Load {
    Waiting,
    Slow { url: String, over: bool },
    Shown { more: bool },
    Failed { url: String, why: Why },
    Crashed,
}
impl Why {
    fn of(code: i32) -> Option<Self> {
        Some(match code {
            0 | -1 | -3 | -301 | -302 => return None,
            -106 | -21 => Self::Offline,
            -105 | -137 | -6 => Self::Unknown,
            -7 | -118 => Self::Slow,
            -102 => Self::Refused,
            -101 | -100 | -15 | -324 | -337 | -352 | -356..=-354 => Self::Broken,
            -104 | -108 | -109 => Self::Unreachable,
            -107 | -113 | -501 | -299..=-200 => Self::Certificate,
            -10 | -20 | -22 | -27 | -138 | -111 | -115 | -120 | -121 | -127 | -130 | -131
            | -136 | -336 => Self::Blocked,
            -310 => Self::Loops,
            _ => Self::Other,
        })
    }
    fn at(self, url: &str) -> Self {
        match self {
            Self::Refused | Self::Broken | Self::Unreachable if turned_home(url) => Self::Blocked,
            why => why,
        }
    }
}
pub enum Heard {
    Built,
    Asked,
    Begins(String),
    Busy(bool),
    Commits,
    Paints,
    Fails,
    Lost { url: String, why: Why },
    Late(u32),
    Rests(u32),
    Stops,
    Saves,
    Dies,
}
#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Page {
    #[default]
    Bare,
    Old,
    New,
    Drawn,
}
#[derive(Default, PartialEq, Eq)]
enum Met {
    #[default]
    Nothing,
    File,
    Fault,
}
#[derive(Default)]
pub struct Loading {
    turn: u32,
    going: String,
    asked: bool,
    busy: bool,
    late: bool,
    page: Page,
    met: Met,
    end: Option<Load>,
    clock: Option<Sender<()>>,
}
impl Loading {
    pub fn load(&self) -> Load {
        match &self.end {
            Some(end) => end.clone(),
            None if self.page == Page::Drawn => Load::Shown { more: self.busy },
            None if self.late => {
                Load::Slow { url: self.going.clone(), over: self.page == Page::Old }
            }
            None => Load::Waiting,
        }
    }
    pub fn elsewhere(&self, here: Option<&Url>) -> Option<Url> {
        let going = Url::parse(&self.going).ok();
        match self.page {
            Page::Bare => going,
            Page::Old => going.filter(|going| Some(going) != here),
            Page::New | Page::Drawn => None,
        }
    }
    fn begins(&mut self, url: String) {
        let page = match self.page {
            Page::Bare | Page::New => Page::Bare,
            Page::Old | Page::Drawn => Page::Old,
        };
        if self.busy && self.page == page && !self.asked && self.end.is_none() {
            self.going = url;
            return;
        }
        *self = Self { turn: self.turn + 1, going: url, busy: true, page, ..Self::default() };
    }
    fn idle(&self) -> bool {
        self.turn > 0 && !self.busy && self.page != Page::Drawn && self.end.is_none()
    }
    fn rests(&mut self, otherwise: Why) {
        if self.page == Page::Bare {
            self.fail(otherwise);
        } else {
            (self.busy, self.page) = (false, Page::Drawn);
        }
    }
    fn fail(&mut self, why: Why) {
        self.busy = false;
        self.end = Some(Load::Failed { url: self.going.clone(), why });
    }
    fn goes_on(&mut self, heard: Heard) -> (bool, Option<Clock>) {
        let (turn, was, idle) = (self.turn, self.load(), self.idle());
        let begun = matches!(heard, Heard::Built);
        self.hear(heard);
        let next = if begun || self.turn != turn {
            Some((SLOW, Heard::Late(self.turn)))
        } else {
            (self.idle() && !idle).then_some((SAVES, Heard::Rests(self.turn)))
        };
        if self.page == Page::Drawn || self.end.is_some() {
            self.clock = None;
        }
        let clock = next.map(|(wait, then)| {
            let (stays, left) = channel();
            self.clock = Some(stays);
            (left, wait, then)
        });
        (self.load() != was, clock)
    }
    fn hear(&mut self, heard: Heard) {
        match heard {
            Heard::Asked => self.asked = true,
            Heard::Begins(url) => self.begins(url),
            Heard::Dies => self.end = Some(Load::Crashed),
            _ if self.end.is_some() => {}
            Heard::Late(turn) => self.late |= turn == self.turn,
            Heard::Stops if self.page == Page::New => self.fail(Why::Stopped),
            Heard::Stops => self.rests(Why::Stopped),
            _ if self.turn == 0 => {}
            Heard::Busy(true) => self.busy = true,
            Heard::Busy(false) if self.met == Met::Fault => {}
            Heard::Busy(false) if self.page == Page::Bare => self.busy = false,
            Heard::Busy(false) => self.rests(Why::Empty),
            Heard::Rests(turn) if turn == self.turn && self.idle() => {
                self.rests(if self.met == Met::File { Why::Download } else { Why::Empty });
            }
            Heard::Commits => {
                if matches!(self.page, Page::New | Page::Drawn) {
                    self.busy = false;
                    self.begins(String::new());
                }
                if self.page == Page::Old {
                    (self.turn, self.late) = (self.turn + 1, false);
                }
                self.page = Page::New;
            }
            Heard::Paints if self.page == Page::Bare => self.page = Page::Old,
            Heard::Paints if self.page == Page::New => self.page = Page::Drawn,
            Heard::Fails => self.met = Met::Fault,
            Heard::Lost { url, why } if self.met == Met::Fault => {
                self.end = Some(Load::Failed { url, why });
            }
            Heard::Saves if self.met == Met::Nothing => self.met = Met::File,
            Heard::Built | Heard::Rests(_) | Heard::Lost { .. } | Heard::Paints | Heard::Saves => {}
        }
    }
}
fn turned_home(url: &str) -> bool {
    let Some(host) = Url::parse(url).ok().and_then(|url| url.host_str().map(str::to_owned)) else {
        return false;
    };
    let home = |ip: IpAddr| ip.is_loopback() || ip.is_unspecified();
    if host == "localhost" || host.ends_with(".localhost") || host.parse().is_ok_and(home) {
        return false;
    }
    let (said, waiting) = channel();
    orden_base::lane::aside(move || {
        let found = (host.as_str(), 0).to_socket_addrs().ok();
        let _ = said.send(found.is_some_and(|mut all| all.any(|one| home(one.ip()))));
    });
    waiting.recv_timeout(Duration::from_secs(1)).unwrap_or(false)
}
type Clock = (Receiver<()>, Duration, Heard);
pub fn hears(app: &AppHandle, label: &str, heard: Heard) {
    let told = crate::open_page::of(label, |page| page.loading.goes_on(heard));
    let Some((changed, clock)) = told else {
        return;
    };
    if let Some((left, wait, then)) = clock {
        let (app, label) = (app.clone(), label.to_owned());
        orden_base::lane::aside(move || {
            if left.recv_timeout(wait) == Err(RecvTimeoutError::Timeout) {
                hears(&app, &label, then);
            }
        });
    }
    if let (true, Some(view)) = (changed, app.get_webview(label)) {
        crate::web_tabs::say(app, &view, "", None);
    }
}
pub fn failed(app: &AppHandle, label: &str, url: &str, code: i32) {
    let Some(why) = Why::of(code) else {
        return;
    };
    hears(app, label, Heard::Fails);
    let (app, label, url) = (app.clone(), label.to_owned(), url.to_owned());
    orden_base::lane::aside(move || {
        let why = why.at(&url);
        hears(&app, &label, Heard::Lost { url, why });
    });
}
#[cfg(test)]
mod tests {
    use super::{Heard, Load, Loading, Url, Why, BINDING, SCRIPT, SLOW};
    use std::sync::mpsc::TryRecvError;

    const HERE: &str = "https://a.example/";
    fn begins() -> Heard {
        Heard::Begins(HERE.into())
    }
    fn lost(why: Why) -> Heard {
        Heard::Lost { url: HERE.into(), why }
    }
    fn heard(all: impl IntoIterator<Item = Heard>) -> Loading {
        let mut loading = Loading::default();
        for one in all {
            loading.hear(one);
        }
        loading
    }
    fn after(all: impl IntoIterator<Item = Heard>) -> Load {
        heard(all).load()
    }
    fn failed(why: Why) -> Load {
        Load::Failed { url: HERE.into(), why }
    }
    fn slow(over: bool) -> Load {
        Load::Slow { url: HERE.into(), over }
    }
    fn stands() -> [Heard; 4] {
        [begins(), Heard::Commits, Heard::Paints, Heard::Busy(false)]
    }
    #[test]
    fn a_load_ends_with_the_page_or_with_the_reason() {
        let more = [begins(), Heard::Commits, Heard::Paints];
        assert_eq!(after(more), Load::Shown { more: true });
        assert_eq!(after(stands()), Load::Shown { more: false });
        let bare = [begins(), Heard::Commits, Heard::Busy(false)];
        assert_eq!(after(bare), Load::Shown { more: false });
        let refused = [begins(), Heard::Fails, Heard::Busy(false), lost(Why::Refused)];
        assert_eq!(after(refused), failed(Why::Refused));
        let late_name =
            [begins(), Heard::Fails, Heard::Busy(false), Heard::Saves, lost(Why::Refused)];
        assert_eq!(after(late_name), failed(Why::Refused));
        assert_eq!(after([begins(), Heard::Busy(false)]), Load::Waiting);
        let empty = [begins(), Heard::Busy(false), Heard::Rests(1)];
        assert_eq!(after(empty), failed(Why::Empty));
        let saved = [begins(), Heard::Busy(false), Heard::Saves, Heard::Rests(1)];
        assert_eq!(after(saved), failed(Why::Download));
        let more = stands().into_iter().chain([begins(), Heard::Busy(false), Heard::Rests(2)]);
        assert_eq!(after(more), Load::Shown { more: false });
        assert_eq!(after([begins(), Heard::Stops]), failed(Why::Stopped));
        assert_eq!(after([begins(), Heard::Commits, Heard::Stops]), failed(Why::Stopped));
        assert_eq!(after([begins(), Heard::Dies]), Load::Crashed);
    }
    #[test]
    fn a_load_that_never_answers_says_so_and_whether_a_page_still_stands() {
        assert_eq!(after([Heard::Late(0)]), Load::Slow { url: String::new(), over: false });
        assert_eq!(after([begins(), Heard::Late(1)]), slow(false));
        let again = || stands().into_iter().chain([begins()]);
        assert_eq!(after(again()), Load::Waiting);
        assert_eq!(after(again().chain([Heard::Late(1)])), Load::Waiting);
        assert_eq!(after(again().chain([Heard::Late(2)])), slow(true));
        let bare = || again().chain([Heard::Late(2), Heard::Commits]);
        assert_eq!(after(bare()), Load::Waiting);
        assert_eq!(after(bare().chain([Heard::Late(2)])), Load::Waiting);
        assert_eq!(after(bare().chain([Heard::Late(3)])), slow(false));
        let first = [begins(), Heard::Late(1), Heard::Commits];
        assert_eq!(after(first), slow(false));
        assert_eq!(after(again().chain([Heard::Stops])), Load::Shown { more: false });
        assert_eq!(after(again().chain([Heard::Paints])), Load::Waiting);
        let dropped = again().chain([Heard::Busy(false), Heard::Busy(true), begins()]);
        assert_eq!(after(dropped.chain([Heard::Late(3)])), slow(true));
    }
    #[test]
    fn a_load_s_clock_stops_when_the_load_ends_or_another_begins() {
        let mut loading = Loading::default();
        let mut clock = |heard: Heard| loading.goes_on(heard).1;
        let (first, wait, _) = clock(Heard::Built).expect("a clock for a page just built");
        assert_eq!(wait, SLOW);
        let (second, ..) = clock(begins()).expect("a clock for each load");
        assert_eq!(first.try_recv(), Err(TryRecvError::Disconnected));
        assert!(clock(Heard::Commits).is_none());
        assert_eq!(second.try_recv(), Err(TryRecvError::Empty));
        assert!(clock(Heard::Paints).is_none());
        assert_eq!(second.try_recv(), Err(TryRecvError::Disconnected));
        let (third, ..) = clock(begins()).expect("a clock beside a page that stands");
        assert!(clock(Heard::Commits).is_some());
        assert_eq!(third.try_recv(), Err(TryRecvError::Disconnected));
    }
    #[test]
    fn a_reload_goes_to_the_address_a_load_still_waits_for() {
        let elsewhere = |all: Vec<Heard>, here: &str| {
            heard(all).elsewhere(Url::parse(here).ok().as_ref()).map(String::from)
        };
        let then = |more: Heard| stands().into_iter().chain([begins(), more]).collect();
        let there = "https://b.example/";
        assert_eq!(elsewhere(vec![begins()], "about:blank"), Some(HERE.into()));
        assert_eq!(elsewhere(then(Heard::Late(2)), there), Some(HERE.into()));
        assert_eq!(elsewhere(then(Heard::Late(2)), HERE), None);
        assert_eq!(elsewhere(then(Heard::Stops), there), None);
        assert_eq!(elsewhere(stands().into(), HERE), None);
    }
    #[test]
    fn a_redirect_goes_on_with_the_same_wait_and_an_asked_page_starts_its_own() {
        let on = [begins(), begins(), Heard::Late(1)];
        assert_eq!(after(on), slow(false));
        let asked = [begins(), Heard::Asked, Heard::Busy(false), begins(), Heard::Late(1)];
        assert_eq!(after(asked), Load::Waiting);
        let within = [Heard::Asked, Heard::Busy(true), Heard::Busy(false)];
        assert_eq!(after(stands().into_iter().chain(within)), Load::Shown { more: false });
        let old = [begins(), Heard::Fails, Heard::Asked, begins(), lost(Why::Refused)];
        assert_eq!(after(old), Load::Waiting);
    }
    #[test]
    fn chromium_s_net_errors_are_read_as_what_they_mean() {
        for (code, why) in [
            (-3, None),
            (-302, None),
            (-106, Some(Why::Offline)),
            (-105, Some(Why::Unknown)),
            (-118, Some(Why::Slow)),
            (-102, Some(Why::Refused)),
            (-101, Some(Why::Broken)),
            (-109, Some(Why::Unreachable)),
            (-202, Some(Why::Certificate)),
            (-20, Some(Why::Blocked)),
            (-130, Some(Why::Blocked)),
            (-310, Some(Why::Loops)),
            (-379, Some(Why::Other)),
        ] {
            assert_eq!(Why::of(code), why, "{code}");
        }
        for own in ["http://127.0.0.1:9/", "http://localhost:9/", "http://[::1]:9/"] {
            assert_eq!(Why::Refused.at(own), Why::Refused, "{own}");
        }
    }
    #[test]
    fn the_script_tells_the_first_paint_once_from_the_top_document() {
        assert!(SCRIPT.contains(&format!("globalThis.{BINDING}")));
        assert!(SCRIPT.contains("window.top !== window"));
        assert!(SCRIPT.contains("first-contentful-paint"));
        assert!(SCRIPT.contains("if (told) return"));
    }
}
