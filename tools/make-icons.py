"""Draws the Spellen app icons (PNG) with the standard library only.

Design (512 x 512 units): rounded pink tile (#E0457B) with a white 2x2 grid,
one cell golden yellow (#F5B942, deeper than --ok for contrast on white/pink).
The grid sits well inside the central 80% so the icon is maskable-safe.
Run from the repo root: python tools/make-icons.py
"""
import struct
import zlib

PINK = (0xE0, 0x45, 0x7B)
WHITE = (0xFF, 0xFF, 0xFF)
GOLD = (0xF5, 0xB9, 0x42)

# Geometry in a 512-unit space.
TILE_RADIUS = 112
CELL = 130
GAP = 20
CELL_RADIUS = 28
START = (512 - (2 * CELL + GAP)) / 2  # 116 -> inside the central 80% (51..461)
CELLS = []
for row in range(2):
    for col in range(2):
        x = START + col * (CELL + GAP)
        y = START + row * (CELL + GAP)
        CELLS.append((x, y, x + CELL, y + CELL, GOLD if (row, col) == (0, 1) else WHITE))


def inside_round_rect(px, py, x0, y0, x1, y1, r):
    if px < x0 or px > x1 or py < y0 or py > y1:
        return False
    cx = min(max(px, x0 + r), x1 - r)
    cy = min(max(py, y0 + r), y1 - r)
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r


def sample(px, py):
    """Returns (r, g, b, a) at a point in 512-unit space."""
    if not inside_round_rect(px, py, 0, 0, 512, 512, TILE_RADIUS):
        return (0, 0, 0, 0)
    for x0, y0, x1, y1, color in CELLS:
        if inside_round_rect(px, py, x0, y0, x1, y1, CELL_RADIUS):
            return color + (255,)
    return PINK + (255,)


def render(size, ss=4):
    scale = 512 / size
    rows = []
    for y in range(size):
        row = bytearray([0])  # filter type 0
        for x in range(size):
            r = g = b = a = 0
            for sy in range(ss):
                for sx in range(ss):
                    pr, pg, pb, pa = sample((x + (sx + 0.5) / ss) * scale, (y + (sy + 0.5) / ss) * scale)
                    r += pr * pa
                    g += pg * pa
                    b += pb * pa
                    a += pa
            n = ss * ss
            if a == 0:
                row += bytes((0, 0, 0, 0))
            else:
                row += bytes((round(r / a), round(g / a), round(b / a), round(a / n)))
        rows.append(bytes(row))
    return b''.join(rows)


def png(size):
    def chunk(tag, data):
        body = tag + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xFFFFFFFF)

    header = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header)
            + chunk(b'IDAT', zlib.compress(render(size), 9)) + chunk(b'IEND', b''))


def svg():
    def hexc(c):
        return '#%02X%02X%02X' % c

    parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
             '  <rect width="512" height="512" rx="%d" fill="%s"/>' % (TILE_RADIUS, hexc(PINK))]
    for x0, y0, x1, y1, color in CELLS:
        parts.append('  <rect x="%g" y="%g" width="%d" height="%d" rx="%d" fill="%s"/>'
                     % (x0, y0, CELL, CELL, CELL_RADIUS, hexc(color)))
    parts.append('</svg>')
    return '\n'.join(parts) + '\n'


if __name__ == '__main__':
    for size in (192, 512):
        with open('icons/icon-%d.png' % size, 'wb') as f:
            f.write(png(size))
    with open('icons/icon.svg', 'w', newline='\n') as f:
        f.write(svg())
    print('icons written')
