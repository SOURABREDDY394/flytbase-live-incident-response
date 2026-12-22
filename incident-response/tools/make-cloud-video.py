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
    im=Image.new('RGB',(1280,800),'#f2f4f1');d=ImageDraw.Draw(im)
    d.rectangle((0,0,230,800),fill='#1b2925')
    d.text((28,32),'FlytBase',font=font('segoeuib.ttf',28),fill='#f4f6f1')
    d.text((28,75),'Incident management',font=font('segoeui.ttf',14),fill='#b4c4b8')
    d.line((28,116,200,116),fill='#45574c',width=1)
    d.text((28,143),'Walkthrough',font=font('segoeui.ttf',17),fill='#d5e3d7')
    d.text((280,135),title,font=font('segoeuib.ttf',48),fill='#202d28')
    d.text((282,205),subtitle,font=font('segoeui.ttf',22),fill='#53655b')
    d.line((282,258,1215,258),fill='#c7d0c9',width=2)
    for i,line in enumerate(lines):
        y=300+i*92;d.rounded_rectangle((282,y,1215,y+70),radius=10,fill='#ffffff',outline='#dce2dc',width=2)
        d.text((304,y+17),line,font=font('segoeuib.ttf',23),fill='#202d28')
    d.text((282,742),'Live Incident Response',font=font('segoeui.ttf',15),fill='#65766b')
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
