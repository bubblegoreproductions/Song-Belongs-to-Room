//! Native output through cpal. The callback owns the play head; the UI talks
//! to it through atomics only, so nothing blocks the audio thread.

use super::AudioBackend;
use crate::assets::Pcm;
use crate::clock;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::*};
use std::sync::Arc;

const NONE: u64 = 0x7FF8_0000_0000_0001; // a NaN payload meaning "nothing"

struct Shared {
    playing: AtomicBool,
    /// Play head in source frames (f64 bits), published by the callback.
    pos: AtomicU64,
    /// When `pos` was published (seconds since launch, f64 bits).
    pub_t: AtomicU64,
    /// Pending seek in seconds (f64 bits), NONE when idle.
    seek: AtomicU64,
    gain: AtomicU32,
    first: AtomicU64,
}

pub struct CpalAudio {
    sh: Arc<Shared>,
    _stream: cpal::Stream,
    dur: f64,
    src_rate: f64,
    out_rate: u32,
}

impl CpalAudio {
    pub fn new(pcm: Arc<Pcm>) -> Result<Self, String> {
        let host = cpal::default_host();
        let device = host.default_output_device().ok_or("no output device")?;
        let supported = device.default_output_config().map_err(|e| e.to_string())?;
        let fmt = supported.sample_format();
        let config: cpal::StreamConfig = supported.into();
        let sh = Arc::new(Shared {
            playing: AtomicBool::new(false),
            pos: AtomicU64::new(0f64.to_bits()),
            pub_t: AtomicU64::new(0f64.to_bits()),
            seek: AtomicU64::new(NONE),
            gain: AtomicU32::new(0.64f32.to_bits()),
            first: AtomicU64::new(NONE),
        });
        let stream = match fmt {
            cpal::SampleFormat::F32 => build::<f32>(&device, &config, pcm.clone(), sh.clone()),
            cpal::SampleFormat::I16 => build::<i16>(&device, &config, pcm.clone(), sh.clone()),
            cpal::SampleFormat::U16 => build::<u16>(&device, &config, pcm.clone(), sh.clone()),
            cpal::SampleFormat::I32 => build::<i32>(&device, &config, pcm.clone(), sh.clone()),
            other => Err(format!("unsupported sample format {other:?}")),
        }?;
        stream.play().map_err(|e| e.to_string())?;
        Ok(CpalAudio { sh, _stream: stream, dur: pcm.duration(), src_rate: pcm.rate as f64, out_rate: config.sample_rate.0 })
    }
}

fn build<T>(device: &cpal::Device, config: &cpal::StreamConfig, pcm: Arc<Pcm>, sh: Arc<Shared>) -> Result<cpal::Stream, String>
where
    T: cpal::SizedSample + cpal::FromSample<f32>,
{
    let out_ch = config.channels as usize;
    let step = pcm.rate as f64 / config.sample_rate.0 as f64;
    let src_ch = pcm.channels as usize;
    let frames = pcm.frames();
    let mut pos = 0f64;
    let mut cur_gain = f32::from_bits(sh.gain.load(Relaxed));
    device
        .build_output_stream(
            config,
            move |data: &mut [T], info: &cpal::OutputCallbackInfo| {
                let sk = sh.seek.swap(NONE, AcqRel);
                if sk != NONE {
                    pos = (f64::from_bits(sk) * pcm.rate as f64).clamp(0.0, frames.saturating_sub(2) as f64);
                }
                let mut playing = sh.playing.load(Acquire);
                let rendered = playing;
                let target = f32::from_bits(sh.gain.load(Relaxed));
                let s = &pcm.samples;
                for fr in data.chunks_mut(out_ch) {
                    cur_gain += (target - cur_gain) * 0.004;
                    if playing {
                        let i = pos as usize;
                        if i + 1 >= frames {
                            playing = false;
                            pos = 0.0;
                            sh.playing.store(false, Release);
                            for o in fr.iter_mut() {
                                *o = T::from_sample(0.0f32);
                            }
                            continue;
                        }
                        let f = (pos - i as f64) as f32;
                        for (c, o) in fr.iter_mut().enumerate() {
                            let v = if src_ch == 1 {
                                s[i] + (s[i + 1] - s[i]) * f
                            } else if out_ch == 1 {
                                let a: f32 = (0..src_ch).map(|k| s[i * src_ch + k]).sum::<f32>() / src_ch as f32;
                                let b: f32 = (0..src_ch).map(|k| s[(i + 1) * src_ch + k]).sum::<f32>() / src_ch as f32;
                                a + (b - a) * f
                            } else {
                                let k = c.min(src_ch - 1);
                                let a = s[i * src_ch + k];
                                a + (s[(i + 1) * src_ch + k] - a) * f
                            };
                            *o = T::from_sample(v * cur_gain);
                        }
                        pos += step;
                    } else {
                        for o in fr.iter_mut() {
                            *o = T::from_sample(0.0f32);
                        }
                    }
                }
                let now = clock::now_s();
                sh.pos.store(pos.to_bits(), Release);
                sh.pub_t.store(now.to_bits(), Release);
                if rendered && sh.first.load(Relaxed) == NONE {
                    let ts = info.timestamp();
                    let lat = ts.playback.duration_since(&ts.callback).map(|d| d.as_secs_f64()).unwrap_or(0.0);
                    sh.first.store((now + lat).to_bits(), Release);
                }
            },
            |e| eprintln!("audio stream error: {e}"),
            None,
        )
        .map_err(|e| e.to_string())
}

impl AudioBackend for CpalAudio {
    fn play(&mut self) {
        self.sh.playing.store(true, Release);
    }
    fn pause(&mut self) {
        self.sh.playing.store(false, Release);
    }
    fn seek(&mut self, secs: f64) {
        self.sh.seek.store(secs.clamp(0.0, self.dur).to_bits(), Release);
    }
    fn position(&self) -> f64 {
        let sk = self.sh.seek.load(Acquire);
        if sk != NONE {
            return f64::from_bits(sk);
        }
        let p = f64::from_bits(self.sh.pos.load(Acquire)) / self.src_rate;
        let extra = if self.is_playing() {
            (clock::now_s() - f64::from_bits(self.sh.pub_t.load(Acquire))).clamp(0.0, 0.1)
        } else {
            0.0
        };
        (p + extra).min(self.dur)
    }
    fn duration(&self) -> f64 {
        self.dur
    }
    fn is_playing(&self) -> bool {
        self.sh.playing.load(Acquire)
    }
    fn set_gain(&mut self, g: f32) {
        self.sh.gain.store(g.clamp(0.0, 1.0).to_bits(), Relaxed);
    }
    fn first_audible_s(&self) -> Option<f64> {
        let v = self.sh.first.load(Acquire);
        if v == NONE {
            None
        } else {
            Some(f64::from_bits(v))
        }
    }
    fn name(&self) -> &'static str {
        "native output"
    }
    fn output_rate(&self) -> u32 {
        self.out_rate
    }
}
