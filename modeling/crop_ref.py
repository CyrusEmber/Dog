# Run: python modeling/crop_ref.py
# Crops reference/dog_ref.jpg (1536x1024 sheet) into per-view PNGs under reference/crops/.
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
src = Image.open(os.path.join(HERE, 'reference', 'dog_ref.jpg')).convert('RGB')
out = os.path.join(HERE, 'reference', 'crops')
os.makedirs(out, exist_ok=True)
print('sheet size', src.size)

BOXES = {
    'threeq': (30, 30, 540, 600),
    'front': (580, 140, 850, 540),
    'side': (850, 140, 1270, 540),
    'back': (1260, 140, 1520, 540),
    'head_front': (40, 750, 250, 940),
    'head_side': (270, 750, 460, 940),
    'head_back': (480, 750, 680, 940),
    'paw': (720, 780, 840, 910),
    'tail': (860, 750, 1020, 940),
    'scarf': (1040, 780, 1250, 920),
    'palette': (1330, 750, 1450, 980),
}
for name, box in BOXES.items():
    im = src.crop(box)
    if im.width < 300:
        im = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
    im.save(os.path.join(out, name + '.png'))
    print('saved', name, im.size)
