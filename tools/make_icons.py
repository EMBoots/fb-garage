"""Draw the app icons (app/icons/*.png) with the standard library only: the orange car on a dark tile,
same as the favicon. Run again if the design changes:  python tools/make_icons.py"""
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "app", "icons")

BG, CAR, WHEEL = (0x30, 0x30, 0x30), (0xff, 0xa0, 0x33), (0x11, 0x11, 0x11)
# favicon geometry, 32 x 32 units
BODY = [(5, 20), (27, 20), (25, 15), (20, 14), (17, 10), (10, 10), (7, 14), (5, 15)]
WHEELS = [(10, 21, 3), (22, 21, 3)]


def inside(poly, x, y):
    c = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def color_at(u, v, rounded, scale):
    """u, v in 0..32 tile units; `scale` shrinks the car toward the centre (maskable icons need a safe zone)"""
    if rounded:
        r = 6
        cx, cy = min(max(u, r), 32 - r), min(max(v, r), 32 - r)
        if (u - cx) ** 2 + (v - cy) ** 2 > r * r:
            return None
    x, y = 16 + (u - 16) / scale, 16.5 + (v - 16) / scale
    for wx, wy, wr in WHEELS:
        if (x - wx) ** 2 + (y - wy) ** 2 <= wr * wr:
            return WHEEL
    if inside(BODY, x, y):
        return CAR
    return BG


def render(size, rounded=True, scale=1.0, ss=4):
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    u = (px + (sx + 0.5) / ss) * 32 / size
                    v = (py + (sy + 0.5) / ss) * 32 / size
                    c = color_at(u, v, rounded, scale)
                    if c:
                        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; acc[3] += 255
            n = ss * ss
            a = acc[3] // n
            if a:
                k = acc[3] / 255
                row += bytes([int(acc[0] / k), int(acc[1] / k), int(acc[2] / k), a])
            else:
                row += b"\0\0\0\0"
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, size, rounded, scale in (("icon-192.png", 192, True, 1.0), ("icon-512.png", 512, True, 1.0),
                                        ("icon-180.png", 180, False, 0.9), ("icon-maskable-512.png", 512, False, 0.72)):
        with open(os.path.join(OUT, name), "wb") as f:
            f.write(render(size, rounded, scale))
        print("wrote", name)


if __name__ == "__main__":
    main()
