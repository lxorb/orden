use std::ops::Range;
use std::sync::Arc;

use crate::pattern::Node;
use crate::turn::{Budget, Turn};

const MOST_STEPS: usize = 10_000;
const MOST_HELD: usize = 4 << 20;
const LARGEST_TABLE: usize = 1 << 28;

pub(crate) type Letters = [(char, char)];
enum Step {
    One { letters: Arc<Letters>, back: bool },
    Start,
    End,
    Border(bool),
    Called { group: usize, back: bool },
    Keep(usize),
    Clear(Range<usize>),
    Moved(usize),
    Split { split: usize, first: usize, second: usize },
    Jump(usize),
    Look { not: bool, after: usize },
    Done,
}
pub(crate) struct Pattern {
    steps: Vec<Step>,
    slots: usize,
    splits: usize,
    fold: bool,
}
impl Pattern {
    pub(crate) fn of(node: &Node, groups: &[&str], fold: bool) -> Option<Pattern> {
        let mut made = Pattern { steps: Vec::new(), slots: 2 * groups.len(), splits: 0, fold };
        made.emit(node, false, groups)?;
        made.add(Step::Done)?;
        let has = |one: fn(&Step) -> bool| made.steps.iter().any(one);
        let looks = has(|step| matches!(step, Step::Look { .. }));
        if has(|step| matches!(step, Step::Called { .. }))
            || (looks && has(|step| matches!(step, Step::Moved(_))))
        {
            made.splits = 0;
        }
        Some(made)
    }
    fn add(&mut self, step: Step) -> Option<usize> {
        let at = self.steps.len();
        self.steps.push(step);
        (at < MOST_STEPS).then_some(at)
    }
    fn put(&mut self, at: usize, step: Step) {
        if let Some(held) = self.steps.get_mut(at) {
            *held = step;
        }
    }
    fn split(&mut self, at: usize, first: usize, second: usize) {
        self.put(at, Step::Split { split: self.splits, first, second });
        self.splits += 1;
    }
    fn emit(&mut self, node: &Node, back: bool, groups: &[&str]) -> Option<()> {
        match node {
            Node::One(letters) => self.add(Step::One { letters: Arc::clone(letters), back })?,
            Node::Start => self.add(Step::Start)?,
            Node::End => self.add(Step::End)?,
            Node::Border(is) => self.add(Step::Border(*is))?,
            Node::Called(group) if *group <= groups.len() => {
                self.add(Step::Called { group: *group, back })?
            }
            Node::Called(_) => return None,
            Node::Named(name) => {
                let group = groups.iter().position(|one| one == name)? + 1;
                self.add(Step::Called { group, back })?
            }
            Node::Either(branches) => return self.either(branches, back, groups),
            Node::Group(group, within) => {
                let (from, to) = (2 * group - 2, 2 * group - 1);
                let (first, last) = if back { (to, from) } else { (from, to) };
                self.add(Step::Keep(first))?;
                self.emit(within, back, groups)?;
                self.add(Step::Keep(last))?
            }
            Node::Look { behind, not, within } => {
                let look = self.add(Step::Done)?;
                self.emit(within, *behind, groups)?;
                let done = self.add(Step::Done)?;
                self.put(look, Step::Look { not: *not, after: done + 1 });
                done
            }
            Node::Repeat { least, most, lazy, inside, within } => {
                let plain = matches!(**within, Node::One(..));
                let inside = 2 * inside.start..2 * inside.end;
                for _ in 0..*least {
                    if !plain {
                        self.add(Step::Clear(inside.clone()))?;
                    }
                    self.emit(within, back, groups)?;
                }
                let mut splits = Vec::new();
                for _ in 0..most.map_or(1, |most| most - least) {
                    splits.push(self.add(Step::Done)?);
                    if plain {
                        self.emit(within, back, groups)?;
                        continue;
                    }
                    let mark = (!within.moves()).then_some(self.slots);
                    if let Some(mark) = mark {
                        self.slots += 1;
                        self.add(Step::Keep(mark))?;
                    }
                    self.add(Step::Clear(inside.clone()))?;
                    self.emit(within, back, groups)?;
                    if let Some(mark) = mark {
                        self.add(Step::Moved(mark))?;
                    }
                }
                if let (None, Some(first)) = (most, splits.first()) {
                    self.add(Step::Jump(*first))?;
                }
                let after = self.steps.len();
                for at in splits {
                    let (first, second) = if *lazy { (after, at + 1) } else { (at + 1, after) };
                    self.split(at, first, second);
                }
                after
            }
        };
        Some(())
    }
    fn either(&mut self, branches: &[Vec<Node>], back: bool, groups: &[&str]) -> Option<()> {
        let mut ends = Vec::new();
        for (at, branch) in branches.iter().enumerate() {
            let split = if at + 1 < branches.len() { Some(self.add(Step::Done)?) } else { None };
            let mut each: Vec<&Node> = branch.iter().collect();
            if back {
                each.reverse();
            }
            for one in each {
                self.emit(one, back, groups)?;
            }
            if let Some(split) = split {
                let end = self.add(Step::Done)?;
                self.split(split, split + 1, end + 1);
                ends.push(end);
            }
        }
        let after = self.steps.len();
        for end in ends {
            self.put(end, Step::Jump(after));
        }
        Some(())
    }
    pub(crate) fn spans(&self, text: &str, budget: &Budget) -> Vec<Range<usize>> {
        let table = Some(self.splits.saturating_mul(text.len() + 1));
        let table = table.filter(|table| *table <= LARGEST_TABLE).unwrap_or(0).div_ceil(64);
        let left = budget.left.replace(0).saturating_sub(self.slots + table);
        if left == 0 {
            return Vec::new();
        }
        let mut run = Run {
            pattern: self,
            text,
            slots: vec![None; self.slots],
            held: Vec::new(),
            failed: vec![0; table],
            left,
            turn: &budget.turn,
        };
        let mut found = Vec::new();
        let mut from = 0;
        while from <= text.len() {
            let Ok(end) = run.end(from) else {
                return found;
            };
            found.extend(end.map(|end| from..end));
            from = match end {
                Some(end) if end > from => end,
                _ => run.past(from, false).map_or(text.len() + 1, |(_, next)| next),
            };
        }
        budget.left.set(run.left);
        found
    }
}
enum Held {
    Slot(u32, Option<u32>),
    Try(u32, u32),
    Tried(u32, u32),
    Look(u32, u32),
    Not(u32, u32),
}
const _: () = assert!(MOST_HELD * size_of::<Held>() <= 48 << 20);
struct Spent;
struct Run<'a> {
    pattern: &'a Pattern,
    text: &'a str,
    slots: Vec<Option<usize>>,
    held: Vec<Held>,
    failed: Vec<u64>,
    left: usize,
    turn: &'a Turn,
}
impl Run<'_> {
    fn end(&mut self, start: usize) -> Result<Option<usize>, Spent> {
        let pattern = self.pattern;
        let (mut step, mut at) = (0, start);
        loop {
            self.spend(1)?;
            let on = (step + 1, at);
            let next = match pattern.steps.get(step) {
                Some(Step::One { letters, back }) => self
                    .past(at, *back)
                    .filter(|(letter, _)| holds(letters, *letter))
                    .map(|(_, to)| (step + 1, to)),
                Some(Step::Start) => (at == 0).then_some(on),
                Some(Step::End) => (at == self.text.len()).then_some(on),
                Some(Step::Border(is)) => {
                    ((self.in_a_word(at, true) != self.in_a_word(at, false)) == *is).then_some(on)
                }
                Some(Step::Called { group, back }) => {
                    self.said_again(*group, *back, at)?.map(|to| (step + 1, to))
                }
                Some(Step::Keep(slot)) => {
                    self.keep(*slot, Some(at));
                    Some(on)
                }
                Some(Step::Clear(slots)) => {
                    self.spend(slots.len())?;
                    slots.clone().for_each(|slot| self.keep(slot, None));
                    Some(on)
                }
                Some(Step::Moved(slot)) => (self.slot(*slot) != Some(at)).then_some(on),
                Some(&Step::Split { split, first, .. }) => {
                    let (word, bit) = self.place(split, at);
                    let open = self.failed.get(word).is_none_or(|failed| failed & bit == 0);
                    open.then(|| {
                        self.held.push(Held::Try(short(step), short(at)));
                        (first, at)
                    })
                }
                Some(Step::Jump(to)) => Some((*to, at)),
                Some(Step::Look { not, after }) => {
                    let look = if *not { Held::Not } else { Held::Look };
                    self.held.push(look(short(*after), short(at)));
                    Some(on)
                }
                Some(Step::Done) | None => {
                    let a_look = |one: &Held| matches!(one, Held::Look(..) | Held::Not(..));
                    let look = self.held.iter().rposition(a_look);
                    let Some(look) = look else {
                        self.spend(self.slots.len())?;
                        self.held.clear();
                        self.slots.fill(None);
                        return Ok(Some(at));
                    };
                    self.looked(look)
                }
            };
            match next.or_else(|| self.back()) {
                Some(next) => (step, at) = next,
                None => return Ok(None),
            }
        }
    }
    fn place(&self, split: usize, at: usize) -> (usize, u64) {
        let place = at * self.pattern.splits + split;
        (place / 64, 1 << (place % 64))
    }
    fn spend(&mut self, steps: usize) -> Result<(), Spent> {
        self.left = self.left.saturating_sub(steps);
        if self.left == 0 || self.held.len() >= MOST_HELD || self.turn.over() {
            return Err(Spent);
        }
        Ok(())
    }
    fn past(&self, at: usize, back: bool) -> Option<(char, usize)> {
        if back {
            let letter = self.text.get(..at)?.chars().next_back()?;
            Some((letter, at - letter.len_utf8()))
        } else {
            let letter = self.text.get(at..)?.chars().next()?;
            Some((letter, at + letter.len_utf8()))
        }
    }
    fn in_a_word(&self, at: usize, back: bool) -> bool {
        self.past(at, back).is_some_and(|(one, _)| {
            one.is_ascii_alphanumeric()
                || one == '_'
                || (self.pattern.fold && matches!(one, '\u{17f}' | '\u{212a}'))
        })
    }
    fn said_again(&mut self, group: usize, back: bool, at: usize) -> Result<Option<usize>, Spent> {
        let (Some(from), Some(to)) = (self.slot(2 * group - 2), self.slot(2 * group - 1)) else {
            return Ok(Some(at));
        };
        self.spend(to.saturating_sub(from))?;
        let mut said = self.text.get(from..to).unwrap_or_default().chars();
        let mut here = at;
        while let Some(wanted) = if back { said.next_back() } else { said.next() } {
            match self.past(here, back) {
                Some((letter, next)) if self.same(letter, wanted) => here = next,
                _ => return Ok(None),
            }
        }
        Ok(Some(here))
    }
    fn same(&self, one: char, other: char) -> bool {
        one == other
            || (self.pattern.fold
                && (one.to_lowercase().eq(other.to_lowercase())
                    || one.to_uppercase().eq(other.to_uppercase())))
    }
    fn slot(&self, slot: usize) -> Option<usize> {
        self.slots.get(slot).copied().flatten()
    }
    fn keep(&mut self, slot: usize, now: Option<usize>) {
        if let Some(held) = self.slots.get_mut(slot).filter(|held| **held != now) {
            let was = std::mem::replace(held, now);
            self.held.push(Held::Slot(short(slot), was.map(short)));
        }
    }
    fn restore(&mut self, slot: u32, was: Option<u32>) {
        if let Some(held) = self.slots.get_mut(long(slot)) {
            *held = was.map(long);
        }
    }
    fn looked(&mut self, from: usize) -> Option<(usize, usize)> {
        let mut since = self.held.split_off(from).into_iter();
        if let Some(Held::Look(after, at)) = since.next() {
            self.held.extend(since.filter(|one| matches!(one, Held::Slot(..))));
            return Some((long(after), long(at)));
        }
        for one in since.rev() {
            if let Held::Slot(slot, was) = one {
                self.restore(slot, was);
            }
        }
        None
    }
    fn back(&mut self) -> Option<(usize, usize)> {
        while let Some(one) = self.held.pop() {
            match one {
                Held::Slot(slot, was) => self.restore(slot, was),
                Held::Try(step, at) => {
                    if let Some(&Step::Split { split, second, .. }) =
                        self.pattern.steps.get(long(step))
                    {
                        self.held.push(Held::Tried(short(split), at));
                        return Some((second, long(at)));
                    }
                }
                Held::Tried(split, at) => {
                    let (word, bit) = self.place(long(split), long(at));
                    if let Some(failed) = self.failed.get_mut(word) {
                        *failed |= bit;
                    }
                }
                Held::Look(..) => {}
                Held::Not(after, at) => return Some((long(after), long(at))),
            }
        }
        None
    }
}
fn short(place: usize) -> u32 {
    u32::try_from(place).unwrap_or(u32::MAX)
}
fn long(place: u32) -> usize {
    place as usize
}
fn holds(letters: &Letters, one: char) -> bool {
    let after = letters.partition_point(|(_, last)| *last < one);
    letters.get(after).is_some_and(|(first, _)| *first <= one)
}
