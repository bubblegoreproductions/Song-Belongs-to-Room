// Full-screen pass over the 288 x 120 SubViewport (288 x 216 with the drawer
// open). Every pixel is quantized to the 16-value palette with 4x4 ordered
// dithering, so the constraint holds for every element at once.
//
// Exact palette colours pass through untouched: the dither spread is kept
// below half the smallest gap between palette colours. Pure magenta is the
// missing-asset placeholder field and also passes through.
shader_type canvas_item;
render_mode unshaded;

uniform vec3 palette[16];
uniform float spread = 0.06;

const float BAYER[16] = float[16](
	0.0, 8.0, 2.0, 10.0,
	12.0, 4.0, 14.0, 6.0,
	3.0, 11.0, 1.0, 9.0,
	15.0, 7.0, 13.0, 5.0);

void fragment() {
	vec2 tsize = vec2(textureSize(TEXTURE, 0));
	ivec2 p = ivec2(floor(UV * tsize));
	vec3 c = texture(TEXTURE, UV).rgb;
	if (distance(c, vec3(1.0, 0.0, 1.0)) < 0.01) {
		COLOR = vec4(1.0, 0.0, 1.0, 1.0);
	} else {
		float b = (BAYER[(p.y & 3) * 4 + (p.x & 3)] + 0.5) / 16.0 - 0.5;
		vec3 q = c + vec3(b * spread);
		int best = 0;
		float best_d = 1e9;
		for (int i = 0; i < 16; i++) {
			vec3 d = q - palette[i];
			float dd = dot(d, d);
			if (dd < best_d) {
				best_d = dd;
				best = i;
			}
		}
		COLOR = vec4(palette[best], 1.0);
	}
}
