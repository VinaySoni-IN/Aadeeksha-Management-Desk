#!/usr/bin/env python3
"""Regenerate the Aadeeksha launcher assets. Requires Pillow (python -m pip install Pillow).

The original badge is the source of truth. Maskable/adaptive artwork drops its outer
frame, not its name, and keeps all meaningful artwork inside each platform's safe zone.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import math

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'
RES = ROOT / 'android/app/src/main/res'
source = Image.open(ROOT / 'assets/brand/aadeeksha-badge.png').convert('RGBA')
R = Image.Resampling.LANCZOS

def field(size):
    img = Image.new('RGBA', (size, size))
    px = img.load()
    for y in range(size):
        t = y / max(1, size - 1)
        for x in range(size):
            glow = max(0, 1 - math.hypot(x/size - .47, y/size - .06) * 1.25)
            px[x, y] = (int(5 + 14*glow), int(19 + 40*glow - 8*t), int(46 + 55*glow - 18*t), 255)
    return img

def art_without_frame():
    # Keep the cap, A, swoosh, full name and subtitle. Fade just the outermost
    # background pixels so the crop blends into the full-bleed navy field.
    art = source.crop((23, 18, 489, 482))
    w, h = art.size
    mask = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((9, 9, w-10, h-10), radius=85, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(5))
    art.putalpha(mask)
    return art

def centered_art(size, portion):
    tile = field(size)
    art = art_without_frame()
    art.thumbnail((round(size * portion), round(size * portion)), R)
    tile.alpha_composite(art, ((size-art.width)//2, (size-art.height)//2))
    return tile

# "any" icons already have one gold frame; no outer plate or second frame.
for n in (192, 512):
    source.resize((n, n), R).save(PUBLIC / f'icon-{n}-v18.png')
# iOS masks full-bleed artwork itself. No transparent corners.
apple = field(512)
apple.alpha_composite(source)
apple.resize((180, 180), R).save(PUBLIC / 'apple-touch-icon-v18.png')
centered_art(512, .65).save(PUBLIC / 'icon-maskable-512-v18.png')
for name in ('icon-192', 'icon-512', 'icon-maskable-512', 'apple-touch-icon'):
    (PUBLIC / f'student-{name}-v18.png').write_bytes((PUBLIC / f'{name}-v18.png').read_bytes())
(ROOT / 'src/assets/logo-v18.png').write_bytes((PUBLIC / 'icon-512-v18.png').read_bytes())
for app, icon in [('teacher-app-icon', 'icon-192'), ('student-hub-icon', 'student-icon-192')]:
    (ROOT / f'docs/apps/{app}.png').write_bytes((PUBLIC / f'{icon}-v18.png').read_bytes())

# Android adaptive icon safe region is the central 66/108 of its 108dp canvas.
# .52 gives a little extra clearance; legacy icons use the full framed badge.
for density, legacy, adaptive in [('mdpi',48,108), ('hdpi',72,162), ('xhdpi',96,216), ('xxhdpi',144,324), ('xxxhdpi',192,432)]:
    folder = RES / f'mipmap-{density}'
    square = source.resize((legacy, legacy), R)
    square.save(folder / 'ic_launcher.png')
    square.save(folder / 'ic_launcher_round.png')
    centered_art(adaptive, .52).save(folder / 'ic_launcher_foreground.png')
for path in RES.glob('drawable*/splash.png'):
    w, h = Image.open(path).size
    splash = Image.new('RGBA', (w, h), '#071533')
    icon = source.resize((round(min(w,h)*.42),)*2, R)
    splash.alpha_composite(icon, ((w-icon.width)//2, (h-icon.height)//2))
    splash.convert('RGB').save(path)

# Status-bar badge is a silhouette: Android ignores colour and uses alpha only.
# At tiny sizes, the full name is unreadable; a clear A + orbit identifies the brand.
S = 768
mask = Image.new('L', (S, S), 0)
d = ImageDraw.Draw(mask)
d.polygon([(315,90),(453,90),(667,675),(522,675),(481,552),(283,552),(242,675),(101,675)], fill=255)
d.polygon([(382,224),(324,427),(440,427)], fill=0)
ring = Image.new('L', (S,S), 0)
r = ImageDraw.Draw(ring)
r.ellipse((44,292,724,488), outline=255, width=48)
ring = ring.rotate(15, resample=Image.Resampling.BICUBIC)
from PIL import ImageChops
mask = ImageChops.lighter(mask, ring)
rgba = Image.new('RGBA', (S,S), 'white')
rgba.putalpha(mask)
for size in (96,192):
    rgba.resize((size,size), R).save(PUBLIC / f'student-notify-badge-{size}-v2.png')

# Catch accidental cropping of the name or swoosh when masks change. White/gold
# pixels are meaningful artwork; Android requires those inside the central safe circle.
for path, radius in [(PUBLIC / 'icon-maskable-512-v18.png', .4),
                     (RES / 'mipmap-xxxhdpi/ic_launcher_foreground.png', 1/3)]:
    image = Image.open(path).convert('RGB')
    n = image.width
    for y in range(n):
        for x in range(n):
            r, g, b = image.getpixel((x, y))
            if (r > 165 and g > 125 and b < 105) or min(r, g, b) > 185:
                assert math.hypot(x + .5 - n/2, y + .5 - n/2) <= n * radius, f'{path}: artwork outside safe circle at {x},{y}'
print('Rendered full-name icons, Android resources and monochrome notification badges.')
