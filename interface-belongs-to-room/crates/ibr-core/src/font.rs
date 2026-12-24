//! Bitmap typeface loaded from a plain-text glyph sheet.
//!
//! Format (see `assets/font.txt`):
//!
//! ```text
//! ; comment (a comment containing PLACEHOLDER marks the face as a stand-in)
//! height 5        rows per glyph
//! spacing 1       blank columns after each glyph
//! line 7          line pitch for wrapped text
//! : A             a glyph; the character follows ": " (use "space" for ' ')
//! .#.             rows of '.' (off) and '#' (on); width = row length
//! #.#
//! ...
//! ```
//!
//! Lower-case letters fall back to upper case when the sheet has no lower case.

use crate::raster::{Fb, Rect};
use std::collections::HashMap;

#[derive(Clone, Debug)]
pub struct Glyph {
    pub w: i32,
    pub rows: Vec<u32>,
}

#[derive(Clone, Debug)]
pub struct Font {
    pub height: i32,
    pub spacing: i32,
    pub line: i32,
    pub glyphs: HashMap<char, Glyph>,
    pub placeholder: bool,
}

impl Font {
    pub fn parse(src: &str) -> Result<Font, String> {
        let mut f = Font { height: 5, spacing: 1, line: 7, glyphs: HashMap::new(), placeholder: false };
        let mut cur: Option<(char, Vec<String>)> = None;
        let finish = |f: &mut Font, cur: &mut Option<(char, Vec<String>)>| {
            if let Some((c, rows)) = cur.take() {
                let w = rows.iter().map(|r| r.chars().count()).max().unwrap_or(0) as i32;
                let bits = rows
                    .iter()
                    .map(|r| r.chars().enumerate().fold(0u32, |a, (i, ch)| if ch == '#' { a | (1 << i) } else { a }))
                    .collect();
                f.glyphs.insert(c, Glyph { w, rows: bits });
            }
        };
        for line in src.lines() {
            let l = line.trim_end();
            if l.trim().is_empty() {
                continue;
            }
            if let Some(c) = l.strip_prefix(';') {
                if c.to_ascii_uppercase().contains("PLACEHOLDER") {
                    f.placeholder = true;
                }
                continue;
            }
            if let Some(rest) = l.strip_prefix(": ") {
                finish(&mut f, &mut cur);
                let ch = if rest == "space" { ' ' } else { rest.chars().next().ok_or("empty glyph name")? };
                cur = Some((ch, Vec::new()));
                continue;
            }
            let mut parts = l.split_whitespace();
            match (parts.next(), parts.next()) {
                (Some("height"), Some(v)) => f.height = v.parse().map_err(|_| "bad height")?,
                (Some("spacing"), Some(v)) => f.spacing = v.parse().map_err(|_| "bad spacing")?,
                (Some("line"), Some(v)) => f.line = v.parse().map_err(|_| "bad line")?,
                _ => {
                    if let Some((_, rows)) = cur.as_mut() {
                        rows.push(l.trim().to_string());
                    } else {
                        return Err(format!("unexpected line in font: {l}"));
                    }
                }
            }
        }
        finish(&mut f, &mut cur);
        if f.glyphs.is_empty() {
            return Err("font has no glyphs".into());
        }
        Ok(f)
    }

    fn glyph(&self, c: char) -> Option<&Glyph> {
        self.glyphs
            .get(&c)
            .or_else(|| self.glyphs.get(&c.to_ascii_uppercase()))
            .or_else(|| match c {
                '\u{2014}' | '\u{2013}' => self.glyphs.get(&'-'),
                '\u{2019}' | '\u{2018}' => self.glyphs.get(&'\''),
                '\u{201C}' | '\u{201D}' => self.glyphs.get(&'"'),
                '\u{00B7}' | '\u{2022}' => self.glyphs.get(&'.'),
                _ => None,
            })
            .or_else(|| self.glyphs.get(&'?'))
    }

    pub fn advance(&self, c: char) -> i32 {
        self.glyph(c).map(|g| g.w).unwrap_or(3) + self.spacing
    }

    /// Width in pixels at scale 1 (trailing spacing excluded).
    pub fn measure(&self, text: &str) -> i32 {
        let w: i32 = text.chars().map(|c| self.advance(c)).sum();
        (w - self.spacing).max(0)
    }

    /// Draw `text` with its top-left at (x, y); returns the advance width.
    pub fn draw(&self, fb: &mut Fb, x: i32, y: i32, text: &str, color: u8, scale: i32, clip: Option<Rect>) -> i32 {
        let clip = clip.unwrap_or(fb.bounds());
        let mut cx = x;
        for c in text.chars() {
            if let Some(g) = self.glyph(c) {
                for (ry, bits) in g.rows.iter().enumerate() {
                    for gx in 0..g.w {
                        if bits & (1 << gx) != 0 {
                            for sy in 0..scale {
                                for sx in 0..scale {
                                    let px = cx + gx * scale + sx;
                                    let py = y + ry as i32 * scale + sy;
                                    if clip.contains(px, py) {
                                        fb.set(px, py, color);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            cx += self.advance(c) * scale;
        }
        cx - x
    }

    /// Greedy word wrap to a pixel width.
    pub fn wrap(&self, text: &str, max_w: i32) -> Vec<String> {
        let mut out = Vec::new();
        for para in text.split('\n') {
            let mut line = String::new();
            for word in para.split(' ') {
                let cand = if line.is_empty() { word.to_string() } else { format!("{line} {word}") };
                if self.measure(&cand) <= max_w || line.is_empty() {
                    line = cand;
                } else {
                    out.push(std::mem::take(&mut line));
                    line = word.to_string();
                }
            }
            out.push(line);
        }
        out
    }
}
