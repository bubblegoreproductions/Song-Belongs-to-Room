//! The decay-driven visual field.
//!
//! Onsets only say *when* the room is excited. Everything that moves on screen
//! is shaped by each onset's fitted decay constant `tau`:
//!
//! * a voice's level is `amp * exp(-age / tau)` — the image keeps moving after
//!   the sound stops, and settles exactly as fast as the tail dies;
//! * short tails give stiff, quickly-settling motion (snap), long tails give
//!   slow motion that travels further and outlasts the note (drift).
//!
//! The field is stepped at a fixed 15 Hz and drawn with ordered dithering into
//! the 16-step ramp of the palette.

use crate::palette::dither;
use crate::raster::{Fb, Rect};
use crate::sidecar::Sidecar;

/// Fixed visual step rate (frames per second).
pub const VIS_HZ: f64 = 15.0;
/// Number of visual modes (cycled on click / `v`).
pub const MODES: u8 = 3;
/// A voice is retired when its level falls below this.
pub const VOICE_FLOOR: f32 = 0.004;
pub const MAX_VOICES: usize = 64;
/// Longest look-back when rebuilding the room after a seek, seconds.
pub const SEEK_MEMORY_S: f64 = 8.0;
/// Columns in mode 2.
pub const COLS: usize = 28;
/// Mode 2 spring: natural frequency = SPRING_K / tau (rad/s).
pub const SPRING_K: f32 = 2.2;
pub const SPRING_ZETA: f32 = 0.35;
/// Mode 1: ring radius reached at full settle = RING_R0 + RING_RT * min(tau, 3) / 3.
pub const RING_R0: f32 = 6.0;
pub const RING_RT: f32 = 26.0;
/// Mode 3: initial drift speed (px/s); total drift distance = DRIFT_V0 * tau.
pub const DRIFT_V0: f32 = 14.0;

#[derive(Clone, Debug)]
pub struct Voice {
    pub t0: f64,
    pub tau: f32,
    pub amp: f32,
    pub band: u8,
    pub seed: u32,
}

impl Voice {
    #[inline]
    pub fn age(&self, clock: f64) -> f32 {
        (clock - self.t0).max(0.0) as f32
    }
    #[inline]
    pub fn level(&self, clock: f64) -> f32 {
        self.amp * (-self.age(clock) / self.tau).exp()
    }
    /// 0 at the onset, approaching 1 as the tail dies (rate set by tau).
    #[inline]
    pub fn settle(&self, clock: f64) -> f32 {
        1.0 - (-self.age(clock) / self.tau).exp()
    }
}

#[inline]
fn hash01(seed: u32, k: u32) -> f32 {
    let mut x = seed ^ k.wrapping_mul(0x9E37_79B9);
    x ^= x >> 16;
    x = x.wrapping_mul(0x7FEB_352D);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846C_A68B);
    x ^= x >> 16;
    (x & 0xFFFF) as f32 / 65536.0
}

fn strength_to_amp(s: u8) -> f32 {
    ((s as f32 / 255.0 - 0.35) / 0.65).clamp(0.0, 1.0)
}

#[derive(Clone, Debug)]
pub struct Vis {
    pub mode: u8,
    pub clock: f64,
    pub voices: Vec<Voice>,
    pub ticks: u64,
    pub spawned: u64,
    last_pos: f64,
    cols: [(f32, f32); COLS],
    accum: Vec<f32>,
}

impl Default for Vis {
    fn default() -> Self {
        Self::new()
    }
}

impl Vis {
    pub fn new() -> Self {
        Vis {
            mode: 0,
            clock: 0.0,
            voices: Vec::new(),
            ticks: 0,
            spawned: 0,
            last_pos: 0.0,
            cols: [(0.0, 0.0); COLS],
            accum: Vec::new(),
        }
    }

    pub fn cycle(&mut self) {
        self.mode = (self.mode + 1) % MODES;
    }

    /// Total level of all live voices (how much the room is still ringing).
    pub fn energy(&self) -> f32 {
        self.voices.iter().map(|v| v.level(self.clock)).sum()
    }

    /// Mean absolute column motion in mode 2's springs (proves the image moves).
    pub fn motion(&self) -> f32 {
        self.cols.iter().map(|c| c.1.abs()).sum::<f32>() / COLS as f32
    }

    fn spawn(&mut self, side: &Sidecar, idx: usize, pos: f64) {
        let o = side.onsets[idx];
        let t_on = side.onset_time(&o);
        let v = Voice {
            t0: self.clock - (pos - t_on),
            tau: o.tau.max(0.02),
            amp: strength_to_amp(o.strength),
            band: o.band.min(3),
            seed: o.frame.wrapping_mul(2_654_435_761) ^ idx as u32,
        };
        if v.level(self.clock) > VOICE_FLOOR {
            self.voices.push(v);
            self.spawned += 1;
        }
    }

    /// Advance one fixed step of 1/VIS_HZ seconds. `pos` is the playback
    /// position in seconds.
    pub fn step(&mut self, side: &Sidecar, pos: f64, playing: bool) {
        let dt = 1.0 / VIS_HZ;
        self.clock += dt;
        self.ticks += 1;
        if playing && !side.onsets.is_empty() {
            let d = pos - self.last_pos;
            let (from, to) = if (0.0..=0.5).contains(&d) { (self.last_pos, pos) } else { (pos - SEEK_MEMORY_S, pos) };
            let fr = side.frame_rate as f64;
            let a = side.onsets.partition_point(|o| (o.frame as f64 / fr) <= from);
            let b = side.onsets.partition_point(|o| (o.frame as f64 / fr) <= to);
            for i in a..b {
                self.spawn(side, i, pos);
            }
        }
        self.last_pos = pos;
        let clock = self.clock;
        self.voices.retain(|v| v.level(clock) > VOICE_FLOOR);
        if self.voices.len() > MAX_VOICES {
            self.voices.sort_by(|a, b| b.level(clock).partial_cmp(&a.level(clock)).unwrap());
            self.voices.truncate(MAX_VOICES);
        }
        self.step_springs(dt as f32);
    }

    fn voice_center(v: &Voice, r: Rect) -> (f32, f32) {
        let fx = (v.band as f32 + 0.5) / 4.0 + (hash01(v.seed, 1) - 0.5) * 0.18;
        let fy = 0.5 + (hash01(v.seed, 2) - 0.5) * 0.5;
        (r.x as f32 + fx * r.w as f32, r.y as f32 + fy * r.h as f32)
    }

    fn step_springs(&mut self, dt: f32) {
        let clock = self.clock;
        let mut target = [0f32; COLS];
        let mut wsum = [0f32; COLS];
        let mut tsum = [0f32; COLS];
        for v in &self.voices {
            let lv = v.level(clock);
            let c = (v.band as f32 + 0.5) * COLS as f32 / 4.0 + (hash01(v.seed, 1) - 0.5) * 5.0;
            let spread = 1.5 + 2.0 * v.tau.min(3.0) / 3.0;
            for (i, t) in target.iter_mut().enumerate() {
                let z = (i as f32 - c) / spread;
                let g = (-0.5 * z * z).exp();
                *t += lv * g;
                wsum[i] += lv * g;
                tsum[i] += lv * g * v.tau;
            }
        }
        const SUB: usize = 4;
        let h = dt / SUB as f32;
        for i in 0..COLS {
            let tau = if wsum[i] > 1e-4 { tsum[i] / wsum[i] } else { 0.25 };
            let w = (SPRING_K / tau).clamp(1.5, 40.0);
            let goal = target[i].min(1.2);
            let (mut x, mut v) = self.cols[i];
            for _ in 0..SUB {
                let a = w * w * (goal - x) - 2.0 * SPRING_ZETA * w * v;
                v += a * h;
                x += v * h;
            }
            self.cols[i] = (x.clamp(-0.3, 1.5), v);
        }
    }

    /// Draw the current state into `r`.
    pub fn draw(&mut self, fb: &mut Fb, r: Rect) {
        let n = (r.w * r.h) as usize;
        self.accum.clear();
        self.accum.resize(n, 0.0);
        match self.mode {
            0 => self.draw_rings(r),
            1 => self.draw_columns(r),
            _ => self.draw_drift(r),
        }
        for y in 0..r.h {
            for x in 0..r.w {
                let v = self.accum[(y * r.w + x) as usize];
                let px = r.x + x;
                let py = r.y + y;
                fb.set(px, py, dither(v, px, py));
            }
        }
    }

    /// Mode 1: each sound opens a ring whose growth rate and final size come
    /// from its tail — short tails snap open small, long tails bloom slowly.
    fn draw_rings(&mut self, r: Rect) {
        let clock = self.clock;
        for v in &self.voices {
            let lv = v.level(clock);
            let (cx, cy) = Self::voice_center(v, Rect::new(0, 0, r.w, r.h));
            let rmax = RING_R0 + RING_RT * v.tau.min(3.0) / 3.0;
            let rad = rmax * v.settle(clock);
            let ext = (rad + 3.0) as i32;
            let (x0, x1) = ((cx as i32 - ext).max(0), (cx as i32 + ext + 1).min(r.w));
            let (y0, y1) = ((cy as i32 - ext).max(0), (cy as i32 + ext + 1).min(r.h));
            for y in y0..y1 {
                for x in x0..x1 {
                    let dx = x as f32 + 0.5 - cx;
                    let dy = (y as f32 + 0.5 - cy) * 1.4;
                    let d = (dx * dx + dy * dy).sqrt();
                    let e = d - rad;
                    let mut val = (-(e * e) / 1.2).exp();
                    if d < rad {
                        val += 0.18;
                    }
                    self.accum[(y * r.w + x) as usize] += lv * val;
                }
            }
        }
        for a in self.accum.iter_mut() {
            *a = 1.0 - (-1.6 * *a).exp();
        }
    }

    /// Mode 2: a row of damped springs. Stiffness and damping come from the
    /// tails feeding each column, so short tails jolt and stop, long tails sway.
    fn draw_columns(&mut self, r: Rect) {
        let cw = (r.w / COLS as i32).max(1);
        for (i, &(x, _)) in self.cols.iter().enumerate() {
            let hgt = (x.clamp(0.0, 1.0) * (r.h - 2) as f32).round() as i32;
            for yb in 0..r.h {
                let val = if yb == 0 {
                    0.10
                } else if yb <= hgt {
                    if yb >= hgt - 1 {
                        1.0
                    } else {
                        0.22 + 0.6 * yb as f32 / r.h as f32
                    }
                } else {
                    0.0
                };
                let y = r.h - 1 - yb;
                for dx in 0..cw - 1 {
                    let xx = i as i32 * cw + dx;
                    if xx < r.w {
                        self.accum[(y * r.w + xx) as usize] = val;
                    }
                }
            }
        }
    }

    /// Mode 3: soft clouds that drift away from where the sound started.
    /// Drift distance is DRIFT_V0 * tau, so long tails wander far and keep
    /// moving after the note ends.
    fn draw_drift(&mut self, r: Rect) {
        let clock = self.clock;
        for v in &self.voices {
            let lv = v.level(clock);
            let (sx, sy) = Self::voice_center(v, Rect::new(0, 0, r.w, r.h));
            let ang = hash01(v.seed, 3) * std::f32::consts::TAU;
            let dist = DRIFT_V0 * v.tau * v.settle(clock) * (0.6 + 0.8 * hash01(v.seed, 4));
            let cx = sx + dist * ang.cos();
            let cy = sy + dist * ang.sin() * 0.6;
            let sigma = 2.0 + 0.5 * dist + 2.0 * v.tau.min(3.0);
            let ext = (sigma * 3.0) as i32;
            let inv = 1.0 / (2.0 * sigma * sigma);
            for y in (cy as i32 - ext).max(0)..(cy as i32 + ext + 1).min(r.h) {
                for xo in (cx as i32 - ext)..(cx as i32 + ext + 1) {
                    let x = xo.rem_euclid(r.w);
                    let dx = xo as f32 + 0.5 - cx;
                    let dy = y as f32 + 0.5 - cy;
                    self.accum[(y * r.w + x) as usize] += lv * (-(dx * dx + dy * dy) * inv).exp();
                }
            }
        }
        for a in self.accum.iter_mut() {
            *a = 1.0 - (-1.8 * *a).exp();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sidecar::Onset;

    fn side(tau: f32) -> Sidecar {
        Sidecar {
            frame_rate: 60.0,
            sample_rate: 44100,
            duration: 10.0,
            env: vec![0; 600],
            bands: vec![[0; 4]; 600],
            onsets: vec![Onset { frame: 6, strength: 240, band: 1, tau }],
        }
    }

    /// Longer tails must keep the field alive longer after the onset.
    #[test]
    fn long_tail_outlasts_short_tail() {
        let mut settle = Vec::new();
        for tau in [0.08f32, 1.5] {
            let s = side(tau);
            let mut v = Vis::new();
            let mut pos = 0.0;
            let mut ticks_alive = 0;
            for _ in 0..150 {
                pos += 1.0 / VIS_HZ;
                v.step(&s, pos, true);
                if v.energy() > 0.05 {
                    ticks_alive += 1;
                }
            }
            settle.push(ticks_alive);
        }
        assert!(settle[1] > settle[0] * 5, "{settle:?}");
    }
}
