//! The 16-value palette. Indices 0..=15 are the release palette, read in the
//! order given (index 0 = deepest, index 15 = brightest; the visualizer uses
//! the indices in that order as its gradient ramp).
//!
//! Two extra indices are reserved for missing-asset placeholders and are never
//! part of the release palette: `MAGENTA` (the field) and `INK` (its label).

pub const MAGENTA: u8 = 16;
pub const INK: u8 = 17;

#[derive(Clone, Debug)]
pub struct Palette {
    pub colors: [[u8; 3]; 16],
    /// True while the person's palette has not been supplied.
    pub placeholder: bool,
}

impl Palette {
    /// Parse `palette.txt`: 16 lines of `#RRGGBB` (or `RRGGBB`). Lines starting
    /// with `;` are comments; a comment containing `PLACEHOLDER` marks the file
    /// as a stand-in.
    pub fn parse(src: &str) -> Result<Self, String> {
        let mut colors = Vec::new();
        let mut placeholder = false;
        for line in src.lines() {
            let l = line.trim();
            if l.is_empty() {
                continue;
            }
            if let Some(c) = l.strip_prefix(';') {
                if c.to_ascii_uppercase().contains("PLACEHOLDER") {
                    placeholder = true;
                }
                continue;
            }
            let hex = l.trim_start_matches('#');
            let hex = hex.split_whitespace().next().unwrap_or("");
            if hex.len() != 6 {
                return Err(format!("bad palette line: {l}"));
            }
            let v = u32::from_str_radix(hex, 16).map_err(|e| format!("{l}: {e}"))?;
            colors.push([(v >> 16) as u8, (v >> 8) as u8, v as u8]);
        }
        if colors.len() != 16 {
            return Err(format!("palette needs exactly 16 colours, found {}", colors.len()));
        }
        let mut arr = [[0u8; 3]; 16];
        arr.copy_from_slice(&colors);
        Ok(Palette { colors: arr, placeholder })
    }

    pub fn rgb(&self, idx: u8) -> [u8; 3] {
        match idx {
            MAGENTA => [0xFF, 0x00, 0xFF],
            INK => [0x00, 0x00, 0x00],
            i => self.colors[(i as usize).min(15)],
        }
    }
}

/// 4x4 ordered-dither (Bayer) threshold matrix.
pub const BAYER4: [[u8; 4]; 4] = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

/// Map a value 0..1 to a palette index 0..=15 with ordered dithering between
/// the two neighbouring ramp steps.
#[inline]
pub fn dither(v: f32, x: i32, y: i32) -> u8 {
    let p = v.clamp(0.0, 1.0) * 15.0;
    let lo = p.floor();
    let frac = p - lo;
    let thr = (BAYER4[(y & 3) as usize][(x & 3) as usize] as f32 + 0.5) / 16.0;
    let idx = lo as u8 + if frac > thr { 1 } else { 0 };
    idx.min(15)
}

/// Dither between two arbitrary palette indices (`t` = 0 gives `a`).
#[inline]
pub fn dither2(a: u8, b: u8, t: f32, x: i32, y: i32) -> u8 {
    let thr = (BAYER4[(y & 3) as usize][(x & 3) as usize] as f32 + 0.5) / 16.0;
    if t.clamp(0.0, 1.0) > thr {
        b
    } else {
        a
    }
}
