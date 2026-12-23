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
}
impl Stage {
    pub fn asked(self, then: Then) -> Self {
        match self {
            Self::Running => Self::Asking(then),
            Self::Asking(was) if was != then => Self::Asking(Then::End),
            Self::Asking(_) | Self::Leaving(_) => self,
        }
    }
    pub fn left(self) -> Self {
        match self {
            Self::Running => Self::Leaving(Then::Install),
            Self::Asking(then) | Self::Leaving(then) => Self::Leaving(then),
        }
    }
    pub fn installs(self) -> bool {
        matches!(self, Self::Running | Self::Asking(Then::Install) | Self::Leaving(Then::Install))
    }
    pub fn starts_again(self) -> bool {
        matches!(self, Self::Asking(Then::Again) | Self::Leaving(Then::Again))
    }
}
#[cfg(test)]
mod tests {
    use super::{
        Stage::{Asking, Leaving, Running},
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
}
