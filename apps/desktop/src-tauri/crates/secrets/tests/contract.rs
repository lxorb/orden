#![cfg(not(target_os = "android"))]
use orden_secrets::pass_stretch::secret_stretched;

#[test]
fn a_pass_stretches_to_the_key_every_side_derives() {
    let key = secret_stretched(b"password", b"somesalt", 65536, 2, 1).expect("a key");
    let hex = orden_base::words::hex(&key[..]);
    assert_eq!(hex, "09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7");
}
