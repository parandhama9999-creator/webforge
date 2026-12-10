#!/usr/bin/env python3
"""Generate WebForge desktop icons (PNG, ICO, ICNS) with no external libraries.

Draws the app mark at 1024x1024 (dark rounded tile + orange anvil + spark),
then box-filters it down to every size Tauri needs.
"""
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "src-tauri", "icons")
MASTER = 1024


def clamp(x, a, b):
    return a if x < a else b if x > b else x


def lerp(a, b, t):
    return a + (b - a) * t


def rounded_rect(x, y, w, h, r):
    cx = clamp(x, r, w - r)
    cy = clamp(y, r, h - r)
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= r * r


def point_in_poly(x, y, pts):
    inside = False
    n = len(pts)
    j = n - 1
    for i in range(n):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def render():
    w = h = MASTER
    buf = bytearray(w * h * 4)
    poly_base = [(205, 762), (819, 762), (776, 838), (248, 838)]
    poly_body = [(265, 636), (759, 636), (792, 762), (232, 762)]
    poly_top = [(388, 536), (636, 536), (650, 636), (374, 636)]
    poly_horn = [(636, 560), (792, 596), (759, 636), (650, 636)]
    bboxes = []
    for p in (poly_base, poly_body, poly_top, poly_horn):
        xs = [q[0] for q in p]
        ys = [q[1] for q in p]
        bboxes.append((min(xs), min(ys), max(xs), max(ys)))

    radius = 196
    for y in range(h):
        t = y / (h - 1)
        bg = (int(lerp(18, 7, t)), int(lerp(34, 13, t)), int(lerp(56, 22, t)))
        grid = (43, 74, 104)
        grid_a = 0.07 if (y % 128 < 3) else 0.0
        for x in range(w):
            o = (y * w + x) * 4
            if not rounded_rect(x, y, w, h, radius):
                buf[o:o + 4] = b"\x00\x00\x00\x00"
                continue
            r, g, b = bg
            if grid_a:
                r = int(lerp(r, grid[0], grid_a))
                g = int(lerp(g, grid[1], grid_a))
                b = int(lerp(b, grid[2], grid_a))
            if x % 128 < 3:
                r = int(lerp(r, grid[0], 0.07))
                g = int(lerp(g, grid[1], 0.07))
                b = int(lerp(b, grid[2], 0.07))
            # soft glow behind the anvil
            d = ((x - 512) ** 2 + (y - 720) ** 2) ** 0.5
            if d < 430:
                a = (1 - d / 430) ** 2 * 0.16
                r = int(lerp(r, 224, a))
                g = int(lerp(g, 120, a))
                b = int(lerp(b, 24, a))
            buf[o] = r
            buf[o + 1] = g
            buf[o + 2] = b
            buf[o + 3] = 255

    # anvil with vertical metal gradient
    for bi, poly in enumerate((poly_base, poly_body, poly_top, poly_horn)):
        x0, y0, x1, y1 = bboxes[bi]
        for y in range(max(0, int(y0)), min(h, int(y1) + 1)):
            tt = clamp((y - 536) / (838 - 536), 0, 1)
            r = int(lerp(255, 224, tt))
            g = int(lerp(177, 120, tt))
            b = int(lerp(77, 24, tt))
            for x in range(max(0, int(x0)), min(w, int(x1) + 1)):
                if point_in_poly(x, y, poly):
                    o = (y * w + x) * 4
                    buf[o] = r
                    buf[o + 1] = g
                    buf[o + 2] = b
                    buf[o + 3] = 255

    # 4-point spark + dots
    star = [(214, 300), (238, 356), (294, 380), (238, 404), (214, 460),
            (190, 404), (134, 380), (190, 356)]
    for y in range(300, 461):
        for x in range(134, 295):
            if point_in_poly(x, y, star):
                o = (y * w + x) * 4
                buf[o:o + 4] = bytes((255, 227, 176, 255))
    for cx, cy, rr in ((742, 300, 18), (662, 224, 11), (300, 700, 7)):
        for y in range(cy - rr, cy + rr + 1):
            for x in range(cx - rr, cx + rr + 1):
                if (x - cx) ** 2 + (y - cy) ** 2 <= rr * rr:
                    o = (y * w + x) * 4
                    buf[o:o + 4] = bytes((255, 227, 176, 255))
    return buf


def downsample(buf, src, size):
    if size == src:
        return bytes(buf)
    factor = src // size
    out = bytearray(size * size * 4)
    area = factor * factor
    for y in range(size):
        for x in range(size):
            r = g = b = a = 0
            for dy in range(factor):
                row = (y * factor + dy) * src
                for dx in range(factor):
                    o = (row + x * factor + dx) * 4
                    r += buf[o]
                    g += buf[o + 1]
                    b += buf[o + 2]
                    a += buf[o + 3]
            o = (y * size + x) * 4
            out[o] = r // area
            out[o + 1] = g // area
            out[o + 2] = b // area
            out[o + 3] = a // area
    return bytes(out)


def png_bytes(rgba, size):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    rows = b"".join(b"\x00" + rgba[y * size * 4:(y + 1) * size * 4] for y in range(size))
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def make_ico(images):
    entries = []
    offset = 6 + 16 * len(images)
    header = struct.pack("<HHH", 0, 1, len(images))
    for size, data in images:
        dim = 0 if size >= 256 else size
        entries.append(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        offset += len(data)
    return header + b"".join(entries) + b"".join(d for _, d in images)


def make_icns(images):
    body = b""
    for typ, data in images:
        body += typ + struct.pack(">I", len(data) + 8) + data
    return b"icns" + struct.pack(">I", len(body) + 8) + body


def main():
    os.makedirs(OUT, exist_ok=True)
    master = render()
    sizes = [16, 32, 64, 128, 256, 512, 1024]
    pngs = {s: png_bytes(downsample(master, MASTER, s), s) for s in sizes}

    open(os.path.join(OUT, "32x32.png"), "wb").write(pngs[32])
    open(os.path.join(OUT, "64x64.png"), "wb").write(pngs[64])
    open(os.path.join(OUT, "128x128.png"), "wb").write(pngs[128])
    open(os.path.join(OUT, "128x128@2x.png"), "wb").write(pngs[256])
    open(os.path.join(OUT, "icon.png"), "wb").write(pngs[512])
    open(os.path.join(OUT, "icon-1024.png"), "wb").write(pngs[1024])

    ico = make_ico([(s, pngs[s]) for s in (16, 32, 64, 128, 256)])
    open(os.path.join(OUT, "icon.ico"), "wb").write(ico)

    icns = make_icns([(b"ic08", pngs[256]), (b"ic09", pngs[512]), (b"ic10", pngs[1024])])
    open(os.path.join(OUT, "icon.icns"), "wb").write(icns)

    # Windows Store logos (Tauri checks these for MSIX; harmless for NSIS).
    for name, size in (("Square30x30Logo.png", 32), ("Square44x44Logo.png", 64),
                       ("Square71x71Logo.png", 128), ("Square89x89Logo.png", 128),
                       ("Square107x107Logo.png", 128), ("Square142x142Logo.png", 256),
                       ("Square150x150Logo.png", 256), ("Square284x284Logo.png", 512),
                       ("Square310x310Logo.png", 512), ("StoreLogo.png", 64)):
        open(os.path.join(OUT, name), "wb").write(pngs[size])

    print("icons written to", OUT)


if __name__ == "__main__":
    main()
