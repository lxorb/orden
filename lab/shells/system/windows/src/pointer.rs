use webview2_com::Microsoft::Web::WebView2::Win32::*;
use windows::Win32::{
    Foundation::*,
    Graphics::Gdi::ScreenToClient,
    UI::{Input::Pointer::*, WindowsAndMessaging::*},
};
use windows_core::Result;

use crate::View;

#[derive(Clone, Copy)]
pub struct Touch {
    message: u32,
    base: POINTER_INFO,
    pen: Option<POINTER_PEN_INFO>,
    touch: Option<POINTER_TOUCH_INFO>,
    device: RECT,
    display: RECT,
    at: POINT,
}

pub fn read(hwnd: HWND, message: u32, id: u32) -> Option<Touch> {
    unsafe {
        let mut kind = POINTER_INPUT_TYPE::default();
        GetPointerType(id, &mut kind).ok()?;
        let (mut pen, mut touch) = (None, None);
        let base = if kind == PT_PEN {
            let mut info = POINTER_PEN_INFO::default();
            GetPointerPenInfo(id, &mut info).ok()?;
            pen = Some(info);
            info.pointerInfo
        } else if kind == PT_TOUCH {
            let mut info = POINTER_TOUCH_INFO::default();
            GetPointerTouchInfo(id, &mut info).ok()?;
            touch = Some(info);
            info.pointerInfo
        } else {
            return None;
        };
        let (mut device, mut display) = (RECT::default(), RECT::default());
        GetPointerDeviceRects(base.sourceDevice, &mut device, &mut display).ok()?;
        let mut at = base.ptPixelLocation;
        let _ = ScreenToClient(hwnd, &mut at);
        Some(Touch { message, base, pen, touch, device, display, at })
    }
}

impl Touch {
    pub fn at(&self) -> POINT {
        self.at
    }

    pub fn down(&self) -> bool {
        self.message == WM_POINTERDOWN
    }

    pub fn held(&self) -> bool {
        self.message == WM_POINTERUPDATE && self.base.pointerFlags.0 & POINTER_FLAG_INCONTACT.0 != 0
    }

    pub fn send(&self, env: &ICoreWebView2Environment3, view: &View) -> Result<()> {
        let to = view.local(self.at);
        let off = POINT { x: to.x - self.base.ptPixelLocation.x, y: to.y - self.base.ptPixelLocation.y };
        let ratio = |a: i32, b: i32| if b == 0 { 1.0 } else { a as f64 / b as f64 };
        let rx = ratio(self.device.right - self.device.left, self.display.right - self.display.left);
        let ry = ratio(self.device.bottom - self.device.top, self.display.bottom - self.display.top);
        let pixel = |p: POINT| POINT { x: p.x + off.x, y: p.y + off.y };
        let metric = |p: POINT| POINT { x: p.x + (off.x as f64 * rx) as i32, y: p.y + (off.y as f64 * ry) as i32 };
        let area = |r: RECT| RECT { left: r.left + off.x, top: r.top + off.y, right: r.right + off.x, bottom: r.bottom + off.y };
        let b = &self.base;
        unsafe {
            let info = env.CreateCoreWebView2PointerInfo()?;
            info.SetPointerKind(b.pointerType.0 as u32)?;
            info.SetPointerId(b.pointerId)?;
            info.SetFrameId(b.frameId)?;
            info.SetPointerFlags(b.pointerFlags.0)?;
            info.SetPointerDeviceRect(self.device)?;
            info.SetDisplayRect(self.display)?;
            info.SetPixelLocation(pixel(b.ptPixelLocation))?;
            info.SetHimetricLocation(metric(b.ptHimetricLocation))?;
            info.SetPixelLocationRaw(pixel(b.ptPixelLocationRaw))?;
            info.SetHimetricLocationRaw(metric(b.ptHimetricLocationRaw))?;
            info.SetTime(b.dwTime)?;
            info.SetHistoryCount(b.historyCount)?;
            info.SetInputData(b.InputData)?;
            info.SetKeyStates(b.dwKeyStates)?;
            info.SetPerformanceCount(b.PerformanceCount)?;
            info.SetButtonChangeKind(b.ButtonChangeType.0)?;
            if let Some(p) = &self.pen {
                info.SetPenFlags(p.penFlags)?;
                info.SetPenMask(p.penMask)?;
                info.SetPenPressure(p.pressure)?;
                info.SetPenRotation(p.rotation)?;
                info.SetPenTiltX(p.tiltX)?;
                info.SetPenTiltY(p.tiltY)?;
            }
            if let Some(t) = &self.touch {
                info.SetTouchFlags(t.touchFlags)?;
                info.SetTouchMask(t.touchMask)?;
                info.SetTouchContact(area(t.rcContact))?;
                info.SetTouchContactRaw(area(t.rcContactRaw))?;
                info.SetTouchOrientation(t.orientation)?;
                info.SetTouchPressure(t.pressure)?;
            }
            view.comp.SendPointerInput(COREWEBVIEW2_POINTER_EVENT_KIND(self.message as i32), &info)
        }
    }
}
