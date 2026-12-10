shader_type spatial;
render_mode cull_disabled;
// Oranges Sicherheitsnetz: Maschen ~10 cm, oben und unten ein Band.
uniform vec3 color : source_color = vec3(1.0, 0.38, 0.05);
varying vec3 lpos;
void vertex() { lpos = VERTEX; }
void fragment() {
	vec2 p = vec2(UV.x * 40.0, UV.y * 12.0);
	vec2 g = abs(fract(p + vec2(p.y * 0.5, 0.0)) - 0.5);
	float line = step(0.42, max(g.x, g.y));
	float band = step(UV.y, 0.05) + step(0.95, UV.y);
	ALPHA = clamp(line + band, 0.0, 1.0);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	ALBEDO = color;
	ROUGHNESS = 0.8;
}
