shader_type spatial;
render_mode cull_disabled, depth_draw_opaque;
// Fichte: Zweig-Karten (Alpha), Schnee liegt oben auf den Ästen.
// COLOR.r = wie viel Schnee diese Karte trägt, COLOR.g = Farb-Variation pro Baum.

uniform sampler2D tex : source_color, filter_linear_mipmap_anisotropic;
uniform float snow = 0.5;

varying vec3 wpos;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec4 t = texture(tex, UV);
	ALPHA = t.a;
	ALPHA_SCISSOR_THRESHOLD = 0.45;
	ALPHA_ANTIALIASING_EDGE = 0.25;
	vec3 needle = t.rgb * (0.85 + 0.35 * COLOR.g);
	// Schnee: Flecken auf der Oberseite der Zweige
	float up = FRONT_FACING ? 1.0 : 0.25;
	float n = vnoise(UV * vec2(40.0, 80.0) + COLOR.g * 13.0) * 0.6 + vnoise(UV * vec2(70.0, 140.0)) * 0.4;
	float s = smoothstep(0.62 - 0.38 * COLOR.r * snow, 0.75 - 0.38 * COLOR.r * snow, n) * up * COLOR.r;
	ALBEDO = mix(needle, vec3(0.9, 0.93, 0.97), s);
	ROUGHNESS = mix(0.85, 0.7, s);
	SPECULAR = 0.3;
	// Licht durch die Nadeln
	BACKLIGHT = vec3(0.06, 0.09, 0.05) * (1.0 - s);
}
