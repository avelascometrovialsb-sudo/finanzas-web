"""Genera los íconos PNG de la app (python app/icons/make_icons.py)."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).parent
TOP, BOTTOM = (124, 92, 255), (79, 47, 224)


def icon(size, maskable=False, rounded=True):
    s = size * 4  # supersampling
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    grad = Image.new("RGBA", (s, s))
    gd = ImageDraw.Draw(grad)
    for y in range(s):
        t = y / s
        gd.line([(0, y), (s, y)], fill=tuple(int(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)) + (255,))
    mask = Image.new("L", (s, s), 0)
    md = ImageDraw.Draw(mask)
    if rounded and not maskable:
        md.rounded_rectangle([0, 0, s, s], radius=int(s * 0.225), fill=255)
    else:
        md.rectangle([0, 0, s, s], fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    pad = s * (0.24 if maskable else 0.17)
    # dona de presupuesto
    box = [pad, pad, s - pad, s - pad]
    w = int(s * 0.11)
    d.arc(box, 0, 360, fill=(255, 255, 255, 70), width=w)
    d.arc(box, -90, 180, fill=(255, 255, 255, 255), width=w)
    d.arc(box, 180, 235, fill=(255, 196, 77, 255), width=w)
    # barras en el centro
    cx, cy = s / 2, s / 2
    bw = s * 0.06
    for i, h in enumerate((0.10, 0.17, 0.13)):
        x = cx - bw * 2.2 + i * bw * 1.6
        d.rounded_rectangle([x, cy + s * 0.09 - s * h, x + bw, cy + s * 0.09], radius=int(bw / 3), fill=(255, 255, 255, 255))
    return img.resize((size, size), Image.LANCZOS)


icon(192).save(OUT / "icon-192.png")
icon(512).save(OUT / "icon-512.png")
icon(512, maskable=True).save(OUT / "icon-maskable-512.png")
# iOS aplica sus propias esquinas: el apple-touch-icon va cuadrado y sin transparencia
icon(180, rounded=False).convert("RGB").save(OUT / "apple-touch-icon.png")
print("ok")
