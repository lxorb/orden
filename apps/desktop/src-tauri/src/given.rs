use std::collections::VecDeque;

pub struct Given<T> {
    waiting: VecDeque<T>,
    back: VecDeque<T>,
    with: Vec<(u32, String, Option<T>)>,
    last: u32,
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
    pub fn add(&mut self, more: impl IntoIterator<Item = T>) {
        self.waiting.extend(more);
    }
    pub fn shown(&mut self, id: Option<u32>) {
        self.with.retain(|(one, ..)| Some(*one) != id);
    }
    pub fn take(&mut self, page: &str) -> Option<One<T>> {
        let again = self.back.pop_front();
        let first = if again.is_none() { self.waiting.pop_front() } else { None };
        let what = again.or_else(|| first.clone())?;
        self.last += 1;
        self.with.push((self.last, page.to_owned(), first));
        Some(One { id: self.last, what })
    }
}
#[cfg(desktop)]
impl<T> Given<T> {
    pub fn waits(&self) -> bool {
        !self.back.is_empty() || !self.waiting.is_empty()
    }
    pub fn is_over(&self) -> bool {
        !self.waits() && self.with.iter().all(|(_, _, what)| what.is_none())
    }
    pub fn page_gone(&mut self, page: &str) {
        self.gone(|at| at == page);
    }
    pub fn left(&mut self) -> Vec<T> {
        self.gone(|_| true);
        self.back.drain(..).chain(self.waiting.drain(..)).collect()
    }
    fn gone(&mut self, gone: impl Fn(&str) -> bool) {
        let (back, with): (Vec<_>, Vec<_>) =
            std::mem::take(&mut self.with).into_iter().partition(|(_, at, _)| gone(at));
        self.with = with;
        self.back.extend(back.into_iter().filter_map(|(_, _, what)| what));
    }
}
