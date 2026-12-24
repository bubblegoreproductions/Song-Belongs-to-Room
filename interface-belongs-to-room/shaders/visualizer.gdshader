// The visual field. Driven only by the baked decay data: each voice is one
// onset still ringing, carrying its age, its fitted decay constant tau and
// its strength. Amplitude is strength * exp(-age / tau), and every motion
// rate below scales with 1 / tau, so short tails snap and settle fast while
// long tails drift slowly and outlast the note.
//
// Output is already exact palette colours (ordered dither between adjacent
// ramp steps), so the full-screen palette pass leaves it as drawn.
shader_type canvas_item;
render_mode unshaded;

uniform vec3 ramp[16];          // palette sorted dark -> bright
uniform vec4 voices[32];        // age s, tau s, strength 0..1, band 0..3
uniform vec4 seeds[32];         // per-onset fixed random values 0..1
uniform int voice_count = 0;
uniform float norm = 1.0;       // < 1 when many voices ring at once
uniform int mode = 0;           // 0 rings, 1 strings, 2 drift
uniform vec2 size = vec2(120.0, 64.0);

const float BAYER[16] = float[16](
	0.0, 8.0, 2.0, 10.0,
	12.0, 4.0, 14.0, 6.0,
	3.0, 11.0, 1.0, 9.0,
	15.0, 7.0, 13.0, 5.0);
const float TAU_PI = 6.2831853;

float rings(vec2 p) {
	float v = 0.0;
	for (int i = 0; i < 32; i++) {
		if (i >= voice_count) { break; }
		vec4 vo = voices[i];
		vec4 s = seeds[i];
		float tau = max(vo.y, 0.02);
		float a = vo.z * exp(-vo.x / tau);
		vec2 c = vec2(s.x * size.x, (0.15 + 0.7 * (3.0 - vo.w) / 3.0) * size.y);
		// The ring expands quickly and stops when its tail is short; a long
		// tail keeps it spreading slowly. Radius settles as 1 - exp(-age/tau).
		float reach = 10.0 + 36.0 * s.y;
		float r = reach * (1.0 - exp(-vo.x / (0.5 * tau)));
		float w = 0.7 + 1.3 * sqrt(tau);
		float d = length(p - c) - r;
		v += a * exp(-(d * d) / (2.0 * w * w));
	}
	return v;
}

float strings(vec2 p) {
	vec4 disp = vec4(0.0);
	vec4 glow = vec4(0.0);
	for (int i = 0; i < 32; i++) {
		if (i >= voice_count) { break; }
		vec4 vo = voices[i];
		vec4 s = seeds[i];
		float tau = max(vo.y, 0.02);
		float a = vo.z * exp(-vo.x / tau);
		float f = clamp(0.9 / tau, 0.12, 9.0);      // sway rate follows the tail
		float n = 1.0 + floor(s.z * 3.0);
		float d = a * sin(3.14159 * n * p.x / size.x) * cos(TAU_PI * f * vo.x + s.w * TAU_PI);
		int b = int(clamp(vo.w, 0.0, 3.0));
		if (b == 0) { disp.x += d; glow.x += a; }
		else if (b == 1) { disp.y += d; glow.y += a; }
		else if (b == 2) { disp.z += d; glow.z += a; }
		else { disp.w += d; glow.w += a; }
	}
	float v = 0.0;
	float amp = size.y * 0.11;
	for (int k = 0; k < 4; k++) {
		float y0 = (3.5 - float(k)) / 4.0 * size.y;   // low band at the bottom
		float y = y0 + disp[k] * amp;
		float dy = abs(p.y - y);
		v += exp(-dy * dy / 0.9) * (0.35 + 0.65 * min(glow[k], 1.0));
		v += 0.25 * glow[k] * exp(-dy / (2.0 + 4.0 * glow[k]));
	}
	return v;
}

float drift(vec2 p) {
	float v = 0.0;
	for (int i = 0; i < 32; i++) {
		if (i >= voice_count) { break; }
		vec4 vo = voices[i];
		vec4 s = seeds[i];
		float tau = max(vo.y, 0.02);
		float a = vo.z * exp(-vo.x / tau);
		// Motes leave a common point and glide out; how far they have got is
		// 1 - exp(-age/tau), so they settle exactly as fast as the tail does.
		float settle = 1.0 - exp(-vo.x / tau);
		vec2 o = vec2(s.x * size.x, s.y * size.y);
		float travel = 8.0 + 26.0 * clamp(tau / 2.0, 0.0, 1.0);
		float rad = 0.6 + 0.9 * sqrt(tau);
		for (int k = 0; k < 3; k++) {
			float ang = TAU_PI * (s.z + float(k) / 3.0);
			vec2 q = o + vec2(cos(ang), sin(ang) * 0.6 + 0.4) * travel * settle;
			vec2 d = p - q;
			v += a * exp(-dot(d, d) / (2.0 * rad * rad));
		}
	}
	return v;
}

void fragment() {
	vec2 p = floor(UV * size) + 0.5;
	float v;
	if (mode == 0) { v = rings(p); }
	else if (mode == 1) { v = strings(p); }
	else { v = drift(p); }
	v = 1.0 - exp(-2.2 * v * norm);
	float level = 1.0 + v * 14.0;
	ivec2 ip = ivec2(p);
	float thr = (BAYER[(ip.y & 3) * 4 + (ip.x & 3)] + 0.5) / 16.0;
	float lo = floor(level);
	int idx = int(lo) + ((level - lo) > thr ? 1 : 0);
	COLOR = vec4(ramp[clamp(idx, 0, 15)], 1.0);
}
