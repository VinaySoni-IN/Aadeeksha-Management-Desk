#!/usr/bin/env python3
"""Render Aadeeksha's launcher art from the original badge (requires Pillow and NumPy).

The original cap, A, swoosh and both lines of lettering are retained. Isolating
those elements rather than fading a rectangular crop avoids a visible inner tile.
The maskable master fits within Android's central 80% circle; the native adaptive
foreground is scaled for its central 66/108 circle. Launcher masks vary by device.
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'
RES = ROOT / 'android/app/src/main/res'
SOURCE = Image.open(ROOT / 'assets/brand/aadeeksha-badge.png').convert('RGB')
R = Image.Resampling.LANCZOS
MASTER = 1024


def extract_parts():
    """Extract the badge artwork without the old background and gold frame."""
    pixels = np.asarray(SOURCE, dtype=np.float32)
    red, green, blue = pixels[:, :, 0], pixels[:, :, 1], pixels[:, :, 2]
    # Light lettering and the yellow swoosh, with their antialiased boundaries.
    light = np.clip((np.minimum.reduce([red, green, blue]) - 110) / 30, 0, 1)
    gold = np.clip((red - blue - 15) / 25, 0, 1) * np.clip((red - 80) / 30, 0, 1)
    mask = np.maximum(light, gold)
    # The cap is dark blue, so retain its interior as well as its gold/white edge.
    cap = Image.new('L', SOURCE.size)
    ImageDraw.Draw(cap).polygon([(100,126), (171,60), (280,31), (193,126),
                                (145,132), (161,158), (202,159), (256,110), (245,74)], fill=255)
    top = np.maximum(mask, np.asarray(cap, dtype=np.float32) / 255)
    top[315:, :] = 0
    lower = mask.copy()
    lower[:328, :] = 0
    parts = []
    for values, bounds, radius in [(top, (92,26,441,315), 5), (lower, (49,328,473,468), 3)]:
        alpha = Image.fromarray((values * 255).astype('uint8')).filter(ImageFilter.MaxFilter(radius)).filter(ImageFilter.GaussianBlur(.5))
        part = SOURCE.convert('RGBA')
        part.putalpha(alpha)
        parts.append(part.crop(bounds))
    return parts


MARK, LETTERING = extract_parts()


def field(size):
    """One continuous full-bleed navy background, with no border or inner plate."""
    y, x = np.mgrid[0:size, 0:size] / size
    glow = np.maximum(0, 1 - np.hypot(x - .47, y - .04) * 1.2)
    pixels = np.empty((size, size, 4), dtype=np.uint8)
    pixels[:, :, 0] = 5 + 14 * glow
    pixels[:, :, 1] = 19 + 40 * glow - 8 * y
    pixels[:, :, 2] = 46 + 55 * glow - 18 * y
    pixels[:, :, 3] = 255
    return Image.fromarray(pixels, 'RGBA')


def draw_art(size, scale=1):
    """Position the elements as a group, optionally scaled around the centre."""
    layer = Image.new('RGBA', (size, size))
    # Layout measured in 512-unit coordinates, rendered at master resolution.
    for part, box, top in [(MARK, (370, 235), 57), (LETTERING, (350, 105), 303)]:
        max_w, max_h = (size * box[0] / 512 * scale, size * box[1] / 512 * scale)
        factor = min(max_w / part.width, max_h / part.height)
        art = part.resize((round(part.width * factor), round(part.height * factor)), R)
        y = round(size * (.5 + (top / 512 - .5) * scale))
        layer.alpha_composite(art, ((size - art.width) // 2, y))
    return layer


def tile(size, scale=1):
    image = field(size)
    image.alpha_composite(draw_art(size, scale))
    return image


# Launcher artwork is square (1:1). A thin gold frame sits inside each
# launcher's safe area; adaptive launchers may still mask it to a circle/squircle.
def frame(image, bounds, radius, width):
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle(bounds, radius=radius, outline=(246, 198, 92, 255), width=width)

# Any / iOS artwork retains the full badge, inset within a fine square frame.
visible = tile(MASTER).crop((102, 102, 922, 922)).resize((MASTER, MASTER), R)
frame(visible, (12, 12, MASTER-13, MASTER-13), 190, 7)
for size in (192, 512):
    icon = visible.resize((size, size), R)
    corner = Image.new('L', (size * 4, size * 4))
    ImageDraw.Draw(corner).rounded_rectangle((0, 0, size*4-1, size*4-1), radius=round(size*4*.22), fill=255)
    icon.putalpha(corner.resize((size, size), R))
    icon.save(PUBLIC / f'icon-{size}-v20.png')
visible.resize((180, 180), R).save(PUBLIC / 'apple-touch-icon-v20.png')

# Maskable and adaptive launchers use a circular frame that survives common OS
# masks. Keep the full artwork inside that frame without shrinking it.
maskable = tile(MASTER)
ImageDraw.Draw(maskable).ellipse((105, 105, 918, 918), outline=(246,198,92,255), width=6)
maskable.resize((512, 512), R).save(PUBLIC / 'icon-maskable-512-v20.png')
for name in ('icon-192', 'icon-512', 'icon-maskable-512', 'apple-touch-icon'):
    (PUBLIC / f'student-{name}-v20.png').write_bytes((PUBLIC / f'{name}-v20.png').read_bytes())
for app, icon in [('teacher-app-icon', 'icon-192'), ('student-hub-icon', 'student-icon-192')]:
    (ROOT / f'docs/apps/{app}.png').write_bytes((PUBLIC / f'{icon}-v20.png').read_bytes())

adaptive = tile(MASTER, scale=(66/108)/.8)
radius = round(MASTER*(33/108)-5)
c = MASTER//2
ImageDraw.Draw(adaptive).ellipse((c-radius, c-radius, c+radius, c+radius), outline=(246,198,92,255), width=6)
for density, legacy, native in [('mdpi',48,108), ('hdpi',72,162), ('xhdpi',96,216), ('xxhdpi',144,324), ('xxxhdpi',192,432)]:
    folder = RES / f'mipmap-{density}'
    icon = Image.open(PUBLIC / 'icon-512-v20.png').resize((legacy, legacy), R)
    icon.save(folder / 'ic_launcher.png')
    icon.save(folder / 'ic_launcher_round.png')
    adaptive.resize((native, native), R).save(folder / 'ic_launcher_foreground.png')

for image, radius in [(maskable, .4), (adaptive, 33/108)]:
    rgb = np.asarray(image.convert('RGB'))
    red, green, blue = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    feature = ((red > 165) & (green > 125) & (blue < 105)) | ((red > 185) & (green > 185) & (blue > 185))
    ys, xs = np.where(feature)
    assert len(xs), 'No badge artwork detected'
    max_radius = np.hypot(xs + .5 - MASTER/2, ys + .5 - MASTER/2).max() / MASTER
    assert max_radius <= radius, f'Artwork extends outside safe circle: {max_radius:.4f} > {radius:.4f}'
print('Rendered v20 square launcher artwork and checked maskable/adaptive safe areas.')
