//! Browser output through Web Audio. The decoded recording sits in one
//! AudioBuffer; play / seek start a fresh buffer source at an offset.

use super::AudioBackend;
use crate::assets::Pcm;
use crate::clock;
use std::sync::Arc;
use web_sys::{AudioBuffer, AudioBufferSourceNode, AudioContext, AudioContextState, GainNode};

pub struct WebAudio {
    ctx: AudioContext,
    buf: AudioBuffer,
    gain: GainNode,
    src: Option<AudioBufferSourceNode>,
    playing: bool,
    offset: f64,
    started_at: f64,
    dur: f64,
    first: Option<f64>,
}

impl WebAudio {
    pub fn new(pcm: Arc<Pcm>) -> Option<Self> {
        let ctx = AudioContext::new().ok()?;
        let frames = pcm.frames() as u32;
        let ch = pcm.channels as u32;
        let buf = ctx.create_buffer(ch, frames.max(1), pcm.rate as f32).ok()?;
        let mut plane = vec![0f32; frames as usize];
        for c in 0..ch as usize {
            for (i, v) in plane.iter_mut().enumerate() {
                *v = pcm.samples[i * ch as usize + c];
            }
            buf.copy_to_channel(&plane, c as i32).ok()?;
        }
        let gain = ctx.create_gain().ok()?;
        gain.gain().set_value(0.64);
        gain.connect_with_audio_node(&ctx.destination()).ok()?;
        Some(WebAudio { ctx, buf, gain, src: None, playing: false, offset: 0.0, started_at: 0.0, dur: pcm.duration(), first: None })
    }

    fn running(&self) -> bool {
        self.ctx.state() == AudioContextState::Running
    }

    fn start_source(&mut self) {
        self.stop_source();
        if let Ok(src) = self.ctx.create_buffer_source() {
            src.set_buffer(Some(&self.buf));
            if src.connect_with_audio_node(&self.gain).is_ok() && src.start_with_when_and_grain_offset(0.0, self.offset).is_ok() {
                self.started_at = self.ctx.current_time();
                self.src = Some(src);
            }
        }
    }

    fn stop_source(&mut self) {
        if let Some(s) = self.src.take() {
            #[allow(deprecated)]
            let _ = s.stop();
            let _ = s.disconnect();
        }
    }
}

impl AudioBackend for WebAudio {
    fn play(&mut self) {
        if !self.running() {
            let _ = self.ctx.resume();
        }
        if !self.playing {
            self.playing = true;
            self.start_source();
        }
    }
    fn pause(&mut self) {
        if self.playing {
            self.offset = self.position();
            self.playing = false;
            self.stop_source();
        }
    }
    fn seek(&mut self, secs: f64) {
        self.offset = secs.clamp(0.0, self.dur);
        if self.playing {
            self.start_source();
        }
    }
    fn position(&self) -> f64 {
        if self.playing {
            (self.offset + (self.ctx.current_time() - self.started_at).max(0.0)).min(self.dur)
        } else {
            self.offset
        }
    }
    fn duration(&self) -> f64 {
        self.dur
    }
    fn is_playing(&self) -> bool {
        self.playing
    }
    fn set_gain(&mut self, g: f32) {
        self.gain.gain().set_value(g.clamp(0.0, 1.0));
    }
    fn first_audible_s(&self) -> Option<f64> {
        self.first
    }
    fn name(&self) -> &'static str {
        "web audio"
    }
    fn output_rate(&self) -> u32 {
        self.ctx.sample_rate() as u32
    }
    fn needs_gesture(&self) -> bool {
        !self.running()
    }
    fn unlock(&mut self) {
        let _ = self.ctx.resume();
        if self.playing && self.src.is_none() {
            self.start_source();
        }
    }
    fn poll(&mut self) {
        if self.playing && self.running() {
            if self.first.is_none() && self.ctx.current_time() > self.started_at {
                self.first = Some(clock::now_s());
            }
            if self.position() >= self.dur - 0.005 {
                self.stop_source();
                self.playing = false;
                self.offset = 0.0;
            }
        }
    }
}
