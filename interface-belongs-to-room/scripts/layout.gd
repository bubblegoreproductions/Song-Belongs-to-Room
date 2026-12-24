extends RefCounted
## The deck on its logical pixel grid. Every rectangle is in logical pixels
## (1x). The window is 288 x 120; opening the drawer grows it to 288 x 216 and
## reveals the drawer inside the same window.

const W := 288
const MAIN_H := 120
const DRAWER_H := 96
const SCALES := [1, 2, 3]

# Strip along the top.
const STRIP := Rect2i(0, 0, 288, 12)
const APP_NAME := Rect2i(4, 2, 100, 8)
const BTN_SCALE := Rect2i(236, 2, 22, 8)
const BTN_DRAWER := Rect2i(262, 2, 22, 8)

# Body.
const VIS := Rect2i(4, 15, 120, 64)
const TIME := Rect2i(130, 15, 70, 20)
const STATUS := Rect2i(204, 15, 80, 20)
const MARQUEE := Rect2i(130, 40, 154, 11)
const TAIL_POS := Vector2i(130, 57)
const VOL_LABEL_POS := Vector2i(130, 70)
const VOLUME := Rect2i(148, 68, 136, 8)
const SEEK := Rect2i(4, 84, 280, 10)

# Transport, left to right: previous, play/pause, stop, next.
const BTN_PREV := Rect2i(4, 99, 24, 16)
const BTN_PLAY := Rect2i(30, 99, 24, 16)
const BTN_STOP := Rect2i(56, 99, 24, 16)
const BTN_NEXT := Rect2i(82, 99, 24, 16)
const SERIAL_POS := Vector2i(112, 105)

# Drawer (below the main deck, inside the same window).
const DRAWER := Rect2i(0, 120, 288, 96)
const TABS := [Rect2i(4, 124, 68, 10), Rect2i(74, 124, 68, 10), Rect2i(144, 124, 68, 10), Rect2i(214, 124, 68, 10)]
const TAB_IDS := ["tab_tracks", "tab_liner", "tab_fidelity", "tab_about"]
const PAGE := Rect2i(4, 137, 280, 75)
const PAGE_PAD := 4
const PAGE_LINES := 10

# Seek and volume knobs.
const SEEK_KNOB_W := 4
const VOL_KNOB_W := 4
const VOLUME_STEP := 0.05
const SEEK_STEP_S := 5.0


static func window_size(drawer_open: bool) -> Vector2i:
	return Vector2i(W, MAIN_H + (DRAWER_H if drawer_open else 0))


## Every clickable region, by name, for hit testing and the self-test.
static func hit_rects(drawer_open: bool) -> Dictionary:
	var d := {
		"scale": BTN_SCALE,
		"drawer": BTN_DRAWER,
		"vis": VIS,
		"time": TIME,
		"volume": VOLUME,
		"seek": SEEK,
		"prev": BTN_PREV,
		"play": BTN_PLAY,
		"stop": BTN_STOP,
		"next": BTN_NEXT,
	}
	if drawer_open:
		for i in TABS.size():
			d[TAB_IDS[i]] = TABS[i]
		d["page"] = PAGE
	return d


static func hit_test(p: Vector2i, drawer_open: bool) -> String:
	var rects := hit_rects(drawer_open)
	for id in rects:
		if (rects[id] as Rect2i).has_point(p):
			return id
	return ""


## Seek bar: x (logical) <-> fraction of the track.
static func seek_fraction(x: int) -> float:
	var usable := SEEK.size.x - 2 - SEEK_KNOB_W
	return clampf(float(x - SEEK.position.x - 1 - SEEK_KNOB_W / 2) / float(usable), 0.0, 1.0)


static func seek_knob_x(frac: float) -> int:
	var usable := SEEK.size.x - 2 - SEEK_KNOB_W
	return SEEK.position.x + 1 + int(round(clampf(frac, 0.0, 1.0) * usable))


static func volume_fraction(x: int) -> float:
	var usable := VOLUME.size.x - 2 - VOL_KNOB_W
	return clampf(float(x - VOLUME.position.x - 1 - VOL_KNOB_W / 2) / float(usable), 0.0, 1.0)


static func volume_knob_x(frac: float) -> int:
	var usable := VOLUME.size.x - 2 - VOL_KNOB_W
	return VOLUME.position.x + 1 + int(round(clampf(frac, 0.0, 1.0) * usable))
