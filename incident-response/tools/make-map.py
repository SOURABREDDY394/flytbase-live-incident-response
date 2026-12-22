"""Cache a small attributed Esri World Imagery mosaic for the demo site."""
import math, json, pathlib, urllib.request, concurrent.futures, re
from PIL import Image
from io import BytesIO

root = pathlib.Path(__file__).resolve().parents[1]
z, lat, lon, width, height = 17, 18.5613, 73.6967, 3072, 1536
size = 256 * 2**z
cx = (lon+180)/360*size
cy = (1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*size
left, top = round(cx-width/2), round(cy-height/2)
tiles = [(x,y) for x in range(left//256,(left+width-1)//256+1)
                 for y in range(top//256,(top+height-1)//256+1)]
def fetch(tile):
    x,y=tile
    url=f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    req=urllib.request.Request(url,headers={"User-Agent":"FlytBase-Assignment-Prototype/1.0"})
    with urllib.request.urlopen(req,timeout=40) as r:
        return x,y,Image.open(BytesIO(r.read())).convert("RGB")
out=Image.new("RGB",(width,height))
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    for x,y,img in pool.map(fetch,tiles):
        out.paste(img,(x*256-left,y*256-top))
out.save(root/"public"/"site-imagery.jpg",quality=93)
p=root/"public"/"geo.js"
s=p.read_text()
s=re.sub(r"zoom: \d+, left: \d+, top: \d+, width: \d+, height: \d+",
         f"zoom: {z}, left: {left}, top: {top}, width: {width}, height: {height}",s)
p.write_text(s)
print(json.dumps(dict(left=left,top=top,tiles=len(tiles))))
(root/"public"/"map-metadata.json").write_text(json.dumps(dict(zoom=z,left=left,top=top,width=width,height=height,attribution="Esri World Imagery")))
