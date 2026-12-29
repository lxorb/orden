mod app;
pub mod home;
pub mod host;
mod link;
pub(crate) mod marks;
mod pairing;
pub mod program;
mod results;
mod rpc;
pub(crate) mod server;
mod shared;
pub(crate) mod tools;

#[must_use]
pub fn serve() -> i32 {
    server::run()
}
