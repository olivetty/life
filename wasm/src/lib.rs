//! The meeting protocol behind life.
//!
//! This crate is compiled to WebAssembly. It holds the schedule, the four
//! personas, the transcript, and the prompt each speaker receives. It does
//! not call a model: the browser does that, then hands the reply back.

#![deny(unsafe_code)]

mod json;
mod meeting;

#[allow(unsafe_code)]
mod abi;

pub use meeting::{AGENTS, Kind, Meeting, Turn};
