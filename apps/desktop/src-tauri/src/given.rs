use orden_base::one_app::Ticket;
use std::collections::VecDeque;

pub struct Given<T> {
    waiting: VecDeque<Item<T>>,
    back: VecDeque<Item<T>>,
    with: Vec<(u32, String, Item<T>, bool)>,
    last: u32,
}
struct Item<T> {
    what: T,
    ticket: Option<Ticket>,
}
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
pub struct One<T> {
    id: u32,
    pub what: T,
}
impl<T> Default for Given<T> {
    fn default() -> Self {
        Self { waiting: VecDeque::new(), back: VecDeque::new(), with: Vec::new(), last: 0 }
    }
}
impl<T: Clone> Given<T> {
    pub fn add(&mut self, more: impl IntoIterator<Item = T>, ticket: Option<&Ticket>) {
        let item = |what| Item { what, ticket: ticket.cloned() };
        self.waiting.extend(more.into_iter().map(item));
    }
    pub fn shown(&mut self, id: Option<u32>) {
        for (_, _, item, _) in self.with.extract_if(.., |(one, ..)| Some(*one) == id) {
            item.ticket.iter().for_each(Ticket::done);
        }
    }
    pub fn take(&mut self, page: &str) -> Option<One<T>> {
        let again = !self.back.is_empty();
        let item = self.back.pop_front().or_else(|| self.waiting.pop_front())?;
        let what = item.what.clone();
        self.last += 1;
        self.with.push((self.last, page.to_owned(), item, again));
        Some(One { id: self.last, what })
    }
}
#[cfg(desktop)]
impl<T> Given<T> {
    pub fn waits(&self) -> bool {
        !self.back.is_empty() || !self.waiting.is_empty()
    }
    pub fn page_gone(&mut self, page: &str) {
        let gone = self.with.extract_if(.., |(_, at, ..)| *at == page);
        self.back.extend(gone.filter(|(.., again)| !again).map(|(_, _, item, _)| item));
    }
}
