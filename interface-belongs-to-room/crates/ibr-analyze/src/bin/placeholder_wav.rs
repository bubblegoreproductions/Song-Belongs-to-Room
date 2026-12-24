//! ibr-placeholder-wav — writes the stand-in master used until the real
//! recording is supplied: a 32 s mono test pattern of tones whose tails range
//! from very short (0.05 s) to very long (2.4 s), so every visual mode can be
//! seen reacting to tail length.
//!
//! ```text
//! ibr-placeholder-wav <out.wav>
//! ```

use std::f64::consts::TAU;

const SR: u32 = 44_100;
const SECONDS: f64 = 32.0;

fn main() {
    let out = std::env::args().nth(1).unwrap_or_else(|| "master.wav".into());
    let n = (SR as f64 * SECONDS) as usize;
    let mut x = vec![0f64; n];
    // Pentatonic-ish set of pitch ratios over 220 Hz.
    let pitches = [1.0, 1.125, 1.25, 1.5, 1.6875, 2.0, 2.25, 2.5, 3.0];
    // (start, tau, pitch index, level, noise mix)
    let mut events: Vec<(f64, f64, usize, f64, f64)> = Vec::new();
    let mut seed = 0x1234_5678u32;
    let mut rnd = || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        seed as f64 / u32::MAX as f64
    };
    let mut t = 0.2;
    let mut i = 0usize;
    while t < SECONDS - 3.0 {
        // Sections alternate between tight (short tails) and open (long tails).
        let section = ((t / 8.0) as usize) % 2;
        let tau = if section == 0 { [0.05, 0.09, 0.16][i % 3] } else { [0.6, 1.2, 2.4][i % 3] };
        let p = (rnd() * pitches.len() as f64) as usize % pitches.len();
        let noise = if tau < 0.1 { 0.6 } else { 0.08 };
        events.push((t, tau, p, 0.28 + 0.12 * rnd(), noise));
        t += if section == 0 { 0.25 + 0.25 * (i % 2) as f64 } else { 1.0 + 0.5 * (i % 2) as f64 };
        i += 1;
    }
    for &(t0, tau, p, lvl, noise) in &events {
        let f = 220.0 * pitches[p];
        let s0 = (t0 * SR as f64) as usize;
        let len = ((tau * 9.0 + 0.02) * SR as f64) as usize;
        let mut ns = 0x9E37_79B9u32 ^ s0 as u32;
        for k in 0..len {
            if s0 + k >= n {
                break;
            }
            let tt = k as f64 / SR as f64;
            ns ^= ns << 13;
            ns ^= ns >> 17;
            ns ^= ns << 5;
            let nz = ns as f64 / u32::MAX as f64 * 2.0 - 1.0;
            let attack = (tt / 0.003).min(1.0);
            let tone = (TAU * f * tt).sin() + 0.35 * (TAU * 2.0 * f * tt).sin() + 0.15 * (TAU * 3.0 * f * tt).sin();
            x[s0 + k] += lvl * attack * (-tt / tau).exp() * ((1.0 - noise) * tone * 0.7 + noise * nz);
        }
    }
    let peak = x.iter().fold(0f64, |a, &v| a.max(v.abs())).max(1e-9);
    let gain = 0.89 / peak;
    let spec = hound::WavSpec { channels: 1, sample_rate: SR, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
    let mut w = hound::WavWriter::create(&out, spec).expect("create wav");
    for v in x {
        w.write_sample((v * gain * 32767.0).round().clamp(-32768.0, 32767.0) as i16).unwrap();
    }
    w.finalize().unwrap();
    println!("wrote placeholder master {out} ({} events, {SECONDS} s)", events.len());
}
