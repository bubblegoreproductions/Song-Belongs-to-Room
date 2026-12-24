//! One audio interface for every target.

use crate::assets::Pcm;
use std::sync::Arc;

#[cfg(not(target_arch = "wasm32"))]
pub mod native;
#[cfg(target_arch = "wasm32")]
pub mod web;

pub trait AudioBackend {
    fn play(&mut self);
    fn pause(&mut self);
    fn seek(&mut self, secs: f64);
    /// Playback position in seconds.
    fn position(&self) -> f64;
    fn duration(&self) -> f64;
    fn is_playing(&self) -> bool;
    /// Linear output gain 0..1 (mute and the volume curve are applied by the caller).
    fn set_gain(&mut self, g: f32);
    /// Seconds after launch at which the first sample of the recording was
    /// handed to the output (plus the device's reported output latency).
    fn first_audible_s(&self) -> Option<f64>;
    fn name(&self) -> &'static str;
    fn output_rate(&self) -> u32;
    /// The browser needs a click or key press before sound may start.
    fn needs_gesture(&self) -> bool {
        false
    }
    fn unlock(&mut self) {}
    /// Called once per frame (end-of-track handling for backends that need it).
    fn poll(&mut self) {}
    fn stop(&mut self) {
        self.pause();
        self.seek(0.0);
    }
}

/// Silent clock-driven fallback when no output device exists, so the player
/// (and its self-test) still behaves.
pub struct NullAudio {
    dur: f64,
    playing: bool,
    base_pos: f64,
    base_t: f64,
    first: Option<f64>,
}

impl NullAudio {
    pub fn new(pcm: &Pcm) -> Self {
        NullAudio { dur: pcm.duration(), playing: false, base_pos: 0.0, base_t: crate::clock::now_s(), first: None }
    }
}

impl AudioBackend for NullAudio {
    fn play(&mut self) {
        if !self.playing {
            self.base_t = crate::clock::now_s();
            self.playing = true;
            self.first.get_or_insert(self.base_t);
        }
    }
    fn pause(&mut self) {
        self.base_pos = self.position();
        self.playing = false;
    }
    fn seek(&mut self, secs: f64) {
        self.base_pos = secs.clamp(0.0, self.dur);
        self.base_t = crate::clock::now_s();
    }
    fn position(&self) -> f64 {
        if self.playing {
            (self.base_pos + crate::clock::now_s() - self.base_t).min(self.dur)
        } else {
            self.base_pos
        }
    }
    fn duration(&self) -> f64 {
        self.dur
    }
    fn is_playing(&self) -> bool {
        self.playing
    }
    fn set_gain(&mut self, _g: f32) {}
    fn first_audible_s(&self) -> Option<f64> {
        self.first
    }
    fn name(&self) -> &'static str {
        "silent clock (no output device)"
    }
    fn output_rate(&self) -> u32 {
        0
    }
    fn poll(&mut self) {
        if self.playing && self.position() >= self.dur {
            self.playing = false;
            self.base_pos = 0.0;
        }
    }
}

/// Open the platform backend, falling back to the silent clock.
pub fn open(pcm: Arc<Pcm>) -> Box<dyn AudioBackend> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        match native::CpalAudio::new(pcm.clone()) {
            Ok(a) => return Box::new(a),
            Err(e) => eprintln!("audio: {e}; continuing silently"),
        }
    }
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(a) = web::WebAudio::new(pcm.clone()) {
            return Box::new(a);
        }
    }
    Box::new(NullAudio::new(&pcm))
}
