#!/usr/bin/env python3
"""توليد أيقونات Infinity Family من الشعار المعتمد.

المصدر: downloads/infinity-family-logo-1.png (1254×1254، محتواه 73.2%×74.7% في الوسط).
المخرجات:
  - أندرويد: res/mipmap-*/ic_launcher.png، ic_launcher_round.png،
             ic_launcher_foreground.png، ic_launcher_background.png
             (Adaptive Icon عبر mipmap-anydpi-v26)
  - الموقع: assets/infinity-family-logo.png (1024)، assets/icon-192.png،
            assets/icon-512.png، assets/apple-touch-icon.png (180)
الخلفية: #00224B كما في الهوية، والمحتوى يُثبَّت داخل مساحة آمنة
حتى لا تقصّ قناع سامسونج/أندرويد أطراف الشجرة أو ∞.
"""
import os
from PIL import Image, ImageDraw

SRC = "/workspace/downloads/infinity-family-logo-1.png"
REPO = "/workspace/work/family-tree"
RES = os.path.join(REPO, "android/app/src/main/res")
ASSETS = os.path.join(REPO, "assets")
BG = (0, 34, 75)            # #00224B
SUPER = 1024                # لوحة عمل عالية الدقة ثم تصغير لكل كثافة

# أبعاد المحتوى في الصورة المصدر (قياس فعلي بالعتبة على الإضاءة)
C = dict(x0=165, y0=164, x1=1082, y1=1100)

DENSITIES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
ADAPTIVE = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}


def normalize_bg(img):
    """توحيد خلفية الشعار مع #00224B بالضبط: وحدات البكسل الداكنة (الخلفية) تصير
    اللون نفسه، والمحتوى يبقى بعتقه، وبينهما انتقال ناعم — فلا يظهر خط فاصل
    بين الصورة والخلفية في الأيقونة أو شاشة البداية."""
    from PIL import ImageEnhance
    w, h = img.size
    px = img.load()
    out = Image.new("RGB", (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            L = 0.2126 * r + 0.7152 * g + 0.0722 * b
            t = (L - 22.0) / 20.0
            t = 0.0 if t < 0 else (1.0 if t > 1 else t)
            t = t * t * (3 - 2 * t)
            op[x, y] = (int(round(BG[0] * (1 - t) + r * t)),
                        int(round(BG[1] * (1 - t) + g * t)),
                        int(round(BG[2] * (1 - t) + b * t)))
    return out


def content_box(img):
    w = img.size[0]
    k = w / 1254.0
    return tuple(int(round(v * k)) for v in (C["x0"], C["y0"], C["x1"], C["y1"]))


def scale_to_content(img, canvas, frac):
    """تكبير الصورة بحيث يشغل المحتوى frac من قطر اللوحة، في الوسط تمامًا."""
    box = content_box(img)
    cw, ch = box[2] - box[0], box[3] - box[1]
    target = canvas * frac
    k = target / max(cw, ch)
    nw, nh = max(1, int(round(img.size[0] * k))), max(1, int(round(img.size[1] * k)))
    big = img.resize((nw, nh), Image.LANCZOS)
    b = tuple(int(round(v * k)) for v in box)
    ox = int(round(canvas / 2 - (b[0] + b[2]) / 2))
    oy = int(round(canvas / 2 - (b[1] + b[3]) / 2))
    return big, ox, oy


def square_master(img, frac, opaque=True):
    """لوحة مربعة بخلفية #00224B والمحتوى بحجم frac (يُغطّى الإطار كله فلا خط فاصل)."""
    canvas = Image.new("RGB", (SUPER, SUPER), BG)
    big, ox, oy = scale_to_content(img, SUPER, frac)
    if opaque:
        canvas.paste(big, (ox, oy))
        return canvas
    # طبقة شفافة: المحتوى فقط مع تلاشٍ دائري ناعم يذوب في خلفية #00224B
    layer = Image.new("RGBA", (SUPER, SUPER), (0, 0, 0, 0))
    layer.paste(big.convert("RGBA"), (ox, oy))
    mask = Image.new("L", (SUPER, SUPER), 0)
    d = ImageDraw.Draw(mask)
    # دائرة صلبة حتى 0.40 ثم تلاشٍ إلى 0.50 من العرض
    steps = 120
    for i in range(steps, 0, -1):
        r = SUPER * (0.40 + 0.10 * i / steps)
        a = int(255 * (1 - i / float(steps)) ** 1.4)
        d.ellipse([SUPER / 2 - r, SUPER / 2 - r, SUPER / 2 + r, SUPER / 2 + r], fill=a)
    layer.putalpha(mask)
    out = Image.new("RGBA", (SUPER, SUPER), BG + (255,))
    out.alpha_composite(layer)
    return out.convert("RGB")


def adaptive_foreground(img, frac):
    """طبقة أمامية شفافة للأيقونة التكيّفية (108dp) والمحتوى داخل المنطقة الآمنة."""
    layer = Image.new("RGBA", (SUPER, SUPER), (0, 0, 0, 0))
    big, ox, oy = scale_to_content(img, SUPER, frac)
    layer.paste(big.convert("RGBA"), (ox, oy))
    # تلاشٍ دائري عند الحدود: يمنع أي حافة مستطيلة عند تركيب الطبقة على #00224B
    mask = Image.new("L", (SUPER, SUPER), 0)
    d = ImageDraw.Draw(mask)
    steps = 120
    for i in range(steps, 0, -1):
        r = SUPER * (0.46 + 0.10 * i / steps)
        a = int(255 * (1 - i / float(steps)) ** 1.5)
        d.ellipse([SUPER / 2 - r, SUPER / 2 - r, SUPER / 2 + r, SUPER / 2 + r], fill=a)
    layer.putalpha(mask)
    return layer


def save(img, path, size):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.resize((size, size), Image.LANCZOS).save(path, "PNG", optimize=True)
    print("·", os.path.relpath(path, REPO), size)


def main():
    src = normalize_bg(Image.open(SRC).convert("RGB"))

    # الأيقونة التقليدية: المحتوى 76% مع تغطية كاملة للوحة (لا خط فاصل)
    legacy = square_master(src, 0.76, opaque=True)
    # الأيقونة المستديرة: نفس الشيء ثم قناع دائري
    round_master = Image.new("RGB", (SUPER, SUPER), BG)
    rbig, rox, roy = scale_to_content(src, SUPER, 0.70)
    round_master.paste(rbig, (rox, roy))
    rmask = Image.new("L", (SUPER, SUPER), 0)
    ImageDraw.Draw(rmask).ellipse([0, 0, SUPER - 1, SUPER - 1], fill=255)
    round_rgba = round_master.convert("RGBA")
    round_rgba.putalpha(rmask)
    # الأيقونة التكيّفية: المحتوى 62% ليبقى داخل المنطقة الآمنة (66dp من 108)
    fg = adaptive_foreground(src, 0.60)
    bg = Image.new("RGB", (SUPER, SUPER), BG)

    for dpi, size in DENSITIES.items():
        base = os.path.join(RES, "mipmap-" + dpi)
        save(legacy, os.path.join(base, "ic_launcher.png"), size)
        save(round_rgba, os.path.join(base, "ic_launcher_round.png"), size)

    for dpi, size in ADAPTIVE.items():
        base = os.path.join(RES, "mipmap-" + dpi)
        save(fg, os.path.join(base, "ic_launcher_foreground.png"), size)
        save(bg, os.path.join(base, "ic_launcher_background.png"), size)

    # أصول الموقع
    os.makedirs(ASSETS, exist_ok=True)
    save(legacy, os.path.join(ASSETS, "infinity-family-logo.png"), 1024)
    save(legacy, os.path.join(ASSETS, "icon-512.png"), 512)
    save(legacy, os.path.join(ASSETS, "icon-192.png"), 192)
    save(legacy, os.path.join(ASSETS, "apple-touch-icon.png"), 180)
    save(legacy, os.path.join(ASSETS, "favicon-32.png"), 32)


if __name__ == "__main__":
    main()
