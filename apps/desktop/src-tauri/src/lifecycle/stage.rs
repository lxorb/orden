use std::collections::HashSet;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Then {
    Install,
    End,
    Again,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Stage {
    #[default]
    Running,
    Asking(Then),
    Leaving(Then),
    Cut(Then),
}
impl Stage {
    pub fn asked(self, then: Then) -> Self {
        match self {
            Self::Running => Self::Asking(then),
            Self::Asking(was) if was != then => Self::Asking(Then::End),
            Self::Asking(_) | Self::Leaving(_) | Self::Cut(_) => self,
        }
    }
    pub fn left(self) -> Self {
        match self {
            Self::Running => Self::Leaving(Then::Install),
            Self::Asking(then) | Self::Leaving(then) => Self::Leaving(then),
            Self::Cut(_) => self,
        }
    }
    pub fn has_left(self) -> bool {
        matches!(self, Self::Leaving(_) | Self::Cut(_))
    }
    fn then(self) -> Then {
        match self {
            Self::Running => Then::Install,
            Self::Asking(then) | Self::Leaving(then) | Self::Cut(then) => then,
        }
    }
    pub fn installs(self) -> bool {
        self.then() == Then::Install && !matches!(self, Self::Cut(_))
    }
    pub fn starts_again(self) -> bool {
        self.then() == Then::Again
    }
}
#[derive(Default)]
pub struct Quit {
    pub stage: Stage,
    pub installing: bool,
    pub unsettled: HashSet<String>,
    closing: HashSet<String>,
}
impl Quit {
    pub fn may_install(&mut self, closing: Option<&str>, others: &[String], windows: bool) -> bool {
        self.closing.extend(closing.map(str::to_owned));
        let last = closing.is_none()
            || matches!(self.stage, Stage::Asking(_))
            || others.iter().all(|other| self.closing.contains(other));
        let may = self.stage.installs() && !self.installing && (last || !windows);
        self.installing |= may;
        may
    }
    pub fn gone(&mut self, label: &str) {
        self.closing.remove(label);
        self.unsettled.remove(label);
    }
    pub fn may_end_unasked(&self) -> bool {
        self.installing || self.stage.then() != Then::Install
    }
    pub fn cut(&mut self) -> Stage {
        let then = self.stage.then();
        std::mem::replace(&mut self.stage, Stage::Cut(then))
    }
    pub fn takes_the_start(&mut self) -> bool {
        let starts = self.stage.starts_again();
        if starts {
            self.stage = Stage::Leaving(Then::End);
        }
        starts
    }
}
#[cfg(test)]
mod tests {
    use super::{
        Quit,
        Stage::{Asking, Cut, Leaving, Running},
        Then::{Again, End, Install},
    };

    #[test]
    fn every_ask_in_every_stage() {
        for (stage, install, end, again) in [
            (Running, Asking(Install), Asking(End), Asking(Again)),
            (Asking(Install), Asking(Install), Asking(End), Asking(End)),
            (Asking(End), Asking(End), Asking(End), Asking(End)),
            (Asking(Again), Asking(End), Asking(End), Asking(Again)),
            (Leaving(Install), Leaving(Install), Leaving(Install), Leaving(Install)),
            (Leaving(End), Leaving(End), Leaving(End), Leaving(End)),
            (Leaving(Again), Leaving(Again), Leaving(Again), Leaving(Again)),
            (Cut(Install), Cut(Install), Cut(Install), Cut(Install)),
        ] {
            assert_eq!([Install, End, Again].map(|then| stage.asked(then)), [install, end, again]);
        }
    }
    #[test]
    fn only_a_restart_nobody_quit_starts_orden_again_and_only_a_persons_quit_installs() {
        assert_eq!(Running.left(), Leaving(Install));
        for then in [Install, End, Again] {
            for stage in [Asking(then), Asking(then).left(), Leaving(then).left()] {
                assert_eq!(
                    (stage.installs(), stage.starts_again()),
                    (then == Install, then == Again)
                );
            }
        }
        assert!(Running.installs() && !Running.starts_again());
    }
    #[test]
    fn on_windows_the_last_window_that_closes_installs_unless_all_are_asked_to() {
        let b = ["b".to_owned()];
        let mut quit = Quit::default();
        assert!(!quit.may_install(Some("a"), &b, true));
        assert!(quit.may_install(Some("b"), &["a".to_owned()], true));
        let mut again = Quit::default();
        assert!(!again.may_install(Some("a"), &b, true));
        again.unsettled = ["a".to_owned()].into();
        again.gone("a");
        assert!(again.unsettled.is_empty());
        assert!(!again.may_install(Some("b"), &["a".to_owned()], true));
        assert!(again.may_install(None, &["a".to_owned()], true));
        let mut asked = Quit { stage: Asking(Install), ..Quit::default() };
        assert!(asked.may_install(Some("a"), &b, true));
        assert!(Quit::default().may_install(Some("a"), &b, false));
    }
    #[test]
    fn one_installer_runs_at_a_time_and_none_starts_in_a_quit_that_installs_nothing_or_was_cut() {
        for (stage, may) in
            [(Running, true), (Asking(Install), true), (Asking(End), false), (Asking(Again), false)]
        {
            let mut quit = Quit { stage, ..Quit::default() };
            assert_eq!(quit.may_end_unasked(), !may);
            assert_eq!([(); 2].map(|()| quit.may_install(None, &[], true)), [may, false]);
            assert!(quit.may_end_unasked());
            quit.installing = false;
            assert_eq!(quit.may_end_unasked(), !may);
            assert_eq!(quit.cut(), stage);
            assert_eq!(quit.stage.left(), quit.stage);
            assert_eq!(quit.may_end_unasked(), !may);
            let starts = [(); 2].map(|()| quit.takes_the_start());
            assert_eq!(starts, [stage == Asking(Again), false]);
            assert!(!quit.may_install(None, &[], true));
        }
    }
}
