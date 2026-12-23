use base64::Engine as _;

pub const SIDE: u32 = 64;
pub fn data_url(kind: &str, bytes: &[u8]) -> String {
    format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}
#[cfg(any(target_os = "linux", target_os = "windows", test))]
pub fn png_url(bytes: &[u8]) -> Option<String> {
    let (width, height) = png_size(bytes)?;
    if width <= SIDE && height <= SIDE {
        return Some(data_url("image/png", bytes));
    }
    let (rgba, width, height) = read_png(bytes)?;
    rgba_url(&rgba, width, height)
}
#[cfg(any(target_os = "linux", target_os = "windows", test))]
pub fn png_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.get(..8)? != b"\x89PNG\r\n\x1a\n" || bytes.get(12..16)? != b"IHDR" {
        return None;
    }
    let width = u32::from_be_bytes(bytes.get(16..20)?.try_into().ok()?);
    let height = u32::from_be_bytes(bytes.get(20..24)?.try_into().ok()?);
    Some((width, height))
}
#[cfg(any(target_os = "linux", target_os = "windows", test))]
fn read_png(bytes: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut pixels = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut pixels).ok()?;
    let (width, height) = (info.width, info.height);
    let count = usize::try_from(width).ok()? * usize::try_from(height).ok()?;
    let mut rgba = Vec::with_capacity(count * 4);
    for row in pixels.chunks(info.line_size).take(usize::try_from(height).ok()?) {
        match info.color_type {
            png::ColorType::Rgba => {
                rgba.extend_from_slice(&row[..usize::try_from(width).ok()? * 4]);
            }
            png::ColorType::Rgb => {
                for one in row.as_chunks::<3>().0.iter().take(usize::try_from(width).ok()?) {
                    rgba.extend_from_slice(&[one[0], one[1], one[2], u8::MAX]);
                }
            }
            png::ColorType::GrayscaleAlpha => {
                for one in row.as_chunks::<2>().0.iter().take(usize::try_from(width).ok()?) {
                    rgba.extend_from_slice(&[one[0], one[0], one[0], one[1]]);
                }
            }
            png::ColorType::Grayscale => {
                for &one in row.iter().take(usize::try_from(width).ok()?) {
                    rgba.extend_from_slice(&[one, one, one, u8::MAX]);
                }
            }
            png::ColorType::Indexed => return None,
        }
    }
    (rgba.len() == count * 4).then_some((rgba, width, height))
}
#[cfg(any(target_os = "linux", target_os = "windows", test))]
fn rgba_url(rgba: &[u8], width: u32, height: u32) -> Option<String> {
    let (w, h) = (usize::try_from(width).ok()?, usize::try_from(height).ok()?);
    if w == 0 || h == 0 || rgba.len() < w * h * 4 {
        return None;
    }
    let scale = (f64::from(SIDE) / f64::from(width.max(height))).min(1.0);
    let out_w = side_of(f64::from(width) * scale);
    let out_h = side_of(f64::from(height) * scale);
    let mut out = Vec::with_capacity(out_w * out_h * 4);
    for y in 0..out_h {
        let (top, bottom) = (y * h / out_h, ((y + 1) * h).div_ceil(out_h).min(h));
        for x in 0..out_w {
            let (left, right) = (x * w / out_w, ((x + 1) * w).div_ceil(out_w).min(w));
            let mut sum = [0_u64; 4];
            let mut count = 0_u64;
            for row in top..bottom {
                for column in left..right {
                    let at = (row * w + column) * 4;
                    let alpha = u64::from(rgba[at + 3]);
                    sum[0] += u64::from(rgba[at]) * alpha;
                    sum[1] += u64::from(rgba[at + 1]) * alpha;
                    sum[2] += u64::from(rgba[at + 2]) * alpha;
                    sum[3] += alpha;
                    count += 1;
                }
            }
            let alpha = sum[3];
            let channel = |one: u64| {
                one.checked_div(alpha).map_or(0, |mean| u8::try_from(mean).unwrap_or(u8::MAX))
            };
            out.extend_from_slice(&[
                channel(sum[0]),
                channel(sum[1]),
                channel(sum[2]),
                u8::try_from(alpha / count.max(1)).unwrap_or(u8::MAX),
            ]);
        }
    }
    let mut png = Vec::new();
    let mut encoder =
        png::Encoder::new(&mut png, u32::try_from(out_w).ok()?, u32::try_from(out_h).ok()?);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&out).ok()?;
    writer.finish().ok()?;
    Some(data_url("image/png", &png))
}
#[cfg(any(target_os = "linux", target_os = "windows", test))]
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn side_of(value: f64) -> usize {
    (value.round() as usize).max(1)
}
#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
pub fn drawn(icon: windows::Win32::UI::WindowsAndMessaging::HICON) -> Option<String> {
    use windows::Win32::Graphics::Gdi::DeleteObject;
    use windows::Win32::UI::WindowsAndMessaging::{GetIconInfo, ICONINFO};

    let mut info = ICONINFO::default();
    unsafe { GetIconInfo(icon, &raw mut info) }.ok()?;
    let color = (!info.hbmColor.is_invalid()).then(|| pixels(info.hbmColor)).flatten();
    let mask = (!info.hbmMask.is_invalid()).then(|| pixels(info.hbmMask)).flatten();
    unsafe {
        let _ = DeleteObject(info.hbmColor);
        let _ = DeleteObject(info.hbmMask);
    }
    let (bgra, width, height) = color?;
    let holes = mask.filter(|(_, w, h)| (*w, *h) == (width, height)).map(|(one, _, _)| one);
    rgba_url(&straight(&bgra, holes.as_deref()), width, height)
}
#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
fn pixels(bitmap: windows::Win32::Graphics::Gdi::HBITMAP) -> Option<(Vec<u8>, u32, u32)> {
    use windows::Win32::Graphics::Gdi::{
        GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS,
    };

    let mut about = BITMAP::default();
    let size = i32::try_from(std::mem::size_of::<BITMAP>()).ok()?;
    if unsafe { GetObjectW(bitmap, size, Some((&raw mut about).cast())) } == 0 {
        return None;
    }
    let (width, height) = (about.bmWidth, about.bmHeight.abs());
    if width <= 0 || height <= 0 || width > 1024 || height > 1024 {
        return None;
    }
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: u32::try_from(std::mem::size_of::<BITMAPINFOHEADER>()).ok()?,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bgra = vec![0_u8; usize::try_from(width * height * 4).ok()?];
    let lines = unsafe {
        let screen = GetDC(None);
        let lines = GetDIBits(
            screen,
            bitmap,
            0,
            u32::try_from(height).ok()?,
            Some(bgra.as_mut_ptr().cast()),
            &raw mut info,
            DIB_RGB_COLORS,
        );
        ReleaseDC(None, screen);
        lines
    };
    if lines == 0 {
        return None;
    }
    Some((bgra, u32::try_from(width).ok()?, u32::try_from(height).ok()?))
}
#[cfg(any(target_os = "windows", test))]
fn straight(bgra: &[u8], holes: Option<&[u8]>) -> Vec<u8> {
    let pixels = bgra.as_chunks::<4>().0;
    let no_alpha = pixels.iter().all(|one| one[3] == 0);
    let solid = no_alpha || pixels.iter().all(|one| one[3] == u8::MAX);
    let premultiplied = pixels.iter().all(|one| one[0].max(one[1]).max(one[2]) <= one[3]);
    let holes = holes
        .filter(|one| solid && one.len() == bgra.len())
        .map_or(&[][..], |one| one.as_chunks::<4>().0);
    let mut out = Vec::with_capacity(bgra.len());
    for (at, &[blue, green, red, alpha]) in pixels.iter().enumerate() {
        let lift =
            |one: u8| u8::try_from(u32::from(one) * 255 / u32::from(alpha)).unwrap_or(u8::MAX);
        out.extend_from_slice(&if holes.get(at).is_some_and(|one| one[0] > 127) {
            [0, 0, 0, 0]
        } else if no_alpha {
            [red, green, blue, u8::MAX]
        } else if premultiplied && alpha > 0 {
            [lift(red), lift(green), lift(blue), alpha]
        } else {
            [red, green, blue, alpha]
        });
    }
    out
}
#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
pub fn drawn(image: &objc2_app_kit::NSImage) -> Option<String> {
    use objc2::AllocAnyThread as _;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSCompositingOperation, NSDeviceRGBColorSpace,
        NSGraphicsContext,
    };
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize};

    let pixels = isize::try_from(SIDE).ok()?;
    let bitmap = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            std::ptr::null_mut(),
            pixels,
            pixels,
            8,
            4,
            true,
            false,
            NSDeviceRGBColorSpace,
            pixels * 4,
            32,
        )
    }?;
    let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap)?;
    let side = f64::from(SIDE);
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&context));
    image.drawInRect_fromRect_operation_fraction(
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(side, side)),
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0)),
        NSCompositingOperation::SourceOver,
        1.0,
    );
    context.flushGraphics();
    NSGraphicsContext::restoreGraphicsState_class();
    let data = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
    }?;
    let bytes = data.to_vec();
    (!bytes.is_empty()).then(|| data_url("image/png", &bytes))
}
#[cfg(test)]
pub mod tests {
    use super::*;

    pub fn png_of(rgba: &[u8], width: u32, height: u32) -> Vec<u8> {
        let mut out = Vec::new();
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().unwrap();
        writer.write_image_data(rgba).unwrap();
        writer.finish().unwrap();
        out
    }
    fn read_back(url: &str) -> (Vec<u8>, u32, u32) {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(url.trim_start_matches("data:image/png;base64,"))
            .unwrap();
        read_png(&bytes).unwrap()
    }
    #[test]
    fn sends_a_small_png_as_it_is_and_makes_a_large_one_small() {
        let small = png_of(&[255, 0, 0, 255].repeat(16 * 16), 16, 16);
        assert_eq!(png_url(&small), Some(data_url("image/png", &small)));
        let large = png_of(&[0, 0, 255, 255].repeat(256 * 128), 256, 128);
        let (rgba, width, height) = read_back(&png_url(&large).unwrap());
        assert_eq!((width, height), (SIDE, SIDE / 2));
        assert_eq!(&rgba[..4], &[0, 0, 255, 255]);
        let kept = rgba_url(&[0, 255, 0, 255].repeat(48 * 48), 48, 48).unwrap();
        assert_eq!(read_back(&kept).1, 48);
    }
    #[test]
    fn a_transparent_edge_does_not_darken_what_it_is_mixed_with() {
        let wide: Vec<u8> = [[255, 255, 255, 255], [0, 0, 0, 0]].repeat(128).concat();
        let (rgba, width, _) = read_back(&rgba_url(&wide, 256, 1).unwrap());
        assert_eq!(width, SIDE);
        assert_eq!(&rgba[..4], &[255, 255, 255, 127]);
    }
    #[test]
    fn every_kind_of_png_is_read_as_colours_with_alpha() {
        for (kind, bytes, rgba) in [
            (png::ColorType::Grayscale, vec![7, 200], [7, 7, 7, 255, 200, 200, 200, 255]),
            (png::ColorType::GrayscaleAlpha, vec![7, 5, 200, 255], [7, 7, 7, 5, 200, 200, 200, 255]),
            (png::ColorType::Rgb, vec![1, 2, 3, 4, 5, 6], [1, 2, 3, 255, 4, 5, 6, 255]),
            (png::ColorType::Rgba, vec![1, 2, 3, 4, 5, 6, 7, 8], [1, 2, 3, 4, 5, 6, 7, 8]),
            (png::ColorType::Indexed, vec![1, 0], [4, 5, 6, 10, 1, 2, 3, 255]),
        ] {
            let mut out = Vec::new();
            let mut encoder = png::Encoder::new(&mut out, 2, 1);
            encoder.set_color(kind);
            encoder.set_depth(png::BitDepth::Eight);
            if kind == png::ColorType::Indexed {
                encoder.set_palette(vec![1, 2, 3, 4, 5, 6]);
                encoder.set_trns(vec![255, 10]);
            }
            let mut writer = encoder.write_header().unwrap();
            writer.write_image_data(&bytes).unwrap();
            writer.finish().unwrap();
            assert_eq!(read_png(&out), Some((rgba.to_vec(), 2, 1)), "{kind:?}");
        }
    }
    #[test]
    fn is_nothing_for_what_is_not_a_png() {
        assert_eq!(png_url(b"GIF89a"), None);
        assert_eq!(png_size(b""), None);
        assert_eq!(rgba_url(&[], 0, 0), None);
    }
    #[test]
    fn the_shells_pixels_are_read_straight_and_its_mask_cuts_the_holes_of_a_solid_icon() {
        let mask = [0, 0, 0, 0, 255, 255, 255, 0];
        assert_eq!(straight(&[128, 128, 128, 128], None), [255, 255, 255, 128]);
        assert_eq!(
            straight(&[200, 0, 0, 100, 0, 0, 0, 255], Some(&mask)),
            [0, 0, 200, 100, 0, 0, 0, 255]
        );
        for alpha in [0, 255] {
            assert_eq!(
                straight(&[1, 2, 3, alpha, 4, 5, 6, alpha], Some(&mask)),
                [3, 2, 1, 255, 0, 0, 0, 0]
            );
        }
    }
}
