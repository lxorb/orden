use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread,
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use windows::{
    core::Interface,
    Win32::{
        Foundation::*,
        Graphics::{Direct3D::*, Direct3D11::*, Dxgi::Common::*, Dxgi::*, Gdi::*},
        UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
    },
};
use windows_core::Result;

#[derive(Default)]
pub struct Grab {
    running: Option<(Arc<AtomicBool>, thread::JoinHandle<Value>)>,
}

impl Grab {
    pub fn start(&mut self, origin: POINT, width: i32, y: i32) {
        self.stop();
        let stop = Arc::new(AtomicBool::new(false));
        let seen = stop.clone();
        let (ready, wait) = mpsc::channel();
        let handle = thread::spawn(move || record(origin, width, y, &seen, &ready).unwrap_or_else(|e| json!({ "error": e.to_string() })));
        let _ = wait.recv_timeout(Duration::from_secs(5));
        self.running = Some((stop, handle));
    }

    pub fn stop(&mut self) -> Value {
        match self.running.take() {
            Some((stop, handle)) => {
                stop.store(true, Ordering::SeqCst);
                handle.join().unwrap_or(Value::Null)
            }
            None => Value::Null,
        }
    }
}

fn output_at(at: POINT) -> Result<(IDXGIAdapter, IDXGIOutput1, POINT)> {
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
        for a in 0.. {
            let adapter = factory.EnumAdapters(a)?;
            for o in 0.. {
                let Ok(output) = adapter.EnumOutputs(o) else { break };
                let place = output.GetDesc()?.DesktopCoordinates;
                if place.left <= at.x && at.x < place.right && place.top <= at.y && at.y < place.bottom {
                    return Ok((adapter, output.cast()?, POINT { x: place.left, y: place.top }));
                }
            }
        }
        Err(E_FAIL.into())
    }
}

fn record(origin: POINT, width: i32, y: i32, stop: &AtomicBool, ready: &mpsc::Sender<()>) -> Result<Value> {
    unsafe {
        let (adapter, output, corner) = output_at(origin)?;
        let (mut device, mut context) = (None, None);
        D3D11CreateDevice(&adapter, D3D_DRIVER_TYPE_UNKNOWN, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context))?;
        let (device, context) = (device.expect("a device"), context.expect("a context"));
        let name = String::from_utf16_lossy(&adapter.GetDesc()?.Description).trim_end_matches('\0').to_string();
        let screen = output.DuplicateOutput(&device)?;
        let origin = POINT { x: origin.x - corner.x, y: origin.y - corner.y };
        let mut row = None;
        device.CreateTexture2D(
            &D3D11_TEXTURE2D_DESC {
                Width: width as u32,
                Height: 1,
                MipLevels: 1,
                ArraySize: 1,
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                Usage: D3D11_USAGE_STAGING,
                BindFlags: 0,
                CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                MiscFlags: 0,
            },
            None,
            Some(&mut row),
        )?;
        let row = row.expect("a texture");
        let start = Instant::now();
        let mut frames = Vec::new();
        let _ = ready.send(());
        while !stop.load(Ordering::SeqCst) && start.elapsed() < Duration::from_secs(20) {
            let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
            let mut resource = None;
            if screen.AcquireNextFrame(50, &mut info, &mut resource).is_err() {
                continue;
            }
            if info.LastPresentTime != 0 {
                if let Some(resource) = resource {
                    let texture: ID3D11Texture2D = resource.cast()?;
                    let line = (origin.y + y) as u32;
                    let area = D3D11_BOX { left: origin.x as u32, top: line, front: 0, right: (origin.x + width) as u32, bottom: line + 1, back: 1 };
                    context.CopySubresourceRegion(&row, 0, 0, 0, 0, &texture, 0, Some(&area));
                    let mut map = D3D11_MAPPED_SUBRESOURCE::default();
                    context.Map(&row, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
                    let pixels = std::slice::from_raw_parts(map.pData.cast::<u32>(), width as usize);
                    let mut runs: Vec<(u32, u32)> = Vec::new();
                    for p in pixels {
                        let colour = p & 0x00ffffff;
                        match runs.last_mut() {
                            Some((c, n)) if *c == colour => *n += 1,
                            _ => runs.push((colour, 1)),
                        }
                    }
                    context.Unmap(&row, 0);
                    frames.push(json!({ "at": start.elapsed().as_secs_f64() * 1000.0, "merged": info.AccumulatedFrames, "runs": runs }));
                }
            }
            let _ = screen.ReleaseFrame();
        }
        Ok(json!({ "adapter": name, "frames": frames }))
    }
}

pub fn shot(hwnd: HWND, path: &Path) -> bool {
    unsafe {
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return false;
        }
        let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(memory, bitmap.into());
        let _ = BitBlt(memory, 0, 0, w, h, Some(screen), rect.left, rect.top, SRCCOPY);
        SelectObject(memory, old);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() },
            ..Default::default()
        };
        let mut pixels = vec![0u8; (w * h * 4) as usize];
        GetDIBits(memory, bitmap, 0, h as u32, Some(pixels.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
        for p in pixels.chunks_exact_mut(4) {
            p.swap(0, 2);
            p[3] = 255;
        }
        let Ok(file) = std::fs::File::create(path) else { return false };
        let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), w as u32, h as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.write_header().and_then(|mut e| e.write_image_data(&pixels)).is_ok()
    }
}

pub fn input(origin: POINT, m: &Value) {
    let number = |k: &str| m[k].as_i64().unwrap_or(0) as i32;
    let mouse = |flags: MOUSE_EVENT_FLAGS, data: i32| INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: 0, dy: 0, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } } };
    let key = |vk: u16, scan: u16, flags: KEYBD_EVENT_FLAGS| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } };
    let mut list = Vec::new();
    match m["kind"].as_str().unwrap_or("") {
        "move" => unsafe {
            let _ = SetCursorPos(origin.x + number("x"), origin.y + number("y"));
            list.push(mouse(MOUSEEVENTF_MOVE, 0));
        },
        "down" => list.push(mouse(MOUSEEVENTF_LEFTDOWN, 0)),
        "up" => list.push(mouse(MOUSEEVENTF_LEFTUP, 0)),
        "rightdown" => list.push(mouse(MOUSEEVENTF_RIGHTDOWN, 0)),
        "rightup" => list.push(mouse(MOUSEEVENTF_RIGHTUP, 0)),
        "wheel" => list.push(mouse(MOUSEEVENTF_WHEEL, number("by"))),
        "text" => {
            for unit in m["text"].as_str().unwrap_or("").encode_utf16() {
                list.push(key(0, unit, KEYEVENTF_UNICODE));
                list.push(key(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
            }
        }
        "keys" => {
            let codes: Vec<u16> = m["codes"].as_array().into_iter().flatten().filter_map(|c| c.as_u64()).map(|c| c as u16).collect();
            list.extend(codes.iter().map(|c| key(*c, 0, KEYBD_EVENT_FLAGS(0))));
            list.extend(codes.iter().rev().map(|c| key(*c, 0, KEYEVENTF_KEYUP)));
        }
        _ => {}
    }
    unsafe {
        SendInput(&list, size_of::<INPUT>() as i32);
    }
}
