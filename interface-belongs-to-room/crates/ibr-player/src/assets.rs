//! Everything the release needs, bound into the binary at compile time.

use ibr_core::{Font, Palette, Sidecar};
use std::io::Cursor;

pub const WAV: &[u8] = include_bytes!("../../../assets/master.wav");
pub const SIDECAR: &[u8] = include_bytes!("../../../assets/master.ibrv");
const PALETTE: &str = include_str!("../../../assets/palette.txt");
const FONT: &str = include_str!("../../../assets/font.txt");
const RELEASE: &str = include_str!("../../../assets/text/release.txt");
const CREDITS: &str = include_str!("../../../assets/text/credits.txt");
const LINER: &str = include_str!("../../../assets/text/liner.txt");
const STATEMENT: &str = include_str!("../../../assets/text/statement.txt");
const LICENSE: &str = include_str!("../../../assets/text/license.txt");
/// Results of the last release check (`--self-test assets/fidelity.json`).
const FIDELITY: &str = include_str!("../../../assets/fidelity.json");

/// Decoded PCM, interleaved f32.
pub struct Pcm {
    pub samples: Vec<f32>,
    pub channels: u16,
    pub rate: u32,
    pub bits: u16,
}

impl Pcm {
    pub fn frames(&self) -> usize {
        self.samples.len() / self.channels.max(1) as usize
    }
    pub fn duration(&self) -> f64 {
        self.frames() as f64 / self.rate as f64
    }
}

pub fn decode_wav() -> Pcm {
    match hound::WavReader::new(Cursor::new(WAV)) {
        Ok(mut r) => {
            let spec = r.spec();
            let samples: Vec<f32> = match spec.sample_format {
                hound::SampleFormat::Float => r.samples::<f32>().map(|s| s.unwrap_or(0.0)).collect(),
                hound::SampleFormat::Int => {
                    let k = 1.0 / (1i64 << (spec.bits_per_sample - 1)) as f32;
                    r.samples::<i32>().map(|s| s.unwrap_or(0) as f32 * k).collect()
                }
            };
            Pcm { samples, channels: spec.channels.max(1), rate: spec.sample_rate, bits: spec.bits_per_sample }
        }
        Err(_) => Pcm { samples: vec![0.0; 44100], channels: 1, rate: 44100, bits: 16 },
    }
}

#[derive(Clone, Debug, Default)]
pub struct Release {
    pub app_name: Option<String>,
    pub artist: Option<String>,
    pub title: Option<String>,
    pub songwriter: Option<String>,
    pub room: Option<String>,
    pub date: Option<String>,
    pub url: Option<String>,
    pub placeholder_audio: bool,
    pub placeholder_artwork: bool,
    pub placeholder_icons: bool,
}

fn parse_release(src: &str) -> Release {
    let mut r = Release { placeholder_audio: true, placeholder_artwork: true, placeholder_icons: true, ..Default::default() };
    for line in src.lines() {
        let l = line.trim();
        if l.is_empty() || l.starts_with(';') {
            continue;
        }
        let Some((k, v)) = l.split_once('=') else { continue };
        let v = v.trim();
        let val = if v.is_empty() { None } else { Some(v.to_string()) };
        let yes = !v.eq_ignore_ascii_case("no");
        match k.trim() {
            "app_name" => r.app_name = val,
            "artist" => r.artist = val,
            "title" => r.title = val,
            "songwriter" => r.songwriter = val,
            "room" => r.room = val,
            "date" => r.date = val,
            "url" => r.url = val,
            "placeholder_audio" => r.placeholder_audio = yes,
            "placeholder_artwork" => r.placeholder_artwork = yes,
            "placeholder_icons" => r.placeholder_icons = yes,
            _ => {}
        }
    }
    r
}

fn text(s: &str) -> Option<String> {
    let t = s.trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

pub struct Assets {
    pub font: Font,
    pub palette: Palette,
    pub sidecar: Sidecar,
    pub sidecar_bytes: usize,
    pub release: Release,
    pub credits: Option<String>,
    pub liner: Option<String>,
    pub statement: Option<String>,
    pub license: Option<String>,
    pub fidelity: Option<serde_json::Value>,
    /// Names of assets the person has not supplied yet (shown in magenta).
    pub missing: Vec<&'static str>,
}

impl Assets {
    pub fn load() -> Assets {
        let font = Font::parse(FONT).expect("assets/font.txt");
        let palette = Palette::parse(PALETTE).expect("assets/palette.txt");
        let sidecar = Sidecar::decode(SIDECAR).unwrap_or_default();
        let release = parse_release(RELEASE);
        let fidelity: Option<serde_json::Value> = serde_json::from_str(FIDELITY).ok();
        let fidelity = fidelity.filter(|v| v.get("assertions").and_then(|a| a.as_array()).map(|a| !a.is_empty()).unwrap_or(false));
        let a = Assets {
            font,
            palette,
            sidecar,
            sidecar_bytes: SIDECAR.len(),
            release,
            credits: text(CREDITS),
            liner: text(LINER),
            statement: text(STATEMENT),
            license: text(LICENSE),
            fidelity,
            missing: Vec::new(),
        };
        let mut missing = Vec::new();
        let r = &a.release;
        let checks: [(&'static str, bool); 16] = [
            ("MASTER WAV", r.placeholder_audio),
            ("APP NAME", r.app_name.is_none()),
            ("ARTIST", r.artist.is_none()),
            ("SONG TITLE", r.title.is_none()),
            ("SONGWRITER", r.songwriter.is_none()),
            ("ROOM", r.room.is_none()),
            ("DATE", r.date.is_none()),
            ("URL", r.url.is_none()),
            ("PALETTE", a.palette.placeholder),
            ("TYPEFACE", a.font.placeholder),
            ("ICON SET", r.placeholder_icons),
            ("ARTWORK", r.placeholder_artwork),
            ("CREDITS", a.credits.is_none()),
            ("LINER NOTES", a.liner.is_none()),
            ("STATEMENT", a.statement.is_none()),
            ("LICENSE", a.license.is_none()),
        ];
        for (n, m) in checks {
            if m {
                missing.push(n);
            }
        }
        Assets { missing, ..a }
    }
}
