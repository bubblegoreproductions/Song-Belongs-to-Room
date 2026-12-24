//! Shared core for the player and the analysis tool.
//!
//! Nothing here touches a window, a GPU or an audio device, so the same code
//! runs natively, in the browser and inside the offline analysis tool.

pub mod font;
pub mod palette;
pub mod raster;
pub mod sidecar;
pub mod vis;

pub use font::Font;
pub use palette::Palette;
pub use raster::{Fb, Rect};
pub use sidecar::{Onset, Sidecar};
