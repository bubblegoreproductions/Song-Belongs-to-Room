//! ibr-analyze — offline room analysis for one master WAV.
//!
//! ```text
//! ibr-analyze <master.wav> <out.ibrv> [--json]
//! ```
//!
//! Produces the `.ibrv` sidecar the player embeds: a ~60 Hz RMS envelope,
//! four band energies per frame, an onset list, and for each onset the decay
//! constant fitted to the fall of the envelope after it.

use ibr_core::sidecar::{byte_to_db, db_to_byte, Onset, Sidecar};
use rustfft::{num_complex::Complex, FftPlanner};

/// Envelope / analysis frame rate (frames per second).
const FRAME_RATE: f64 = 60.0;
/// FFT window length in samples (Hann).
const FFT_N: usize = 2048;
/// Band edges in Hz: [0,200) [200,800) [800,3200) [3200, nyquist].
const BAND_EDGES: [f32; 3] = [200.0, 800.0, 3200.0];
/// Dynamic range kept per band, dB.
const BAND_RANGE_DB: f32 = 60.0;
/// Onset picking.
const ONSET_MIN_GAP_S: f64 = 0.100;
const ONSET_MEDIAN_HALF: usize = 8;
const ONSET_K: f32 = 1.5;
const ONSET_FLOOR_DB: f32 = -54.0;
/// Decay fit: search the peak this many frames after the onset, then fit the
/// dB envelope until it has fallen FIT_DROP_DB, the next onset, or FIT_MAX_S.
const PEAK_SEARCH: usize = 6;
const FIT_DROP_DB: f32 = 40.0;
const FIT_MAX_S: f64 = 4.0;
const TAU_MIN: f32 = 0.03;
const TAU_MAX: f32 = 6.0;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 {
        eprintln!("usage: ibr-analyze <master.wav> <out.ibrv> [--json]");
        std::process::exit(2);
    }
    let json = args.iter().any(|a| a == "--json");
    let (mono, sr) = match read_mono(&args[1]) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("ibr-analyze: cannot read {}: {e}", args[1]);
            std::process::exit(1);
        }
    };
    let side = analyze(&mono, sr);
    let bytes = side.encode();
    if let Err(e) = std::fs::write(&args[2], &bytes) {
        eprintln!("ibr-analyze: cannot write {}: {e}", args[2]);
        std::process::exit(1);
    }
    let (tmin, tmed, tmax) = side.tau_stats();
    if json {
        println!(
            "{{\"duration_s\":{:.3},\"sample_rate\":{},\"frames\":{},\"frame_rate\":{},\"onsets\":{},\"tau_min_s\":{:.3},\"tau_median_s\":{:.3},\"tau_max_s\":{:.3},\"bytes\":{}}}",
            side.duration, sr, side.env.len(), FRAME_RATE, side.onsets.len(), tmin, tmed, tmax, bytes.len()
        );
    } else {
        println!("analysed   {}", args[1]);
        println!("duration   {:.2} s at {} Hz", side.duration, sr);
        println!("envelope   {} frames at {} Hz", side.env.len(), FRAME_RATE);
        println!("onsets     {}", side.onsets.len());
        println!("decay tau  min {:.3} s  median {:.3} s  max {:.3} s", tmin, tmed, tmax);
        println!("wrote      {} ({} bytes)", args[2], bytes.len());
    }
}

fn read_mono(path: &str) -> Result<(Vec<f32>, u32), String> {
    let mut r = hound::WavReader::open(path).map_err(|e| e.to_string())?;
    let spec = r.spec();
    let ch = spec.channels.max(1) as usize;
    let inter: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => r.samples::<f32>().map(|s| s.unwrap_or(0.0)).collect(),
        hound::SampleFormat::Int => {
            let scale = 1.0 / (1i64 << (spec.bits_per_sample - 1)) as f32;
            r.samples::<i32>().map(|s| s.unwrap_or(0) as f32 * scale).collect()
        }
    };
    let mono = inter.chunks(ch).map(|f| f.iter().sum::<f32>() / ch as f32).collect();
    Ok((mono, spec.sample_rate))
}

pub fn analyze(x: &[f32], sr: u32) -> Sidecar {
    let hop = sr as f64 / FRAME_RATE;
    let n_frames = ((x.len() as f64) / hop).ceil() as usize;
    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(FFT_N);
    let hann: Vec<f32> =
        (0..FFT_N).map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / FFT_N as f32).cos()).collect();
    let bin_hz = sr as f32 / FFT_N as f32;
    let band_of = |k: usize| -> usize {
        let f = k as f32 * bin_hz;
        BAND_EDGES.iter().take_while(|&&e| f >= e).count()
    };

    let mut env_db = Vec::with_capacity(n_frames);
    let mut band_db = Vec::with_capacity(n_frames);
    let mut flux = Vec::with_capacity(n_frames);
    let mut prev_mag = vec![0f32; FFT_N / 2];
    let mut buf = vec![Complex::new(0f32, 0f32); FFT_N];
    let rms_len = (2.0 * hop) as usize;

    for f in 0..n_frames {
        let center = (f as f64 * hop + hop / 2.0) as isize;
        // RMS over two hops centred on the frame.
        let (a, b) = (center - rms_len as isize / 2, center + rms_len as isize / 2);
        let mut acc = 0f64;
        let mut cnt = 0usize;
        for i in a.max(0)..b.min(x.len() as isize) {
            acc += (x[i as usize] as f64).powi(2);
            cnt += 1;
        }
        let rms = if cnt > 0 { (acc / cnt as f64).sqrt() as f32 } else { 0.0 };
        env_db.push(20.0 * (rms + 1e-9).log10());

        // Spectrum.
        for (i, c) in buf.iter_mut().enumerate() {
            let idx = center - FFT_N as isize / 2 + i as isize;
            let s = if idx >= 0 && (idx as usize) < x.len() { x[idx as usize] } else { 0.0 };
            *c = Complex::new(s * hann[i], 0.0);
        }
        fft.process(&mut buf);
        let mut bands = [0f64; 4];
        let mut fl = 0f32;
        for k in 1..FFT_N / 2 {
            let m = buf[k].norm();
            bands[band_of(k)] += (m as f64).powi(2);
            let lm = (1.0 + 100.0 * m).ln();
            fl += (lm - prev_mag[k]).max(0.0);
            prev_mag[k] = lm;
        }
        band_db.push(bands.map(|e| 10.0 * ((e + 1e-12).log10()) as f32));
        flux.push(fl);
    }

    // Per-band normalisation to 0..255 over the top BAND_RANGE_DB.
    let mut band_max = [f32::MIN; 4];
    for b in &band_db {
        for i in 0..4 {
            band_max[i] = band_max[i].max(b[i]);
        }
    }
    let bands: Vec<[u8; 4]> = band_db
        .iter()
        .map(|b| {
            let mut o = [0u8; 4];
            for i in 0..4 {
                o[i] = (((b[i] - (band_max[i] - BAND_RANGE_DB)) / BAND_RANGE_DB) * 255.0).clamp(0.0, 255.0) as u8;
            }
            o
        })
        .collect();
    let env: Vec<u8> = env_db.iter().map(|&d| db_to_byte(d)).collect();

    // Onsets: spectral-flux peaks above an adaptive median threshold.
    let mean_flux = flux.iter().sum::<f32>() / flux.len().max(1) as f32;
    let min_gap = (ONSET_MIN_GAP_S * FRAME_RATE).round() as usize;
    let mut onset_frames: Vec<usize> = Vec::new();
    for i in 0..flux.len() {
        let lo = i.saturating_sub(ONSET_MEDIAN_HALF);
        let hi = (i + ONSET_MEDIAN_HALF + 1).min(flux.len());
        let mut w: Vec<f32> = flux[lo..hi].to_vec();
        w.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let thr = w[w.len() / 2] * ONSET_K + mean_flux * 0.25;
        let is_peak = (lo..hi).filter(|&j| j.abs_diff(i) <= 3).all(|j| flux[j] <= flux[i]);
        let loud = env_db[(i + 2).min(env_db.len() - 1)] > ONSET_FLOOR_DB;
        if is_peak && flux[i] > thr && loud {
            if let Some(&last) = onset_frames.last() {
                if i - last < min_gap {
                    continue;
                }
            }
            onset_frames.push(i);
        }
    }

    // Decay fit per onset.
    let mut onsets = Vec::with_capacity(onset_frames.len());
    for (k, &i) in onset_frames.iter().enumerate() {
        let search_end = (i + PEAK_SEARCH).min(env_db.len() - 1);
        let p = (i..=search_end).max_by(|&a, &b| env_db[a].partial_cmp(&env_db[b]).unwrap()).unwrap();
        let next = onset_frames.get(k + 1).copied().unwrap_or(env_db.len());
        let end = next.min(p + (FIT_MAX_S * FRAME_RATE) as usize).min(env_db.len());
        let peak_db = byte_to_db(env[p]).max(env_db[p]);
        let mut pts = Vec::new();
        for j in p..end {
            if env_db[j] < peak_db - FIT_DROP_DB {
                break;
            }
            pts.push(((j - p) as f64 / FRAME_RATE, env_db[j] as f64));
        }
        let tau = fit_tau(&pts, (end - p) as f64 / FRAME_RATE);
        let band = (0..4).max_by_key(|&b| bands[p][b]).unwrap_or(0) as u8;
        onsets.push(Onset { frame: i as u32, strength: env[p], band, tau });
    }

    Sidecar {
        frame_rate: FRAME_RATE as f32,
        sample_rate: sr,
        duration: (x.len() as f64 / sr as f64) as f32,
        env,
        bands,
        onsets,
    }
}

/// Least-squares line through (t, dB); slope in dB/s gives the amplitude time
/// constant tau = 20 / (ln 10 * -slope) = 8.686 / -slope.
fn fit_tau(pts: &[(f64, f64)], window_s: f64) -> f32 {
    if pts.len() < 3 {
        return TAU_MIN;
    }
    let n = pts.len() as f64;
    let (sx, sy) = pts.iter().fold((0.0, 0.0), |a, p| (a.0 + p.0, a.1 + p.1));
    let (mx, my) = (sx / n, sy / n);
    let (mut sxy, mut sxx) = (0.0, 0.0);
    for &(t, d) in pts {
        sxy += (t - mx) * (d - my);
        sxx += (t - mx) * (t - mx);
    }
    let slope = if sxx > 0.0 { sxy / sxx } else { 0.0 };
    let tau = if slope < -1e-3 { 8.686 / -slope } else { window_s.max(TAU_MIN as f64) * 2.0 };
    (tau as f32).clamp(TAU_MIN, TAU_MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn burst(sr: u32, at: f64, tau: f64, len: f64, x: &mut [f32]) {
        let s0 = (at * sr as f64) as usize;
        let n = (len * sr as f64) as usize;
        let mut seed = 12345u32;
        for i in 0..n {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            let noise = (seed as f32 / u32::MAX as f32) * 2.0 - 1.0;
            let t = i as f64 / sr as f64;
            if s0 + i < x.len() {
                x[s0 + i] += 0.5 * noise * (-t / tau).exp() as f32;
            }
        }
    }

    #[test]
    fn recovers_decay_constants() {
        let sr = 44100;
        let mut x = vec![0f32; sr as usize * 6];
        burst(sr, 0.5, 0.1, 2.0, &mut x);
        burst(sr, 3.0, 0.6, 3.0, &mut x);
        let s = analyze(&x, sr);
        assert_eq!(s.onsets.len(), 2, "{:?}", s.onsets);
        assert!((s.onsets[0].tau - 0.1).abs() < 0.03, "{:?}", s.onsets[0]);
        assert!((s.onsets[1].tau - 0.6).abs() < 0.12, "{:?}", s.onsets[1]);
    }
}
