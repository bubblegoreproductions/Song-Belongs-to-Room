//! Every number that shapes the window and its controls, in logical pixels.
//! These are the values written in MECHANICS.md / mechanics.json.

use ibr_core::Rect;

/// Fixed logical window size (request).
pub const W: i32 = 288;
pub const H: i32 = 120;
/// Drawer height below the main window (estimated).
pub const DRAWER_H: i32 = 96;
/// Integer scale steps (request) and the first-run default (estimated).
pub const SCALES: [u32; 3] = [1, 2, 3];
pub const DEFAULT_SCALE: u32 = 2;

/// Redraw budget and visual step rate (request).
pub const FPS: f64 = 15.0;

/// Transport / slider behaviour.
pub const KEY_SEEK_S: f64 = 5.0; // request
pub const KEY_VOLUME_STEP: f32 = 0.05; // estimated
pub const DEFAULT_VOLUME: f32 = 0.8; // estimated
pub const PREV_RESTART_THRESHOLD_S: f64 = 2.0; // estimated
pub const FLASH_HOLD_S: f64 = 1.0; // estimated: readout stays in the marquee after a drag
pub const BLINK_HZ: f64 = 1.0; // estimated: paused time readout blinks

/// Marquee (estimated).
pub const MARQUEE_STEP_PX: i32 = 2; // per 15 Hz tick = 30 px/s
pub const MARQUEE_PAUSE_TICKS: i32 = 15; // 1.0 s hold when the title start returns
pub const MARQUEE_GAP_PX: i32 = 24; // blank gap between repeats

// ---- main window ----
pub const R_TITLE: Rect = Rect::new(0, 0, 288, 11);
pub const R_APPNAME: Rect = Rect::new(3, 2, 92, 7);
pub const R_SCALE: Rect = Rect::new(241, 1, 15, 9);
pub const R_MIN: Rect = Rect::new(258, 1, 11, 9);
pub const R_CLOSE: Rect = Rect::new(271, 1, 11, 9);

pub const R_VIS: Rect = Rect::new(6, 15, 112, 48);
pub const R_MARQUEE: Rect = Rect::new(124, 15, 158, 11);
pub const R_TIME: Rect = Rect::new(124, 30, 62, 18);
pub const R_VISLABEL: Rect = Rect::new(192, 30, 90, 7);
pub const R_VOLUME: Rect = Rect::new(192, 40, 90, 8);
pub const VOL_THUMB_W: i32 = 12;
pub const R_INFO: Rect = Rect::new(124, 53, 158, 9);

pub const R_SEEK: Rect = Rect::new(6, 68, 276, 10);
pub const SEEK_THUMB_W: i32 = 28;

pub const BTN_W: i32 = 23;
pub const BTN_H: i32 = 18;
pub const R_PREV: Rect = Rect::new(6, 83, BTN_W, BTN_H);
pub const R_PLAY: Rect = Rect::new(29, 83, BTN_W, BTN_H);
pub const R_STOP: Rect = Rect::new(52, 83, BTN_W, BTN_H);
pub const R_NEXT: Rect = Rect::new(75, 83, BTN_W, BTN_H);
pub const R_DRAWER: Rect = Rect::new(230, 86, 52, 12);
pub const R_STATUS: Rect = Rect::new(6, 106, 276, 9);

// ---- drawer (y offset H) ----
pub const R_TAB_LINER: Rect = Rect::new(6, 123, 40, 11);
pub const R_TAB_FIDELITY: Rect = Rect::new(48, 123, 52, 11);
pub const R_TAB_ABOUT: Rect = Rect::new(102, 123, 40, 11);
pub const R_PAGE: Rect = Rect::new(6, 137, 262, 76);
pub const R_SCROLL_UP: Rect = Rect::new(271, 137, 11, 11);
pub const R_SCROLL_DN: Rect = Rect::new(271, 202, 11, 11);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ctl {
    Scale,
    Minimize,
    Close,
    Vis,
    Time,
    Volume,
    Seek,
    Prev,
    Play,
    Stop,
    Next,
    Drawer,
    TabLiner,
    TabFidelity,
    TabAbout,
    ScrollUp,
    ScrollDown,
}

impl Ctl {
    pub fn name(self) -> &'static str {
        match self {
            Ctl::Scale => "scale",
            Ctl::Minimize => "minimize",
            Ctl::Close => "close",
            Ctl::Vis => "visualizer",
            Ctl::Time => "time",
            Ctl::Volume => "volume",
            Ctl::Seek => "seek",
            Ctl::Prev => "previous",
            Ctl::Play => "play_pause",
            Ctl::Stop => "stop",
            Ctl::Next => "next",
            Ctl::Drawer => "drawer",
            Ctl::TabLiner => "tab_liner",
            Ctl::TabFidelity => "tab_fidelity",
            Ctl::TabAbout => "tab_about",
            Ctl::ScrollUp => "scroll_up",
            Ctl::ScrollDown => "scroll_down",
        }
    }
}

/// Every interactive control and its hit rectangle, in drawing order.
pub fn controls(drawer_open: bool) -> Vec<(Ctl, Rect)> {
    let mut v = vec![
        (Ctl::Scale, R_SCALE),
        (Ctl::Minimize, R_MIN),
        (Ctl::Close, R_CLOSE),
        (Ctl::Vis, R_VIS),
        (Ctl::Time, R_TIME),
        (Ctl::Volume, R_VOLUME),
        (Ctl::Seek, R_SEEK),
        (Ctl::Prev, R_PREV),
        (Ctl::Play, R_PLAY),
        (Ctl::Stop, R_STOP),
        (Ctl::Next, R_NEXT),
        (Ctl::Drawer, R_DRAWER),
    ];
    if drawer_open {
        v.extend([
            (Ctl::TabLiner, R_TAB_LINER),
            (Ctl::TabFidelity, R_TAB_FIDELITY),
            (Ctl::TabAbout, R_TAB_ABOUT),
            (Ctl::ScrollUp, R_SCROLL_UP),
            (Ctl::ScrollDown, R_SCROLL_DN),
        ]);
    }
    // A browser tab has no window to close or minimise.
    if cfg!(target_arch = "wasm32") {
        v.retain(|(c, _)| !matches!(c, Ctl::Minimize | Ctl::Close));
    }
    v
}

pub fn hit(drawer_open: bool, x: i32, y: i32) -> Option<Ctl> {
    controls(drawer_open).into_iter().find(|(_, r)| r.contains(x, y)).map(|(c, _)| c)
}

pub fn logical_size(drawer_open: bool) -> (i32, i32) {
    (W, if drawer_open { H + DRAWER_H } else { H })
}
