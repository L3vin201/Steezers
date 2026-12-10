shader_type spatial;
// Schnee: präparierte Piste mit Cord-Rillen (Bahnen des Pistenfahrzeugs ~5.4 m, mit Nähten),
// daneben naturbelassener Schnee. Alles aus der Weltlage (keine UVs) – gilt für Gelände, Kicker, Wälle.

uniform vec3 tint : source_color = vec3(0.93, 0.95, 0.98);
uniform float groomed_half_width = 16.0;   // Cord nur im Park
uniform float corduroy = 1.0;
uniform float sparkle = 1.0;
uniform sampler2D cord_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D snow_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;

varying vec3 wpos;
varying vec3 wnrm;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
	float s = 0.0; float a = 0.5;
	for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.07; a *= 0.5; }
	return s;
}
vec3 unpack(vec3 c) { return c * 2.0 - 1.0; }

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec2 p = wpos.xz;
	float dist = length(wpos - CAMERA_POSITION_WORLD);
	float big = fbm(p * 0.05);
	// Tangenten auf der Fläche: x quer, z talwärts
	vec3 T = normalize(vec3(1.0, 0.0, 0.0) - wnrm * wnrm.x);
	vec3 B = normalize(cross(T, wnrm));

	// --- naturbelassener Schnee: feine Unebenheit
	vec3 sn = unpack(texture(snow_n, p / 2.0).rgb);
	vec3 sn2 = unpack(texture(snow_n, p / 9.0 + 0.37).rgb);
	vec2 bump = sn.xy * 0.5 + sn2.xy * 0.6;
	vec3 col = tint * (0.95 + 0.07 * big);

	// --- Piste: Bahnen des Pistenfahrzeugs
	float inpark = (1.0 - smoothstep(groomed_half_width - 0.6, groomed_half_width + 0.4, abs(wpos.x))) * corduroy;
	if (inpark > 0.0) {
		float lane_w = 5.4;
		float wob = (vnoise(vec2(wpos.z * 0.02, 3.1)) - 0.5) * 0.9;   // Bahnen leicht wellig
		float lx = wpos.x + 0.7 + wob;
		float lane = floor(lx / lane_w);
		float in_lane = fract(lx / lane_w);
		float seed = hash(vec2(lane, 7.0));
		vec2 cuv = vec2((lx + seed * 0.37) / 0.5, wpos.z / 0.5);
		vec3 cn = unpack(texture(cord_n, cuv).rgb);
		// Naht zwischen zwei Bahnen: kleiner Wulst
		float seam = 1.0 - smoothstep(0.0, 0.02, min(in_lane, 1.0 - in_lane));
		float seam_side = in_lane < 0.5 ? -1.0 : 1.0;
		vec2 cb = cn.xy * 1.2 + vec2(seam * seam_side * 0.6, 0.0);
		// abgefahrene Stellen: Cord schwächer (Spuren der Fahrer)
		float worn = smoothstep(0.45, 0.8, fbm(vec2(wpos.x * 0.9, wpos.z * 0.08)));
		cb *= 1.0 - worn * 0.65;
		bump = mix(bump, cb + sn.xy * 0.25, inpark);
		// jede Bahn minimal andere Helligkeit (sieht man von weitem)
		col *= 1.0 + (seed - 0.5) * 0.035 * inpark + seam * 0.03 * inpark;
	}
	vec3 n_world = normalize(wnrm + (T * bump.x + B * bump.y) * 0.55);
	NORMAL = normalize((VIEW_MATRIX * vec4(n_world, 0.0)).xyz);
	ALBEDO = col;
	ROUGHNESS = 0.66;
	SPECULAR = 0.42;
	// Glitzern: einzelne Körner leuchten in der Sonne
	vec3 cell = floor(wpos * 70.0);
	float g = step(0.986, hash3(cell)) * clamp(1.0 - dist / 22.0, 0.0, 1.0) * sparkle;
	ROUGHNESS = mix(ROUGHNESS, 0.06, g);
	SPECULAR = mix(SPECULAR, 1.0, g);
}
