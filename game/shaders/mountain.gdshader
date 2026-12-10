shader_type spatial;
// Berge aus echten Höhendaten: Schnee, Fels an steilen Stellen, Wald unter der Baumgrenze.
// Nah sieht es aus wie Schnee neben der Piste, fern wie ein Alpen-Panorama im Winter.

uniform float alt_offset = 0.0;      // Welt-y + alt_offset = Meter über Meer
uniform vec2 ell_center = vec2(0.0, -300.0);
uniform vec2 ell_axes = vec2(390.0, 560.0);
uniform float treeline = 2050.0;
uniform sampler2D snow_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;

varying vec3 wpos;
varying vec3 wnrm;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
	float s = 0.0; float a = 0.5;
	for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }
	return s;
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec2 p = wpos.xz;
	float dist = length(wpos - CAMERA_POSITION_WORLD);
	float alt = wpos.y + alt_offset;
	vec3 n = wnrm;
	// feine Struktur nah
	float near = clamp(1.0 - dist / 120.0, 0.0, 1.0);
	vec3 sn = texture(snow_n, p / 2.0).rgb * 2.0 - 1.0;
	// mittlere Struktur (Rinnen, Buckel) als Normale aus Rauschen
	float e = 6.0;
	float h0 = fbm(p * 0.012);
	float hx = fbm((p + vec2(e, 0.0)) * 0.012);
	float hz = fbm((p + vec2(0.0, e)) * 0.012);
	vec3 mid = vec3(h0 - hx, 0.0, h0 - hz) * 3.0;
	n = normalize(n + mid * (1.0 - near * 0.5) + vec3(sn.x, 0.0, sn.y) * 0.35 * near);
	float slope = 1.0 - n.y;
	float big = fbm(p * 0.004);

	vec3 snow = vec3(0.93, 0.95, 0.98) * (0.94 + 0.08 * big);
	// Fels: steil; mit Bändern und Schnee in flacheren Rinnen
	float strata = fbm(vec2(p.x * 0.02 + alt * 0.08, p.y * 0.02));
	vec3 rockc = mix(vec3(0.24, 0.23, 0.22), vec3(0.46, 0.44, 0.42), strata);
	// fern: Daten sind geglättet, darum früher Fels zeigen
	float far_k = smoothstep(300.0, 3000.0, dist);
	float rth = mix(0.3, 0.17, far_k);
	float rock = smoothstep(rth, rth + 0.12, slope + (big - 0.5) * 0.16 + (strata - 0.5) * 0.14);
	// auf sehr steilen Wänden hält kein Schnee
	rock = max(rock, smoothstep(0.42, 0.55, slope));
	// Wald unter der Baumgrenze (dunkle Fichten mit Schnee dazwischen)
	float ell = length((p - ell_center) / ell_axes);
	float outside = smoothstep(1.05, 1.5, ell);
	float tl = treeline + (fbm(p * 0.003) - 0.5) * 300.0;
	float forest = (1.0 - smoothstep(tl - 80.0, tl + 40.0, alt)) * (1.0 - smoothstep(0.42, 0.55, slope)) * outside;
	forest *= smoothstep(0.38, 0.5, fbm(p * 0.006 + 7.0));        // Lichtungen
	float trees = smoothstep(0.42, 0.62, vnoise(p * 0.35) * 0.6 + vnoise(p * 1.3) * 0.4);
	vec3 forestc = mix(vec3(0.85, 0.88, 0.92), vec3(0.06, 0.1, 0.07), 0.35 + 0.55 * trees);
	vec3 col = snow;
	col = mix(col, forestc, forest);
	col = mix(col, rockc, rock);
	ALBEDO = col;
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
	ROUGHNESS = mix(0.72, 0.92, max(rock, forest));
	SPECULAR = 0.35;
}
