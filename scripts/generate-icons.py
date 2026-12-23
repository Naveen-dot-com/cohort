#!/usr/bin/env python3
"""
Generates crisp, anti-aliased PWA icons for Cohort using only Python stdlib
(zlib + struct) — zero external dependencies.

Palette:
  - Background (Warm Linen):   #F5F2EB
  - Primary (Sage Green):      #8FA392 (deep shade #4D6351 for crisp icon contrast)
  - Accent (Warm Terracotta):  #C28E76
  - Charcoal:                  #2F3437
"""
import math
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend", "icons")
os.makedirs(OUT_DIR, exist_ok=True)


def write_png(path, width, height, rgba_bytes):
    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def lerp(a, b, t):
    return a + (b - a) * t


def blend(dst, src, alpha):
    if alpha <= 0.0:
        return dst
    if alpha >= 1.0:
        return src
    return tuple(lerp(dst[i], src[i], alpha) for i in range(3))


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0))) if edge1 != edge0 else (1.0 if x >= edge1 else 0.0)
    return t * t * (3.0 - 2.0 * t)


def sdf_rounded_box(px, py, cx, cy, hw, hh, r):
    dx = abs(px - cx) - (hw - r)
    dy = abs(py - cy) - (hh - r)
    outside = math.hypot(max(dx, 0.0), max(dy, 0.0))
    inside = min(max(dx, dy), 0.0)
    return outside + inside - r


def render_icon(size, maskable=False):
    linen = hex_rgb("#F5F2EB")
    linen_dark = hex_rgb("#EAE5D9")
    sage_deep = hex_rgb("#3F5343")
    sage_mid = hex_rgb("#687F6C")
    sage_light = hex_rgb("#8FA392")
    terracotta = hex_rgb("#C28E76")
    white = (255, 253, 249)

    buf = bytearray(size * size * 4)
    scale = 1.0 if maskable else 0.92
    corner = 0.0 if maskable else size * 0.22
    aa = max(1.0, size * 0.008)

    cx = size * 0.5
    cy = size * 0.5

    # Open geometric "C" ring + terracotta cohort dot (representing scholars orbiting together)
    ring_r = size * (0.245 if maskable else 0.285)
    ring_w = size * (0.068 if maskable else 0.078)
    gap_half_angle = math.radians(40)  # open right side of C

    # Terracotta companion dot nestled in the opening of the C
    dot_x = cx + ring_r * 0.92
    dot_y = cy
    dot_r = size * (0.056 if maskable else 0.064)

    for y in range(size):
        fy = (y + 0.5) / size
        for x in range(size):
            fx = (x + 0.5) / size
            px = x + 0.5
            py = y + 0.5

            # Outer rounded-square squircle mask (full bleed for maskable)
            if maskable:
                bg_alpha = 1.0
            else:
                d_bg = sdf_rounded_box(px, py, cx, cy, size * 0.5, size * 0.5, corner)
                bg_alpha = 1.0 - smoothstep(-aa, aa, d_bg)

            if bg_alpha <= 0.0:
                continue

            # Subtle diagonal warm linen gradient base with deep sage inner plaque
            t = max(0.0, min(1.0, fx * 0.45 + fy * 0.55))
            col = tuple(lerp(sage_deep[i], sage_mid[i], t * 0.65) for i in range(3))

            # Subtle top light specular sheen (Apple Liquid Glass feel)
            spec = max(0.0, 1.0 - fy * 1.65) ** 2 * 0.16
            col = blend(col, linen, spec)

            # Faint inner sage border glow on non-maskable
            if not maskable:
                d_inner = sdf_rounded_box(px, py, cx, cy, size * 0.47, size * 0.47, corner * 0.88)
                ring_edge = 1.0 - smoothstep(0.0, size * 0.012, abs(d_inner))
                col = blend(col, white, ring_edge * 0.18)

            # Compute open arc "C" SDF with rounded endcaps
            dx = px - cx
            dy = py - cy
            dist = math.hypot(dx, dy)
            ang = math.atan2(dy, dx)

            if abs(ang) >= gap_half_angle:
                d_arc = abs(dist - ring_r) - ring_w * 0.5
            else:
                # Distance to nearest rounded cap
                cap_x = cx + math.cos(gap_half_angle) * ring_r
                cap_y_top = cy - math.sin(gap_half_angle) * ring_r
                cap_y_bot = cy + math.sin(gap_half_angle) * ring_r
                d_top = math.hypot(px - cap_x, py - cap_y_top)
                d_bot = math.hypot(px - cap_x, py - cap_y_bot)
                d_arc = min(d_top, d_bot) - ring_w * 0.5

            # Soft shadow under the C
            sdx = px - cx
            sdy = py - (cy + size * 0.015)
            sdist = math.hypot(sdx, sdy)
            sang = math.atan2(sdy, sdx)
            if abs(sang) >= gap_half_angle:
                d_shadow = abs(sdist - ring_r) - ring_w * 0.5
            else:
                cap_x = cx + math.cos(gap_half_angle) * ring_r
                d_shadow = min(
                    math.hypot(px - cap_x, py - (cy + size * 0.015 - math.sin(gap_half_angle) * ring_r)),
                    math.hypot(px - cap_x, py - (cy + size * 0.015 + math.sin(gap_half_angle) * ring_r)),
                ) - ring_w * 0.5
            shadow_a = (1.0 - smoothstep(-size * 0.02, size * 0.04, d_shadow)) * 0.22
            col = blend(col, (22, 30, 24), shadow_a)

            # Foreground warm linen "C"
            c_alpha = 1.0 - smoothstep(-aa, aa, d_arc)
            c_col = tuple(lerp(white[i], linen_dark[i], fy * 0.45) for i in range(3))
            col = blend(col, c_col, c_alpha)

            # Terracotta cohort dot
            d_dot = math.hypot(px - dot_x, py - dot_y) - dot_r
            d_dot_shadow = math.hypot(px - dot_x, py - (dot_y + size * 0.012)) - dot_r
            col = blend(col, (28, 22, 18), (1.0 - smoothstep(-size * 0.012, size * 0.03, d_dot_shadow)) * 0.20)
            dot_alpha = 1.0 - smoothstep(-aa, aa, d_dot)
            col = blend(col, terracotta, dot_alpha)

            idx = (y * size + x) * 4
            buf[idx] = int(max(0, min(255, round(col[0]))))
            buf[idx + 1] = int(max(0, min(255, round(col[1]))))
            buf[idx + 2] = int(max(0, min(255, round(col[2]))))
            buf[idx + 3] = int(max(0, min(255, round(bg_alpha * 255))))

    return bytes(buf)


def write_svg():
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="Cohort">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#3F5343"/>
      <stop offset="100%" stop-color="#607864"/>
    </linearGradient>
    <linearGradient id="cMark" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFDF9"/>
      <stop offset="100%" stop-color="#EAE5D9"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <rect x="4" y="4" width="120" height="120" rx="24" fill="none" stroke="rgba(255,253,249,0.22)" stroke-width="1.5"/>
  <path d="M 91.9 40.6 A 36.5 36.5 0 1 0 91.9 87.4" fill="none" stroke="url(#cMark)" stroke-width="11" stroke-linecap="round"/>
  <circle cx="97.5" cy="64" r="8.2" fill="#C28E76"/>
</svg>
"""
    with open(os.path.join(OUT_DIR, "icon.svg"), "w", encoding="utf-8") as f:
        f.write(svg)


def main():
    write_svg()
    specs = [
        ("icon-192.png", 192, False),
        ("icon-512.png", 512, False),
        ("icon-maskable-512.png", 512, True),
        ("apple-touch-icon.png", 180, True),
        ("favicon-32.png", 32, False),
    ]
    for filename, sz, mask in specs:
        pixels = render_icon(sz, maskable=mask)
        path = os.path.join(OUT_DIR, filename)
        write_png(path, sz, sz, pixels)
        print(f"Generated {path} ({sz}x{sz}, maskable={mask})")


if __name__ == "__main__":
    main()
