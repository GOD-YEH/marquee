// Marquee: frosted-glass blur behind the player controls.
//
// The controls are drawn in a transparent window above mpv's window, and a
// window can't blur what is underneath it. So mpv blurs the video itself,
// only inside the controls' rounded rectangles. The app updates the rectangles
// (in output-image pixels) at runtime through --glsl-shader-opts. While there are
// none, because the controls are hidden, both passes are left out (WHEN).

//!PARAM mq_sigma
//!DESC Blur strength (Gaussian sigma, output pixels)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 40.0
20.0
//!PARAM mq0x
//!DESC Glass 0 left (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq0y
//!DESC Glass 0 top (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq0w
//!DESC Glass 0 width (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq0h
//!DESC Glass 0 height (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq0r
//!DESC Glass 0 corner radius (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 8192.0
0.0
//!PARAM mq0a
//!DESC Glass 0 opacity
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 1.0
0.0
//!PARAM mq1x
//!DESC Glass 1 left (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq1y
//!DESC Glass 1 top (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq1w
//!DESC Glass 1 width (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq1h
//!DESC Glass 1 height (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq1r
//!DESC Glass 1 corner radius (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 8192.0
0.0
//!PARAM mq1a
//!DESC Glass 1 opacity
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 1.0
0.0
//!PARAM mq2x
//!DESC Glass 2 left (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq2y
//!DESC Glass 2 top (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq2w
//!DESC Glass 2 width (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq2h
//!DESC Glass 2 height (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq2r
//!DESC Glass 2 corner radius (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 8192.0
0.0
//!PARAM mq2a
//!DESC Glass 2 opacity
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 1.0
0.0
//!PARAM mq3x
//!DESC Glass 3 left (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq3y
//!DESC Glass 3 top (px)
//!TYPE DYNAMIC float
//!MINIMUM -16384.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq3w
//!DESC Glass 3 width (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq3h
//!DESC Glass 3 height (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 16384.0
0.0
//!PARAM mq3r
//!DESC Glass 3 corner radius (px)
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 8192.0
0.0
//!PARAM mq3a
//!DESC Glass 3 opacity
//!TYPE DYNAMIC float
//!MINIMUM 0.0
//!MAXIMUM 1.0
0.0

//!HOOK OUTPUT
//!BIND HOOKED
//!SAVE MQBLURX
//!WHEN mq0a mq0w * mq1a mq1w * + mq2a mq2w * + mq3a mq3w * +
//!DESC marquee glass (horizontal blur)

// Coverage (0..1, anti-aliased) of pixel p by a rounded rectangle.
float mq_rrect(vec2 p, vec4 r, float rad) {
    if (r.z <= 0.0 || r.w <= 0.0) return 0.0;
    rad = min(rad, 0.5 * min(r.z, r.w));
    vec2 h = 0.5 * r.zw;
    vec2 q = abs(p - (r.xy + h)) - h + rad;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
    return clamp(0.5 - d, 0.0, 1.0);
}

// Glass coverage at p, combining all slots.
float mq_mask(vec2 p) {
    float m = 0.0;
    m = max(m, mq_rrect(p, vec4(mq0x, mq0y, mq0w, mq0h), mq0r) * mq0a);
    m = max(m, mq_rrect(p, vec4(mq1x, mq1y, mq1w, mq1h), mq1r) * mq1a);
    m = max(m, mq_rrect(p, vec4(mq2x, mq2y, mq2w, mq2h), mq2r) * mq2a);
    m = max(m, mq_rrect(p, vec4(mq3x, mq3y, mq3w, mq3h), mq3r) * mq3a);
    return m;
}

// Is p inside any active slot, grown by g pixels vertically (the 2nd pass reads rows above/below)?
bool mq_near(vec2 p, float g) {
    if (mq0a > 0.0 && mq0w > 0.0 && p.x >= mq0x - 1.0 && p.x <= mq0x + mq0w + 1.0 && p.y >= mq0y - g && p.y <= mq0y + mq0h + g) return true;
    if (mq1a > 0.0 && mq1w > 0.0 && p.x >= mq1x - 1.0 && p.x <= mq1x + mq1w + 1.0 && p.y >= mq1y - g && p.y <= mq1y + mq1h + g) return true;
    if (mq2a > 0.0 && mq2w > 0.0 && p.x >= mq2x - 1.0 && p.x <= mq2x + mq2w + 1.0 && p.y >= mq2y - g && p.y <= mq2y + mq2h + g) return true;
    if (mq3a > 0.0 && mq3w > 0.0 && p.x >= mq3x - 1.0 && p.x <= mq3x + mq3w + 1.0 && p.y >= mq3y - g && p.y <= mq3y + mq3h + g) return true;
    return false;
}

vec4 hook() {
    vec2 p = HOOKED_pos * HOOKED_size;
    if (!mq_near(p, ceil(3.0 * max(mq_sigma, 0.5)) + 2.0)) return HOOKED_tex(HOOKED_pos);

    float s = max(mq_sigma, 0.5);
    float R = min(ceil(3.0 * s), 96.0);
    vec4 acc = HOOKED_tex(HOOKED_pos);
    float wsum = 1.0;
    // Pairs of texels are fetched with one bilinear sample (offset between them).
    for (int k = 1; k <= 96; k += 2) {
        float i = float(k);
        if (i > R) break;
        float w1 = exp(-0.5 * i * i / (s * s));
        float w2 = exp(-0.5 * (i + 1.0) * (i + 1.0) / (s * s));
        float w = w1 + w2;
        float o = (i * w1 + (i + 1.0) * w2) / w;
        acc += (HOOKED_texOff(vec2(1.0, 0.0) * o) + HOOKED_texOff(-vec2(1.0, 0.0) * o)) * w;
        wsum += 2.0 * w;
    }
    return acc / wsum;
}

//!HOOK OUTPUT
//!BIND HOOKED
//!BIND MQBLURX
//!WHEN mq0a mq0w * mq1a mq1w * + mq2a mq2w * + mq3a mq3w * +
//!DESC marquee glass (vertical blur + frost)

// Coverage (0..1, anti-aliased) of pixel p by a rounded rectangle.
float mq_rrect(vec2 p, vec4 r, float rad) {
    if (r.z <= 0.0 || r.w <= 0.0) return 0.0;
    rad = min(rad, 0.5 * min(r.z, r.w));
    vec2 h = 0.5 * r.zw;
    vec2 q = abs(p - (r.xy + h)) - h + rad;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
    return clamp(0.5 - d, 0.0, 1.0);
}

// Glass coverage at p, combining all slots.
float mq_mask(vec2 p) {
    float m = 0.0;
    m = max(m, mq_rrect(p, vec4(mq0x, mq0y, mq0w, mq0h), mq0r) * mq0a);
    m = max(m, mq_rrect(p, vec4(mq1x, mq1y, mq1w, mq1h), mq1r) * mq1a);
    m = max(m, mq_rrect(p, vec4(mq2x, mq2y, mq2w, mq2h), mq2r) * mq2a);
    m = max(m, mq_rrect(p, vec4(mq3x, mq3y, mq3w, mq3h), mq3r) * mq3a);
    return m;
}

// Is p inside any active slot, grown by g pixels vertically (the 2nd pass reads rows above/below)?
bool mq_near(vec2 p, float g) {
    if (mq0a > 0.0 && mq0w > 0.0 && p.x >= mq0x - 1.0 && p.x <= mq0x + mq0w + 1.0 && p.y >= mq0y - g && p.y <= mq0y + mq0h + g) return true;
    if (mq1a > 0.0 && mq1w > 0.0 && p.x >= mq1x - 1.0 && p.x <= mq1x + mq1w + 1.0 && p.y >= mq1y - g && p.y <= mq1y + mq1h + g) return true;
    if (mq2a > 0.0 && mq2w > 0.0 && p.x >= mq2x - 1.0 && p.x <= mq2x + mq2w + 1.0 && p.y >= mq2y - g && p.y <= mq2y + mq2h + g) return true;
    if (mq3a > 0.0 && mq3w > 0.0 && p.x >= mq3x - 1.0 && p.x <= mq3x + mq3w + 1.0 && p.y >= mq3y - g && p.y <= mq3y + mq3h + g) return true;
    return false;
}

vec4 hook() {
    vec4 orig = HOOKED_tex(HOOKED_pos);
    vec2 p = HOOKED_pos * HOOKED_size;
    float m = mq_mask(p);
    if (m <= 0.0) return orig;
    vec4 b = vec4(0.0);
    {

    float s = max(mq_sigma, 0.5);
    float R = min(ceil(3.0 * s), 96.0);
    vec4 acc = MQBLURX_tex(MQBLURX_pos);
    float wsum = 1.0;
    // Pairs of texels are fetched with one bilinear sample (offset between them).
    for (int k = 1; k <= 96; k += 2) {
        float i = float(k);
        if (i > R) break;
        float w1 = exp(-0.5 * i * i / (s * s));
        float w2 = exp(-0.5 * (i + 1.0) * (i + 1.0) / (s * s));
        float w = w1 + w2;
        float o = (i * w1 + (i + 1.0) * w2) / w;
        acc += (MQBLURX_texOff(vec2(0.0, 1.0) * o) + MQBLURX_texOff(-vec2(0.0, 1.0) * o)) * w;
        wsum += 2.0 * w;
    }
    b = acc / wsum;
    }
    // Frost: a touch more saturation, slightly darker, like a real glass material.
    float l = dot(b.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 c = mix(vec3(l), b.rgb, 1.25) * 0.84;
    return vec4(mix(orig.rgb, clamp(c, 0.0, 1.0), m), orig.a);
}
