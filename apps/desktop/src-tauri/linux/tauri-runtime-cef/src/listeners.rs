use std::{cell::RefCell, rc::Rc};

pub(crate) type Listener<E> = Box<dyn Fn(&E) + Send>;

type Kept<E> = Rc<dyn Fn(&E) + Send>;

pub(crate) struct Listeners<E>(Rc<RefCell<Vec<Kept<E>>>>);

impl<E> Clone for Listeners<E> {
  fn clone(&self) -> Self {
    Self(Rc::clone(&self.0))
  }
}

impl<E> Default for Listeners<E> {
  fn default() -> Self {
    Self(Rc::default())
  }
}

impl<E> Listeners<E> {
  pub(crate) fn add(&self, listener: Listener<E>) {
    self.0.borrow_mut().push(Rc::from(listener));
  }

  pub(crate) fn tell(&self, event: &E) {
    let now = self.0.borrow().clone();
    for listener in now {
      listener(event);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::Listeners;
  use std::sync::mpsc::channel;

  thread_local! {
    static WINDOW: std::cell::RefCell<Option<Listeners<u8>>> = const { std::cell::RefCell::new(None) };
  }

  fn window() -> Option<Listeners<u8>> {
    WINDOW.with_borrow(Clone::clone)
  }

  #[test]
  fn a_listener_may_tell_add_and_close_while_it_is_told() {
    let (heard, all) = channel();
    let listeners = Listeners::default();
    WINDOW.set(Some(listeners.clone()));
    let first = heard.clone();
    listeners.add(Box::new(move |event| {
      first.send(("first", *event)).unwrap();
      if *event == 1 {
        let added = first.clone();
        let own = window().unwrap();
        own.add(Box::new(move |event| added.send(("added", *event)).unwrap()));
        own.tell(&2);
        WINDOW.set(None);
      }
    }));
    listeners.add(Box::new(move |event| heard.send(("last", *event)).unwrap()));

    window().unwrap().tell(&1);
    assert_eq!(
      all.try_iter().collect::<Vec<_>>(),
      [("first", 1), ("first", 2), ("last", 2), ("added", 2), ("last", 1)]
    );
    assert!(window().is_none());

    listeners.tell(&3);
    assert_eq!(
      all.try_iter().collect::<Vec<_>>(),
      [("first", 3), ("last", 3), ("added", 3)]
    );
  }
}
