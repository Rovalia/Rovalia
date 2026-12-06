import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
W, H = 640, 480
im = Image.open(src).convert("RGB")
if len(sys.argv) > 3:
    # recorte explícito x0,y0,x1,y1 (puede salirse de la foto: se rellena con el borde espejado)
    from PIL import ImageOps
    x0, y0, x1, y1 = map(int, sys.argv[3].split(","))
    m = 600
    big = Image.new("RGB", (im.width + 2*m, im.height + 2*m))
    big.paste(ImageOps.mirror(im), (m - im.width, m)); big.paste(im, (m, m)); big.paste(ImageOps.mirror(im), (m + im.width, m))
    im = big.crop((x0 + m, y0 + m, x1 + m, y1 + m))
# recorte centrado a 4:3
w, h = im.size
r = W / H
if w / h > r: nw = int(h * r); im = im.crop(((w - nw)//2, 0, (w - nw)//2 + nw, h))
else: nh = int(w / r); im = im.crop((0, (h - nh)//2, w, (h - nh)//2 + nh))
im = im.resize((W, H))
im.save(dst.replace(".y4m", ".jpg"))
y, u, v = im.convert("YCbCr").split()
u = u.resize((W//2, H//2)); v = v.resize((W//2, H//2))
frame = y.tobytes() + u.tobytes() + v.tobytes()
with open(dst, "wb") as f:
    f.write(f"YUV4MPEG2 W{W} H{H} F10:1 Ip A1:1 C420jpeg\n".encode())
    for _ in range(10):
        f.write(b"FRAME\n" + frame)
