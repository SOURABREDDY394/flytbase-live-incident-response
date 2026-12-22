"""Compose a silent visual preview from the actual shared-room browser capture.

Run capture-cloud.mjs first. The candidate records their own voice separately.
"""
from pathlib import Path
import json, math, subprocess
from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

root=Path(__file__).resolve().parents[1]
capture=json.loads((root/'tmp/cloud-capture-latest.json').read_text())
frames=Path(capture['dir']); parts=root/'tmp/cloud-video-parts';parts.mkdir(parents=True,exist_ok=True)
ff=imageio_ffmpeg.get_ffmpeg_exe(); fonts=Path('C:/Windows/Fonts')
def font(name,size): return ImageFont.truetype(str(fonts/name),size)
def card(number,title,subtitle,lines):
    im=Image.new('RGB',(1280,800),'#142019');d=ImageDraw.Draw(im)
    for x in range(0,1280,40):d.line((x,0,x,800),fill='#1b291f')
    for y in range(0,800,40):d.line((0,y,1280,y),fill='#1b291f')
    for r in range(80,700,24):d.ellipse((970-r*1.6,-140-r*.55,970+r*1.6,-140+r*.55),outline='#30412e',width=1)
    d.rectangle((55,43,84,46),fill='#d9bd88')
    d.text((99,32),'FLYTBASE  /  RESPONSE WORKSPACE',font=font('consola.ttf',18),fill='#d9bd88')
    d.line((55,72,1225,72),fill='#43533f',width=2)
    d.text((55,165),f'FIELD ATLAS  /  {number:02}',font=font('consola.ttf',17),fill='#d9bd88')
    d.text((52,209),title,font=font('georgia.ttf',54),fill='#f1efe3')
    d.text((56,287),subtitle,font=font('segoeui.ttf',23),fill='#aebbad')
    for i,line in enumerate(lines):
        y=365+i*87;d.rounded_rectangle((55,y,1225,y+67),radius=12,fill='#233128',outline='#43533f',width=2)
        d.text((76,y+20),f'0{i+1}',font=font('consola.ttf',17),fill='#d9bd88')
        d.text((130,y+13),line,font=font('segoeuib.ttf',24),fill='#eae9dc')
    d.line((55,731,1225,731),fill='#43533f',width=2)
    d.text((55,749),'LIVE INCIDENT RESPONSE  /  VISUAL PREVIEW',font=font('consola.ttf',15),fill='#aebbad')
    out=parts/f'card-{number}.png';im.save(out);return out
def encode(args,out):
    subprocess.run([ff,'-hide_banner','-loglevel','error','-y',*args,'-an','-c:v','libx264','-preset','fast','-crf','22','-pix_fmt','yuv420p','-threads','2',str(out)],check=True)
sequence=[]
def title(n,t,s,lines):
    png=card(n,t,s,lines);out=parts/f'part-{len(sequence):02}.mp4'
    encode(['-loop','1','-framerate','24','-i',str(png),'-t','4','-vf',"zoompan=z='1.01+0.0002*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=1280x800:fps=24,fade=t=in:st=0:d=0.25,fade=t=out:st=3.75:d=0.25"],out)
    sequence.append(out)
def footage(start,count):
    out=parts/f'part-{len(sequence):02}.mp4'
    encode(['-framerate',str(capture['fps']),'-start_number',str(start),'-i',str(frames/'%05d.jpg'),'-t',str(count/capture['fps']),'-vf','fps=24'],out)
    sequence.append(out)
title(1,'Live Incident Response','A shared operational picture for changing incidents.',['Map and camera context','People, messages and annotations','A record for review'])
footage(0,90)
title(2,'Testing the picture','The browser is one source of evidence.',['Compare the rendered screen','Read the room and source view','Check identities and freshness'])
footage(90,36)
title(3,'Controlled defects','Run the same checks with faults enabled.',['Double join','Stale telemetry labelled live','Duplicate event after reconnect'])
footage(126,78)
footage(204,30)
title(4,'Review the record','A narrated walkthrough should use your own voice.',['Review the two-page design brief','Record the live room and fault demonstration'])
listing=parts/'concat.txt';listing.write_text(''.join(f"file '{p.name}'\n" for p in sequence),encoding='utf-8')
out=root/'artifacts/FlytBase-Walkthrough-Draft.mp4'
subprocess.run([ff,'-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i',str(listing),'-c','copy',str(out)],check=True)
print(out)
