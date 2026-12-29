use std::cell::{Cell, RefCell};

use webview2_com::Microsoft::Web::WebView2::Win32::*;
use windows::Win32::{
    Foundation::*,
    Graphics::Gdi::ScreenToClient,
    System::{Com::IDataObject, Ole::*, SystemServices::MODIFIERKEYS_FLAGS},
};
use windows_core::{implement, Interface, Ref, Result};

use crate::{push, Ev, Target, APP};

#[implement(IDropTarget)]
struct Drop {
    win: String,
    data: RefCell<Option<IDataObject>>,
    over: RefCell<Option<Target>>,
    said: Cell<u32>,
}

pub fn target(win: &str) -> IDropTarget {
    Drop { win: win.into(), data: RefCell::new(None), over: RefCell::new(None), said: Cell::new(0) }.into()
}

impl Drop {
    fn view(&self, target: &Target, at: &POINTL) -> Option<(ICoreWebView2CompositionController3, POINT)> {
        APP.with(|app| {
            let app = app.try_borrow().ok()?;
            let app = app.as_ref()?;
            let view = app.target(&self.win, target)?;
            let mut p = POINT { x: at.x, y: at.y };
            unsafe {
                let _ = ScreenToClient(app.wins.get(&self.win)?.hwnd, &mut p);
            }
            Some((view.comp.cast().ok()?, view.local(p)))
        })
    }

    fn now(&self) -> Target {
        APP.with(|app| app.try_borrow().ok().and_then(|a| a.as_ref()?.wins.get(&self.win).map(|w| w.over.clone()))).unwrap_or(Target::Ui)
    }

    fn ask(&self, at: &POINTL) {
        APP.with(|app| {
            if let Some(hwnd) = app.try_borrow().ok().and_then(|a| a.as_ref()?.wins.get(&self.win).map(|w| w.hwnd)) {
                let mut p = POINT { x: at.x, y: at.y };
                unsafe {
                    let _ = ScreenToClient(hwnd, &mut p);
                }
                push(Ev::Over(self.win.clone(), p));
            }
        });
    }

    fn leave_old(&self) {
        if let Some(old) = self.over.borrow_mut().take() {
            if let Some((comp, _)) = self.view(&old, &POINTL::default()) {
                unsafe {
                    let _ = comp.DragLeave();
                }
            }
        }
    }

    fn over(&self, keys: u32, at: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
        self.ask(at);
        let target = self.now();
        let allowed = unsafe { *effect };
        let mut out = allowed.0;
        let fresh = self.over.borrow().as_ref() != Some(&target);
        if fresh {
            self.leave_old();
        }
        if let Some((comp, p)) = self.view(&target, at) {
            unsafe {
                if fresh {
                    let entered = comp.DragEnter(self.data.borrow().as_ref(), keys, p, &mut out);
                    eprintln!("drag enters {target:?} at {p:?}, allowed {allowed:?}, says {out} {entered:?}");
                    entered?;
                    *self.over.borrow_mut() = Some(target);
                } else {
                    comp.DragOver(keys, p, &mut out)?;
                    if self.said.replace(out) != out {
                        eprintln!("over {target:?} at {p:?} it says {out}");
                    }
                }
            }
        }
        unsafe { *effect = DROPEFFECT(out) };
        Ok(())
    }
}

impl IDropTarget_Impl for Drop_Impl {
    fn DragEnter(&self, data: Ref<'_, IDataObject>, keys: MODIFIERKEYS_FLAGS, at: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
        *self.data.borrow_mut() = data.cloned();
        self.over(keys.0, at, effect)
    }

    fn DragOver(&self, keys: MODIFIERKEYS_FLAGS, at: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
        self.over(keys.0, at, effect)
    }

    fn DragLeave(&self) -> Result<()> {
        eprintln!("drag leaves");
        self.leave_old();
        self.data.borrow_mut().take();
        Ok(())
    }

    fn Drop(&self, data: Ref<'_, IDataObject>, keys: MODIFIERKEYS_FLAGS, at: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
        let target = self.over.borrow_mut().take().unwrap_or(Target::Ui);
        self.data.borrow_mut().take();
        if let Some((comp, p)) = self.view(&target, at) {
            unsafe {
                let mut out = (*effect).0;
                let dropped = comp.Drop(data.as_ref(), keys.0, p, &mut out);
                eprintln!("dropped on {target:?} at {p:?}, says {out} {dropped:?}");
                dropped?;
                *effect = DROPEFFECT(out);
            }
        }
        Ok(())
    }
}
