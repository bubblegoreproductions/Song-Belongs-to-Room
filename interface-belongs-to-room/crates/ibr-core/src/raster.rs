//! An indexed-colour framebuffer on the logical pixel grid.

use crate::palette::Palette;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    pub const fn new(x: i32, y: i32, w: i32, h: i32) -> Self {
        Rect { x, y, w, h }
    }
    pub fn contains(&self, px: i32, py: i32) -> bool {
        px >= self.x && py >= self.y && px < self.x + self.w && py < self.y + self.h
    }
    pub fn center(&self) -> (i32, i32) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }
    pub fn right(&self) -> i32 {
        self.x + self.w
    }
    pub fn bottom(&self) -> i32 {
        self.y + self.h
    }
    pub fn inset(&self, d: i32) -> Rect {
        Rect::new(self.x + d, self.y + d, self.w - 2 * d, self.h - 2 * d)
    }
    pub fn intersect(&self, o: &Rect) -> Rect {
        let x0 = self.x.max(o.x);
        let y0 = self.y.max(o.y);
        let x1 = self.right().min(o.right());
        let y1 = self.bottom().min(o.bottom());
        Rect::new(x0, y0, (x1 - x0).max(0), (y1 - y0).max(0))
    }
}

#[derive(Clone, Debug)]
pub struct Fb {
    pub w: i32,
    pub h: i32,
    pub px: Vec<u8>,
}

impl Fb {
    pub fn new(w: i32, h: i32) -> Self {
        Fb { w, h, px: vec![0; (w * h) as usize] }
    }

    pub fn resize(&mut self, w: i32, h: i32) {
        if self.w != w || self.h != h {
            *self = Fb::new(w, h);
        }
    }

    pub fn bounds(&self) -> Rect {
        Rect::new(0, 0, self.w, self.h)
    }

    #[inline]
    pub fn set(&mut self, x: i32, y: i32, c: u8) {
        if x >= 0 && y >= 0 && x < self.w && y < self.h {
            self.px[(y * self.w + x) as usize] = c;
        }
    }

    #[inline]
    pub fn get(&self, x: i32, y: i32) -> u8 {
        if x >= 0 && y >= 0 && x < self.w && y < self.h {
            self.px[(y * self.w + x) as usize]
        } else {
            0
        }
    }

    pub fn fill(&mut self, r: Rect, c: u8) {
        let r = r.intersect(&self.bounds());
        for y in r.y..r.bottom() {
            let row = (y * self.w) as usize;
            self.px[row + r.x as usize..row + r.right() as usize].fill(c);
        }
    }

    pub fn hline(&mut self, x0: i32, x1: i32, y: i32, c: u8) {
        for x in x0..x1 {
            self.set(x, y, c);
        }
    }

    pub fn vline(&mut self, x: i32, y0: i32, y1: i32, c: u8) {
        for y in y0..y1 {
            self.set(x, y, c);
        }
    }

    /// One-pixel outline.
    pub fn frame(&mut self, r: Rect, c: u8) {
        self.hline(r.x, r.right(), r.y, c);
        self.hline(r.x, r.right(), r.bottom() - 1, c);
        self.vline(r.x, r.y, r.bottom(), c);
        self.vline(r.right() - 1, r.y, r.bottom(), c);
    }

    /// Raised (or sunken, when `light`/`dark` are swapped) one-pixel bevel.
    pub fn bevel(&mut self, r: Rect, light: u8, dark: u8) {
        self.hline(r.x, r.right(), r.y, light);
        self.vline(r.x, r.y, r.bottom(), light);
        self.hline(r.x, r.right(), r.bottom() - 1, dark);
        self.vline(r.right() - 1, r.y, r.bottom(), dark);
    }

    /// Number of distinct palette indices inside `r` (used by self-tests to
    /// prove something was drawn there).
    pub fn distinct_in(&self, r: Rect) -> usize {
        let r = r.intersect(&self.bounds());
        let mut seen = [false; 256];
        let mut n = 0;
        for y in r.y..r.bottom() {
            for x in r.x..r.right() {
                let c = self.get(x, y) as usize;
                if !seen[c] {
                    seen[c] = true;
                    n += 1;
                }
            }
        }
        n
    }

    /// RGBA8 at 1x.
    pub fn to_rgba(&self, pal: &Palette) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.px.len() * 4);
        for &i in &self.px {
            let [r, g, b] = pal.rgb(i);
            out.extend_from_slice(&[r, g, b, 255]);
        }
        out
    }

    /// RGBA8 enlarged by an integer factor (nearest neighbour).
    pub fn to_rgba_scaled(&self, pal: &Palette, s: u32) -> (u32, u32, Vec<u8>) {
        let s = s.max(1) as i32;
        let (w, h) = (self.w * s, self.h * s);
        let mut out = Vec::with_capacity((w * h * 4) as usize);
        for y in 0..h {
            for x in 0..w {
                let [r, g, b] = pal.rgb(self.get(x / s, y / s));
                out.extend_from_slice(&[r, g, b, 255]);
            }
        }
        (w as u32, h as u32, out)
    }
}
