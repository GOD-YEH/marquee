// Marquee: picture modes for the Windows player (Settings > Video > Picture > Mode).
//
// The same maths as the in-page player (src/web/upscaler.ts) and Android
// (android/app/.../player/PictureMode.kt); see docs/STANDARDS.md, "Picture modes".
// The app sets mq_mode through --glsl-shader-opts: 0 Standard (the picture is
// left alone), 1 Vivid, 2 Cinema. It keeps it at 0 for HDR video.
//
// MAIN is the frame right after it's turned into RGB, still gamma-encoded and
// before scaling, so the mode costs one pass at the video's own size, and
// Standard costs nothing (WHEN).

//!PARAM mq_mode
//!DESC Picture mode: 0 Standard, 1 Vivid, 2 Cinema
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 2.0
0.0

//!HOOK MAIN
//!BIND HOOKED
//!WHEN mq_mode
//!DESC Marquee picture mode

const vec3 MQ_LUMA = vec3(0.2126, 0.7152, 0.0722);
// Vivid: how far colour is stretched from grey, in linear light.
const float MQ_VIVID = 1.4;

vec4 hook() {
    vec4 c = HOOKED_tex(HOOKED_pos);
    if (mq_mode < 0.5) return c;
    vec3 e = clamp(c.rgb, 0.0, 1.0);
    // Cinema: film and TV mastering's 2.4 gamma instead of about 2.2.
    if (mq_mode > 1.5) return vec4(pow(e, vec3(2.4 / 2.2)), c.a);
    vec3 lin = pow(e, vec3(2.2));
    float y = dot(lin, MQ_LUMA);
    vec3 d = lin - vec3(y);
    // Stretch the colour, but no further than the edge of the colour range, so
    // the strongest colours keep their hue.
    vec3 up = (1.0 - y) / max(d, vec3(1e-6));
    vec3 dn = y / max(-d, vec3(1e-6));
    vec3 room = mix(up, dn, vec3(lessThan(d, vec3(0.0))));
    float s = min(MQ_VIVID, max(1.0, min(room.r, min(room.g, room.b))));
    return vec4(pow(max(vec3(y) + s * d, 0.0), vec3(1.0 / 2.2)), c.a);
}
