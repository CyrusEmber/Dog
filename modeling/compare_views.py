"""Build previous / current / design sheets. Pass the previous render directory
once to capture the baseline strips; subsequent passes reuse those strips."""
from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE / 'renders'
FULL = [('threeq',(39,37,521,575)),('front',(590,157,828,527)),
        ('side',(859,149,1261,527)),('back',(1270,157,1500,527))]
DETAIL = [('face',(48,751,246,939)),('brush',(870,754,1015,935)),
          ('sole',(728,790,833,900)),('kerchief',(1050,796,1242,915))]
BG = '#f2eae7'
H, HEIGHT = 327, 298

def panel(im, width, *, fixed=False):
    if im.mode == 'RGBA' and not fixed:
        im = im.crop(im.getchannel('A').getbbox())
    scale = min(width/im.width, HEIGHT/im.height)
    im = im.resize((round(im.width*scale),round(im.height*scale)),Image.Resampling.LANCZOS)
    tile = Image.new('RGB',(width,H),BG)
    tile.paste(im,((width-im.width)//2,H-12-im.height),im if im.mode=='RGBA' else None)
    return tile

def strip(directory, views, width, fixed):
    result = Image.new('RGB',(width,H*len(views)),BG)
    for row,(name,_) in enumerate(views):
        with Image.open(directory / (name+'.png')) as im:
            result.paste(panel(im,width,fixed=fixed),(0,row*H))
    return result

def compare(views, width, fixed, baseline, output, previous, ref):
    if previous:
        strip(previous,views,width,fixed).save(OUT / baseline)
    sheet = Image.new('RGB',(3*width,H*len(views)+36),BG)
    with Image.open(OUT / baseline) as before:
        sheet.paste(before,(0,36))
    sheet.paste(strip(OUT,views,width,fixed),(width,36))
    for row,(_,box) in enumerate(views):
        sheet.paste(panel(ref.crop(box),width),(2*width,36+row*H))
    draw = ImageDraw.Draw(sheet)
    for i,title in enumerate(('PREVIOUS','REVISED','REFERENCE')):
        draw.text((i*width+width//2,17),title,fill='#473d42',anchor='mm',
                  font=ImageFont.load_default(size=18))
    sheet.save(OUT / output)

if __name__ == '__main__':
    previous = Path(sys.argv[1]) if len(sys.argv)>1 else None
    with Image.open(HERE / 'reference/dog_ref.jpg') as ref:
        compare(FULL,550,False,'before.png','compare.png',previous,ref)
        compare(DETAIL,365,True,'details_before.png','details.png',previous,ref)
