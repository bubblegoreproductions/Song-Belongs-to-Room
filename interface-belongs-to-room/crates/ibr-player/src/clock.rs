//! Seconds since launch, on every target.

use std::sync::OnceLock;
use web_time::Instant;

static START: OnceLock<Instant> = OnceLock::new();

/// Call first thing in `main` so "since launch" means since launch.
pub fn init() {
    START.get_or_init(Instant::now);
}

pub fn now_s() -> f64 {
    START.get_or_init(Instant::now).elapsed().as_secs_f64()
}
