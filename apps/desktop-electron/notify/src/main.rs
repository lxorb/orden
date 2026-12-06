#[cfg(target_os = "macos")]
mod mac;
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod said;

fn main() {
    #[cfg(target_os = "macos")]
    std::process::exit(mac::main());
    #[cfg(not(target_os = "macos"))]
    {
        eprintln!("orden-notify: only macOS asks for it");
        std::process::exit(2);
    }
}
