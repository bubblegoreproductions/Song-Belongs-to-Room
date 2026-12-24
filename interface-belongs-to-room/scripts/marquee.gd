extends RefCounted
## Title marquee timing. Holds at the start, scrolls left one logical pixel at
## a time until the end of the line reaches the right edge, holds again, then
## returns to the start and repeats. A line that fits does not move.

const SPEED_PX_S := 16.0
const HOLD_S := 1.5


static func travel(text_w: int, box_w: int) -> int:
	return maxi(0, text_w - box_w)


static func cycle_duration(text_w: int, box_w: int) -> float:
	var t := travel(text_w, box_w)
	if t == 0:
		return 0.0
	return HOLD_S * 2.0 + t / SPEED_PX_S


static func offset(text_w: int, box_w: int, t: float) -> int:
	var tr := travel(text_w, box_w)
	if tr == 0:
		return 0
	var scroll := tr / SPEED_PX_S
	var u := fmod(maxf(t, 0.0), HOLD_S * 2.0 + scroll)
	if u < HOLD_S:
		return 0
	if u < HOLD_S + scroll:
		return mini(tr, int(floor((u - HOLD_S) * SPEED_PX_S)))
	return tr
