//! The C ABI of the kernel. Raw pointers come in here and bytes go back out.
//! This is the only unsafe code in the crate; the protocol itself lives in
//! `meeting.rs` and is safe Rust.

use crate::meeting::{manifest_json, Meeting};
use std::cell::RefCell;

struct State {
    meeting: Option<Meeting>,
    manifest: String,
    prompt: String,
    meta: String,
    error: String,
}

impl State {
    const fn new() -> Self {
        Self {
            meeting: None,
            manifest: String::new(),
            prompt: String::new(),
            meta: String::new(),
            error: String::new(),
        }
    }
}

thread_local! {
    static STATE: RefCell<State> = const { RefCell::new(State::new()) };
}

fn set_error(message: impl Into<String>) {
    STATE.with(|cell| {
        cell.borrow_mut().error = message.into();
    });
}

fn read_string(ptr: *const u8, len: usize) -> Result<String, String> {
    if len == 0 {
        return Ok(String::new());
    }
    if ptr.is_null() {
        return Err("a fost trimis un pointer nul cu o lungime diferită de zero".to_string());
    }
    // SAFETY: the host promises `ptr` points at `len` readable bytes for the
    // duration of this call, the same contract as any C ABI.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    std::str::from_utf8(bytes)
        .map(|s| s.to_string())
        .map_err(|_| "intrarea nu este UTF-8 valid".to_string())
}

/// Allocate `len` bytes of guest memory for the host to write into.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len);
    let ptr = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    ptr
}

/// Free memory made by `alloc` with the same length.
#[no_mangle]
pub extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() {
        return;
    }
    // SAFETY: the pointer and length are the pair returned to the host by
    // `alloc`, which forgot the Vec with length 0 and capacity `len`.
    unsafe {
        drop(Vec::from_raw_parts(ptr, 0, len));
    }
}

/// Start a meeting. Returns 0 on success, -1 on error.
#[no_mangle]
pub extern "C" fn init(topic_ptr: *const u8, topic_len: usize, rounds: u32, max_tokens: u32) -> i32 {
    let topic = match read_string(topic_ptr, topic_len) {
        Ok(topic) => topic,
        Err(message) => {
            set_error(message);
            return -1;
        }
    };
    let built = Meeting::new(&topic, rounds as usize, max_tokens);
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        match built {
            Ok(meeting) => {
                state.meeting = Some(meeting);
                state.prompt.clear();
                state.meta.clear();
                state.error.clear();
                0
            }
            Err(message) => {
                state.meeting = None;
                state.prompt.clear();
                state.meta.clear();
                state.error = message;
                -1
            }
        }
    })
}

/// The speaker of the next turn, or -1 when every turn is done, or -2 on error.
#[no_mangle]
pub extern "C" fn next_turn() -> i32 {
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        let result = if let Some(meeting) = state.meeting.as_mut() {
            meeting.next_turn()
        } else {
            state.error = "ședința nu a început".to_string();
            return -2;
        };
        match result {
            Ok(Some(speaker)) => {
                let (prompt, meta) = match state.meeting.as_ref() {
                    Some(meeting) => (meeting.prompt().to_string(), meeting.meta().to_string()),
                    None => (String::new(), String::new()),
                };
                state.prompt = prompt;
                state.meta = meta;
                state.error.clear();
                speaker as i32
            }
            Ok(None) => {
                state.prompt.clear();
                state.meta.clear();
                state.error.clear();
                -1
            }
            Err(message) => {
                state.error = message;
                -2
            }
        }
    })
}

/// Hand back the reply of the waiting speaker. Returns 0 on success, -1 on error.
#[no_mangle]
pub extern "C" fn add_message(speaker: i32, text_ptr: *const u8, text_len: usize) -> i32 {
    if !(0..4).contains(&speaker) {
        set_error("id-ul vorbitorului trebuie să fie 0, 1, 2 sau 3");
        return -1;
    }
    let text = match read_string(text_ptr, text_len) {
        Ok(text) => text,
        Err(message) => {
            set_error(message);
            return -1;
        }
    };
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        let result = if let Some(meeting) = state.meeting.as_mut() {
            meeting.add_message(speaker as usize, &text)
        } else {
            Err("ședința nu a început".to_string())
        };
        match result {
            Ok(()) => {
                state.error.clear();
                0
            }
            Err(message) => {
                state.error = message;
                -1
            }
        }
    })
}

/// Total number of turns in the current meeting, or -1 if there is none.
#[no_mangle]
pub extern "C" fn total_turns() -> i32 {
    STATE.with(|cell| {
        cell.borrow()
            .meeting
            .as_ref()
            .map(|meeting| meeting.total_turns() as i32)
            .unwrap_or(-1)
    })
}

fn ensure_manifest(state: &mut State) {
    if state.manifest.is_empty() {
        state.manifest = manifest_json();
    }
}

/// JSON array with the four agents. Does not need a meeting.
#[no_mangle]
pub extern "C" fn manifest_ptr() -> *const u8 {
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        ensure_manifest(&mut state);
        state.manifest.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn manifest_len() -> usize {
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        ensure_manifest(&mut state);
        state.manifest.len()
    })
}

/// The DeepSeek-compatible request body for the current turn.
#[no_mangle]
pub extern "C" fn prompt_ptr() -> *const u8 {
    STATE.with(|cell| cell.borrow().prompt.as_ptr())
}

#[no_mangle]
pub extern "C" fn prompt_len() -> usize {
    STATE.with(|cell| cell.borrow().prompt.len())
}

/// Metadata for the current turn: speaker, kind, label, round, budget.
#[no_mangle]
pub extern "C" fn meta_ptr() -> *const u8 {
    STATE.with(|cell| cell.borrow().meta.as_ptr())
}

#[no_mangle]
pub extern "C" fn meta_len() -> usize {
    STATE.with(|cell| cell.borrow().meta.len())
}

/// The last error, as UTF-8.
#[no_mangle]
pub extern "C" fn error_ptr() -> *const u8 {
    STATE.with(|cell| cell.borrow().error.as_ptr())
}

#[no_mangle]
pub extern "C" fn error_len() -> usize {
    STATE.with(|cell| cell.borrow().error.len())
}
