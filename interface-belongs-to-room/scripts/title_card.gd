extends Control
## The browser's title card. Browsers hold audio until the listener clicks;
## this card takes that click, and it is laid out as the opening frame of the
## piece: the deck at rest beneath it, a still field, the name, the series.

const Layout = preload("res://scripts/layout.gd")

var main


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func _draw() -> void:
	if not main.title_card:
		return
	var pal = main.palette
	var font = main.font
	var t = main.text
	var W := Layout.W
	var H := Layout.MAIN_H
	# A smooth fall from dark to a little less dark; the full-screen pass
	# dithers it onto the palette like everything else.
	for y in H:
		var v := float(y) / (H - 1)
		draw_rect(Rect2(0, y, W, 1), pal.ramp[0].lerp(pal.ramp[3], v))
	var card := Rect2i(64, 24, 160, 72)
	draw_rect(Rect2(card), pal.ramp[2])
	draw_rect(Rect2(card.position.x, card.position.y, card.size.x, 1), pal.ramp[7])
	draw_rect(Rect2(card.position.x, card.position.y, 1, card.size.y), pal.ramp[7])
	draw_rect(Rect2(card.position.x, card.end.y - 1, card.size.x, 1), pal.ramp[0])
	draw_rect(Rect2(card.end.x - 1, card.position.y, 1, card.size.y), pal.ramp[0])
	# Artwork and name: placeholders until supplied.
	var art := Rect2i(card.position.x + 6, card.position.y + 6, 40, 40)
	if t.flag("placeholder_artwork"):
		_magenta(art, "ART?")
	var name_r := Rect2i(card.position.x + 52, card.position.y + 8, 102, 9)
	if t.has("app_name"):
		font.draw(self, t.get_field("app_name"), name_r.position + Vector2i(0, 2), pal.ramp[15])
	else:
		_magenta(name_r, "APP NAME?")
	font.draw(self, t.get_field("series", ""), Vector2i(name_r.position.x, card.position.y + 24), pal.ramp[9])
	var title_r := Rect2i(name_r.position.x, card.position.y + 33, 102, 9)
	var song: String = main.current_field("title")
	if song != "":
		font.draw(self, song, title_r.position + Vector2i(0, 2), pal.ramp[13])
	else:
		_magenta(title_r, "SONG TITLE?")
	var begin: String = t.get_field("label_begin", "CLICK TO BEGIN")
	var bw: int = font.width(begin)
	font.draw(self, begin, Vector2i(card.position.x + (card.size.x - bw) / 2, card.end.y - 14), pal.ramp[15])


func _magenta(r: Rect2i, label: String) -> void:
	var font = main.font
	draw_rect(Rect2(r), Color(1, 0, 1))
	var w: int = font.width(label)
	font.draw(self, label, Vector2i(r.position.x + (r.size.x - w) / 2, r.position.y + (r.size.y - font.height) / 2), main.palette.ramp[0])
