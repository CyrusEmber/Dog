"""Build a same-height, ground-aligned before / after / reference contact sheet.
Pass the initial render directory once to capture before.png; later passes reuse it.
"""
from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE / 'renders'
VIEWS = ('threeq', 'front', 'side', 'back')
# Tight subject bounds measured on the original 1536 x 1024 turnaround.
BOX = [(39,37,521,575),(590,157,828,527),(859,149,1261,527),(1270,157,1500,527)]
W, H, HEIGHT = 550, 327, 298
BG = '#f2eae7'

def panel(im):
    if im.mode == 'RGBA':
        im = im.crop(im.getchannel('A').getbbox())
    im = im.resize((round(im.width * HEIGHT / im.height), HEIGHT), Image.Resampling.LANCZOS)
    tile = Image.new('RGB',(W,H),BG)
    tile.paste(im,((W-im.width)//2, H-12-HEIGHT),im if im.mode=='RGBA' else None)
    return tile

def strip(directory):
    result = Image.new('RGB',(W,H*4),BG)
    for i, name in enumerate(VIEWS):
        result.paste(panel(Image.open(directory / (name+'.png'))),(0,i*H))
    return result

if __name__ == '__main__':
    if len(sys.argv)>1:
        strip(Path(sys.argv[1])).save(OUT / 'before.png')
    before = Image.open(OUT / 'before.png')
    current = strip(OUT)
    ref = Image.open(HERE / 'reference/dog_ref.jpg')
    sheet = Image.new('RGB',(3*W,4*H+36), BG)
    sheet.paste(before,(0,36))
    sheet.paste(current,(W,36))
    for i, box in enumerate(BOX):
        sheet.paste(panel(ref.crop(box)),(2*W,36+i*H))
    draw = ImageDraw.Draw(sheet)
    for i, title in enumerate(('BEFORE','REVISED','REFERENCE')):
        draw.text((i*W+W//2,17),title,fill='#473d42',anchor='mm',font=ImageFont.load_default(size=18))
    sheet.save(OUT / 'compare.png')
