extends RefCounted
## Bitmap typeface read from assets/font.txt and baked into one atlas texture.
##
## File format: header lines `height N`, `spacing N`, `line N`; then one block
## per glyph: `: X` (or `: space`) followed by N rows of '#' (ink) and '.'
## (paper). Glyphs may be any width. A comment containing PLACEHOLDER marks
## the stand-in typeface.

const PATH := "res://assets/font.txt"

var height := 5
var spacing := 1
var line_height := 7
var placeholder := false
var tex: ImageTexture
var _src := {}  # char -> Rect2 in atlas
var _w := {}    # char -> glyph width


static func load_default():
	var f = load("res://scripts/pixel_font.gd").new()
	f._load(PATH)
	return f


func _load(path: String) -> void:
	var glyphs := {}
	var order: Array[String] = []
	var fa := FileAccess.open(path, FileAccess.READ)
	if fa == null:
		push_error("font missing: " + path)
		glyphs["?"] = ["###", "###", "###", "###", "###"]
		order.append("?")
	else:
		var lines := fa.get_as_text().split("\n")
		var cur := ""
		for raw in lines:
			var line := raw.strip_edges(false, true)
			if line.begins_with(";"):
				if line.to_upper().contains("PLACEHOLDER"):
					placeholder = true
				continue
			if line.begins_with(": "):
				cur = line.substr(2)
				if cur == "space":
					cur = " "
				glyphs[cur] = []
				order.append(cur)
				continue
			if cur == "":
				var parts := line.split(" ", false)
				if parts.size() == 2:
					match parts[0]:
						"height": height = int(parts[1])
						"spacing": spacing = int(parts[1])
						"line": line_height = int(parts[1])
				continue
			if line.is_empty() and cur != " ":
				continue
			if (glyphs[cur] as Array).size() < height:
				glyphs[cur].append(line)
	var total_w := 0
	for ch in order:
		total_w += _glyph_w(glyphs[ch]) + 1
	var img := Image.create(maxi(total_w, 1), height, false, Image.FORMAT_RGBA8)
	img.fill(Color(0, 0, 0, 0))
	var x := 0
	for ch in order:
		var rows: Array = glyphs[ch]
		var gw := _glyph_w(rows)
		for y in mini(rows.size(), height):
			var row: String = rows[y]
			for gx in row.length():
				if row[gx] == "#":
					img.set_pixel(x + gx, y, Color.WHITE)
		_src[ch] = Rect2(x, 0, gw, height)
		_w[ch] = gw
		x += gw + 1
	tex = ImageTexture.create_from_image(img)


static func _glyph_w(rows: Array) -> int:
	var w := 0
	for r in rows:
		w = maxi(w, (r as String).length())
	return maxi(w, 1)


## Fold text onto the glyphs the typeface has.
func norm(s: String) -> String:
	var out := ""
	for ch in s.to_upper():
		match ch:
			"—", "–", "−": ch = "-"
			"‘", "’": ch = "'"
			"“", "”": ch = "\""
			"·", "•": ch = "."
			"×": ch = "X"
			"\t": ch = " "
		if not _w.has(ch):
			ch = "?" if _w.has("?") else " "
		out += ch
	return out


func char_w(ch: String) -> int:
	return _w.get(ch, 3)


func width(s: String, scale := 1) -> int:
	var t := norm(s)
	if t.is_empty():
		return 0
	var w := 0
	for ch in t:
		w += char_w(ch) + spacing
	return (w - spacing) * scale


## Draw `s` at `pos` (top-left), optionally clipped to `clip` (logical px).
func draw(ci: CanvasItem, s: String, pos: Vector2i, col: Color, scale := 1, clip := Rect2i()) -> void:
	var x := pos.x
	var has_clip := clip.size.x > 0
	for ch in norm(s):
		var gw: int = char_w(ch)
		if ch != " ":
			var src: Rect2 = _src[ch]
			var dst := Rect2(x, pos.y, gw * scale, height * scale)
			if has_clip:
				var x0 := maxf(dst.position.x, clip.position.x)
				var x1 := minf(dst.end.x, clip.end.x)
				if x1 > x0:
					var cut_l := (x0 - dst.position.x) / scale
					var cut_r := (dst.end.x - x1) / scale
					ci.draw_texture_rect_region(tex, Rect2(x0, dst.position.y, x1 - x0, dst.size.y),
						Rect2(src.position.x + cut_l, src.position.y, src.size.x - cut_l - cut_r, src.size.y), col)
			else:
				ci.draw_texture_rect_region(tex, dst, src, col)
		x += (gw + spacing) * scale


## Word-wrap to a pixel width.
func wrap(text: String, max_px: int) -> PackedStringArray:
	var out := PackedStringArray()
	for para in text.split("\n"):
		var line := ""
		for word in para.split(" ", false):
			var trial := word if line.is_empty() else line + " " + word
			if width(trial) <= max_px or line.is_empty():
				line = trial
			else:
				out.append(line)
				line = word
		out.append(line)
	return out
