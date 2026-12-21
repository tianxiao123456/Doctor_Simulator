// Compile the original engine and its tests without a desktop window.
include!("lib.rs");

#[cfg(target_arch = "wasm32")]
mod browser {
    use super::*;
    use std::cell::RefCell;

    #[link(wasm_import_module = "browser")]
    extern "C" {
        fn random_bytes(ptr: *mut u8, len: usize);
        fn persist(ptr: *const u8, len: usize) -> bool;
        fn reply(ptr: *const u8, len: usize);
    }

    fn random(buf: &mut [u8]) -> Result<(), getrandom::Error> {
        // The imports access these slices synchronously, never after returning.
        unsafe { random_bytes(buf.as_mut_ptr(), buf.len()) };
        Ok(())
    }
    getrandom::register_custom_getrandom!(random);

    thread_local! {
        static GAME: RefCell<Game> = RefCell::new(Game::default());
        static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    }

    // JS fills the buffer before calling restore or action.
    #[no_mangle]
    pub extern "C" fn input(len: usize) -> *mut u8 {
        INPUT.with_borrow_mut(|buf| {
            buf.resize(len, 0);
            buf.as_mut_ptr()
        })
    }

    #[no_mangle]
    pub extern "C" fn restore() -> bool {
        let loaded = INPUT.with_borrow(|buf| Game::load_with_migration(&String::from_utf8_lossy(buf)));
        let report = match loaded {
            Ok((game, skipped)) => {
                GAME.set(game);
                json!({ "skipped": skipped })
            }
            Err(error) => json!({ "error": error }),
        };
        let bytes = serde_json::to_vec(&report).unwrap();
        unsafe { reply(bytes.as_ptr(), bytes.len()) };
        report.get("error").is_none()
    }

    fn apply(current: &mut Game, a: &V) -> Result<V, String> {
        let kind = a["kind"].as_str().unwrap_or_default();
        if kind != "view" {
            // Match the desktop transaction: a rejected action or save cannot
            // advance the session beyond the last successfully written state.
            let mut next = current.clone();
            next.apply(a)?;
            let bytes = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
            if !unsafe { persist(bytes.as_ptr(), bytes.len()) } {
                return Err("无法保存进度，请检查浏览器本地存储权限或剩余空间。".into());
            }
            *current = next;
        }
        if kind == "settings" {
            return Ok(json!({ "settings": current.settings }));
        }
        let state = current.render_state(kind == "view");
        current.last_feedback_events.clear();
        Ok(state)
    }

    #[no_mangle]
    pub extern "C" fn action() {
        let command = INPUT.with_borrow(|buf| serde_json::from_slice::<V>(buf));
        let result = command
            .map_err(|e| e.to_string())
            .and_then(|a| GAME.with_borrow_mut(|game| apply(game, &a)))
            .unwrap_or_else(|error| json!({ "error": error }));
        let bytes = serde_json::to_vec(&result).unwrap();
        unsafe { reply(bytes.as_ptr(), bytes.len()) };
    }
}
