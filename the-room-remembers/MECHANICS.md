# THE ROOM REMEMBERS — how it plays, in numbers

There is no earlier version of this work to measure, so every number comes from the request or is a design estimate (marked *estimated*). The code reads these values from `RR.MECH` in `js/core.js` and from each sound's settings in `room.json`; `mechanics.json` lists the same values.

## Walking
| Value | Number | Source |
|---|---|---|
| Top walking speed | 0.30 room widths per second (about 2½ s to cross the room, so you hear the change happen) | estimated |
| Acceleration and braking | 1.1 room widths/s², with a soft arrival | estimated |
| Arrow keys | 0.85 × walking speed | estimated |
| Floor depth factor | 1.6 (moving "into" the picture counts as more distance than moving across it, matching the perspective) | estimated, `depthScale` in room.json |
| Positions | stored as fractions of the room image (0–1 across, 0–1 down) so a route recorded on a wide monitor lands on the same floor on an iPhone | request |
| Controls | click/tap to walk, drag to keep walking, arrow keys or WASD; "Walk to" buttons for each named object; Space = play/pause, R = record/stop, Esc = stop recording or replay | request + estimated keys |

## The mix
| Value | Number | Source |
|---|---|---|
| Distance curve | raised cosine: full level inside each sound's "full level within" radius, fading across its "audible range" to its far-wall level | estimated |
| Far-wall level | per sound: "fades to silence" (-60 dB) or faintly audible (e.g. -30 dB) | request (artist decides) |
| Stereo placement | at most ±35 % pan, and none when standing on top of a sound | request (restrained), estimated amount |
| Distance filter | 18 kHz close by, down to 1.5 kHz at the edge of a sound's range | estimated |
| Smoothing | gain 0.06 s, pan 0.08 s, filter 0.09 s time constants | estimated |
| Headroom | stem bus at -4.5 dB, overlap compensation when several parts are loud, gentle safety limiter | request |
| Stereo master blend | inverse-distance (power 3) blend between the four listening positions; at the chair the original is ≥ 98 % | estimated |
| Level matching | each treatment's loudness is measured offline (14 s of the song) and matched to the original, ±12 dB | request |

## The demo room
| Sound | Object | Full level within | Audible range | Far wall | Level |
|---|---|---|---|---|---|
| Voice (wordless sung melody) | Chair | 0.07 | 0.45 | -30 dB | 0 dB |
| Guitar (plucked arpeggios, solo in bars 17–24) | Amplifier | 0.07 | 0.42 | -32 dB | -1 dB |
| Pencil and tin (rhythm) | Worktable | 0.06 | 0.50 | -36 dB | -2 dB |
| Window tone (sustained chord) | Window | 0.30 | 0.68 | -40 dB | +2 dB |

Demo composition: D major, 80 BPM, 34 bars, 105 s, rendered in the browser and identical for every visitor. All estimated (original composition).

## Record a walk
| Value | Number | Source |
|---|---|---|
| Longest take | 90 s (or the song's end, or Stop — whichever comes first) | request |
| Countdown | 3 beats of 0.8 s; the take starts at song time 0 | request (brief), estimated length |
| Route storage | 20 samples per second of song time; nothing is recorded while the music is paused | estimated rate, request behaviour |
| Share link | 10 samples per second on a 4096-step grid, compressed; links over 1,800 characters become a downloadable walk file instead | estimated |

## Studio
| Value | Number | Source |
|---|---|---|
| Stems per room | up to 4 | request |
| Length mismatch warning | stems differing by more than 0.02 s are flagged, never stretched | request (flag), estimated threshold |
| Excerpt export | 16-bit WAV with 10 ms edges | estimated |
