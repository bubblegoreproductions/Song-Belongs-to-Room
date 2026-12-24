//! The `.ibrv` sidecar: a compact, embeddable summary of how the room rings.
//!
//! Layout (all little-endian):
//!
//! ```text
//! magic        [u8; 4]  "IBRV"
//! version      u16      1
//! reserved     u16      0
//! frame_rate   f32      envelope frames per second (~60)
//! sample_rate  u32      sample rate of the analysed master
//! duration     f32      seconds
//! n_frames     u32
//! n_onsets     u32
//! env          [u8; n_frames]       RMS level, 0 = -72 dBFS, 255 = 0 dBFS
//! bands        [[u8; 4]; n_frames]  per-band energy, 0..255 (60 dB range per band)
//! onsets       [Onset; n_onsets]    u32 frame, u8 strength, u8 band, u16 pad, f32 tau
//! ```
//!
//! `tau` is the fitted amplitude decay time constant in seconds: after the
//! onset the envelope falls as `exp(-t / tau)` (so the -60 dB tail is
//! `6.91 * tau` seconds long).

pub const MAGIC: &[u8; 4] = b"IBRV";
pub const VERSION: u16 = 1;
/// dB value mapped to envelope byte 0.
pub const ENV_FLOOR_DB: f32 = -72.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Onset {
    /// Envelope frame index of the onset.
    pub frame: u32,
    /// Peak level after the onset, same scale as `env`.
    pub strength: u8,
    /// Dominant band (0 = low .. 3 = high) at the peak.
    pub band: u8,
    /// Fitted amplitude decay constant in seconds.
    pub tau: f32,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sidecar {
    pub frame_rate: f32,
    pub sample_rate: u32,
    pub duration: f32,
    pub env: Vec<u8>,
    pub bands: Vec<[u8; 4]>,
    pub onsets: Vec<Onset>,
}

pub fn db_to_byte(db: f32) -> u8 {
    (((db - ENV_FLOOR_DB) / -ENV_FLOOR_DB) * 255.0).round().clamp(0.0, 255.0) as u8
}

pub fn byte_to_db(b: u8) -> f32 {
    ENV_FLOOR_DB + (b as f32 / 255.0) * -ENV_FLOOR_DB
}

impl Sidecar {
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(32 + self.env.len() * 5 + self.onsets.len() * 12);
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&VERSION.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&self.frame_rate.to_le_bytes());
        out.extend_from_slice(&self.sample_rate.to_le_bytes());
        out.extend_from_slice(&self.duration.to_le_bytes());
        out.extend_from_slice(&(self.env.len() as u32).to_le_bytes());
        out.extend_from_slice(&(self.onsets.len() as u32).to_le_bytes());
        out.extend_from_slice(&self.env);
        for b in &self.bands {
            out.extend_from_slice(b);
        }
        for o in &self.onsets {
            out.extend_from_slice(&o.frame.to_le_bytes());
            out.push(o.strength);
            out.push(o.band);
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(&o.tau.to_le_bytes());
        }
        out
    }

    pub fn decode(b: &[u8]) -> Result<Self, String> {
        let mut r = Reader { b, at: 0 };
        if r.take(4)? != MAGIC {
            return Err("not an IBRV sidecar".into());
        }
        let version = r.u16()?;
        if version != VERSION {
            return Err(format!("unsupported sidecar version {version}"));
        }
        let _ = r.u16()?;
        let frame_rate = r.f32()?;
        let sample_rate = r.u32()?;
        let duration = r.f32()?;
        let n = r.u32()? as usize;
        let n_on = r.u32()? as usize;
        let env = r.take(n)?.to_vec();
        let mut bands = Vec::with_capacity(n);
        for _ in 0..n {
            let s = r.take(4)?;
            bands.push([s[0], s[1], s[2], s[3]]);
        }
        let mut onsets = Vec::with_capacity(n_on);
        for _ in 0..n_on {
            let frame = r.u32()?;
            let strength = r.take(1)?[0];
            let band = r.take(1)?[0];
            let _ = r.u16()?;
            let tau = r.f32()?;
            onsets.push(Onset { frame, strength, band, tau });
        }
        Ok(Sidecar { frame_rate, sample_rate, duration, env, bands, onsets })
    }

    pub fn onset_time(&self, o: &Onset) -> f64 {
        o.frame as f64 / self.frame_rate as f64
    }

    /// Envelope level 0..1 at time `t` (seconds).
    pub fn env_at(&self, t: f64) -> f32 {
        let i = (t * self.frame_rate as f64) as isize;
        if i < 0 || i as usize >= self.env.len() {
            return 0.0;
        }
        self.env[i as usize] as f32 / 255.0
    }

    /// (min, median, max) decay constant over all onsets, seconds.
    pub fn tau_stats(&self) -> (f32, f32, f32) {
        if self.onsets.is_empty() {
            return (0.0, 0.0, 0.0);
        }
        let mut t: Vec<f32> = self.onsets.iter().map(|o| o.tau).collect();
        t.sort_by(|a, b| a.partial_cmp(b).unwrap());
        (t[0], t[t.len() / 2], t[t.len() - 1])
    }
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        if self.at + n > self.b.len() {
            return Err("sidecar truncated".into());
        }
        let s = &self.b[self.at..self.at + n];
        self.at += n;
        Ok(s)
    }
    fn u16(&mut self) -> Result<u16, String> {
        let s = self.take(2)?;
        Ok(u16::from_le_bytes([s[0], s[1]]))
    }
    fn u32(&mut self) -> Result<u32, String> {
        let s = self.take(4)?;
        Ok(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
    }
    fn f32(&mut self) -> Result<f32, String> {
        Ok(f32::from_bits(self.u32()?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn roundtrip() {
        let s = Sidecar {
            frame_rate: 60.0,
            sample_rate: 44100,
            duration: 1.5,
            env: vec![1, 2, 3],
            bands: vec![[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]],
            onsets: vec![Onset { frame: 1, strength: 200, band: 2, tau: 0.4 }],
        };
        assert_eq!(Sidecar::decode(&s.encode()).unwrap(), s);
    }
}
