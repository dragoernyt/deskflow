"""Laver app- og fane-ikoner ud fra Dragør Nyts DN-ikon (2048 x 2048).
Kør: python3 scripts/lav_ikoner.py <kilde.png>  (fra mappen web)
Test-ikonerne får et rødt bånd med TEST øverst."""
import sys
from PIL import Image, ImageDraw, ImageFont

ROED = (230, 44, 44)
FONT = "/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf"

kilde = Image.open(sys.argv[1]).convert("RGBA")
hvid = Image.new("RGBA", kilde.size, (255, 255, 255, 255))
kilde = Image.alpha_composite(hvid, kilde).convert("RGB")
S = kilde.size[0]

test = kilde.copy()
d = ImageDraw.Draw(test)
h = int(S * 0.15)
d.rectangle([0, 0, S, h], fill=ROED)
f = ImageFont.truetype(FONT, int(h * 0.62))
d.text((S / 2, h / 2 + h * 0.04), "TEST", font=f, fill="white", anchor="mm")

for navn, billede in (("ikon", kilde), ("ikon-test", test)):
    for st in (32, 180, 192, 512):
        billede.resize((st, st), Image.LANCZOS).save(f"public/{navn}-{st}.png")
print("ok")
