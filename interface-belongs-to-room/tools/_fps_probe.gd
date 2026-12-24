extends SceneTree
var n := 0
var t0 := 0
func _initialize():
	t0 = Time.get_ticks_msec()
func _process(_d):
	n += 1
	if Time.get_ticks_msec() - t0 > 4000:
		print("frames in 4 s: ", n, " occluded? focus=", DisplayServer.window_is_focused())
		quit()
	return false
