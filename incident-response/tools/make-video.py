"""Build a silent, captioned walkthrough draft from real browser captures.

Record the candidate's voice with /record.html. No synthesized speech is used.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageEnhance
import json, subprocess, math, imageio_ffmpeg, sys
root=Path(__file__).resolve().parents[1]
tmp=root/"tmp"/"video"; plates=tmp/"plates"; parts=tmp/"parts"; demo=tmp/"demo-composed"
for p in (parts,demo): p.mkdir(parents=True,exist_ok=True)
art=root/"artifacts"; art.mkdir(exist_ok=True)
ff=imageio_ffmpeg.get_ffmpeg_exe()
fonts=Path("C:/Windows/Fonts")
def font(file,size): return ImageFont.truetype(str(fonts/file),size)
F=lambda s:font("segoeui.ttf",s)
B=lambda s:font("segoeuib.ttf",s)
M=lambda s:font("consola.ttf",s)
S=lambda s:font("georgia.ttf",s)
BG=(16,24,21); PANEL=(26,38,31); LINE=(54,70,56); TEXT=(238,237,222)
MUT=(164,178,157); GOLD=(207,179,129); GREEN=(145,175,148)
W,H=1280,720
def rounded(d,box,r,fill,outline=None,width=1):
    d.rounded_rectangle(box,radius=r,fill=fill,outline=outline,width=width)
def wrap(d,text,ft,maxw):
    words=text.split(); lines=[]; row=""
    for word in words:
        new=(row+" "+word).strip()
        if d.textlength(new,font=ft)>maxw and row: lines.append(row); row=word
        else: row=new
    if row: lines.append(row)
    return lines
def block(d,x,y,text,ft,color,maxw,leading):
    for line in wrap(d,text,ft,maxw):
        d.text((x,y),line,font=ft,fill=color); y+=leading
    return y
def canvas(num,title,sub):
    im=Image.new("RGB",(W,H),BG); d=ImageDraw.Draw(im)
    for x in range(0,W,48): d.line((x,0,x,H),fill=(23,34,27),width=1)
    for y in range(0,H,48): d.line((0,y,W,y),fill=(23,34,27),width=1)
    for r in range(70,620,20):
        d.ellipse((1040-r*1.8,-145-r*.65,1040+r*1.8,-145+r*.65),outline=(34,49,35),width=1)
    d.line((52,57,1228,57),fill=LINE,width=1)
    d.rectangle((52,30,76,32),fill=GOLD)
    d.text((88,20),"FLYTBASE  /  RESPONSE WORKSPACE",font=M(15),fill=GOLD)
    d.text((1110,20),f"FIELD / {num:02}",font=M(15),fill=MUT)
    d.text((52,80),title,font=S(44),fill=TEXT)
    if sub: d.text((54,145),sub,font=F(20),fill=MUT)
    d.line((52,674,1228,674),fill=LINE,width=1)
    d.text((52,686),"LIVE INCIDENT RESPONSE  /  DESIGN WALKTHROUGH",font=M(13),fill=MUT)
    return im,d
def place_shot(im,filename,box):
    shot=Image.open(plates/filename).convert("RGB")
    x,y,w,h=box
    d=ImageDraw.Draw(im); rounded(d,(x-4,y-4,x+w+4,y+h+4),10,LINE)
    shot=ImageOps.contain(shot,(w,h),Image.Resampling.LANCZOS)
    im.paste(shot,(x+(w-shot.width)//2,y+(h-shot.height)//2))
def save(im,n): im.save(plates/f"scene-{n}.png")

# Opening image uses the same attributed map as the product.
im=Image.open(root/"public"/"site-imagery.jpg").convert("RGB")
im=ImageOps.fit(im,(W,H),Image.Resampling.LANCZOS)
im=ImageEnhance.Color(im).enhance(.65)
overlay=Image.new("RGBA",(W,H)); od=ImageDraw.Draw(overlay)
for x in range(W):
    a=int(244-145*(x/W))
    od.line((x,0,x,H),fill=(*BG,a))
im=Image.alpha_composite(im.convert("RGBA"),overlay).convert("RGB"); d=ImageDraw.Draw(im)
d.rectangle((54,46,82,49),fill=GOLD); d.text((94,34),"FLYTBASE  /  ENGINEERING ASSIGNMENT",font=M(16),fill=GOLD)
d.text((52,205),"Live Incident",font=S(67),fill=TEXT)
d.text((52,285),"Response",font=S(67),fill=TEXT)
block(d,56,395,"A shared operational picture, with evidence for every live claim.",F(26),MUT,640,36)
d.line((55,655,1220,655),fill=LINE,width=1)
d.text((55,674),"DESIGN  /  BUILD  /  VALIDATION",font=M(15),fill=GOLD)
d.text((1100,674),"01 / 07",font=M(15),fill=MUT)
d.text((1000,635),"Imagery © Esri",font=M(12),fill=TEXT)
save(im,0)

im,d=canvas(2,"Product architecture","The room connects existing telemetry to a shared record.")
cards=[("01","Starter Cockpit","Simulator publishes position, state and video over the existing interfaces."),
       ("02","Room bridge","Socket-derived data, participant events and a local incident record."),
       ("03","Browser clients","Map, camera, telemetry, chat and history update together.")]
for i,(n,t,b) in enumerate(cards):
    x=52+i*398
    rounded(d,(x,235,x+350,520),16,PANEL,LINE,2)
    d.text((x+20,255),n,font=M(19),fill=GOLD)
    for k in range(4): d.line((x+22,305+k*10,x+115+k*15,305+k*10),fill=GREEN,width=2)
    d.text((x+20,360),t,font=B(26),fill=TEXT)
    block(d,x+20,405,b,F(20),MUT,310,27)
    if i<2: d.line((x+358,377,x+390,377),fill=GOLD,width=3); d.polygon([(x+385,370),(x+396,377),(x+385,384)],fill=GOLD)
d.text((54,575),"WHEP video remains tied to the selected drone.",font=F(23),fill=TEXT)
save(im,1)

im,d=canvas(3,"Directing the build","One coding session, divided into verifiable passes.")
stages=[("01","Connect","Consume the starter socket and retain source timestamps."),
        ("02","Build","Make room actions, map context and freshness visible."),
        ("03","Verify","Exercise real browsers and compare independent sources.")]
for i,(n,t,b) in enumerate(stages):
    y=210+i*138
    rounded(d,(52,y,1228,y+112),14,PANEL,LINE,2)
    rounded(d,(72,y+22,132,y+82),10,(47,59,42),LINE)
    d.text((86,y+35),n,font=M(22),fill=GOLD)
    d.text((158,y+19),t,font=B(29),fill=TEXT)
    d.text((158,y+60),b,font=F(22),fill=MUT)
save(im,2)

im,d=canvas(4,"Testing by meaning","A correct API response alone cannot prove a correct screen.")
place_shot(im,"validation.png",(664,230,550,310))
for i,(t,b) in enumerate([("Screen","What the user sees"),("Socket view","What the bridge received"),("Simulator","What the source reports")]):
    y=220+i*112
    rounded(d,(52,y,570,y+90),12,PANEL,LINE)
    d.text((70,y+12),t,font=B(24),fill=TEXT)
    d.text((70,y+48),b,font=F(20),fill=MUT)
block(d,668,568,"The checker never reads the defect switches.",F(20),GOLD,540,27)
save(im,3)

im,d=canvas(6,"Three defects, three risks","The same checker runs with every defect setting.")
for i,(n,t,b) in enumerate([
    ("01","Double join","Rapid joining duplicates a participant on screen."),
    ("02","Stale as live","A stopped stream appears current and changes altitude."),
    ("03","Duplicate replay","Reconnection repeats an event in the visible record.")]):
    y=211+i*139
    rounded(d,(52,y,1228,y+115),14,PANEL,LINE,2)
    d.text((75,y+30),n,font=M(24),fill=GOLD)
    d.text((140,y+18),t,font=B(27),fill=TEXT)
    d.text((140,y+60),b,font=F(22),fill=MUT)
save(im,5)

im,d=canvas(7,"Next two weeks","The local prototype establishes the workflow and its limits.")
rounded(d,(52,215,610,612),16,PANEL,LINE,2)
rounded(d,(636,215,1228,612),16,PANEL,LINE,2)
d.text((76,238),"Prototype scope",font=B(27),fill=TEXT)
block(d,76,294,"Name-only joining, one local JSON record and sampled telemetry. The current checks cover selected paths and a short stability sample.",F(23),MUT,500,34)
d.text((661,238),"Next priorities",font=B(27),fill=TEXT)
for i,t in enumerate(["Durable incident storage","Production access model","Real phone and network trials","Long sessions and latency under load"]):
    y=295+i*62
    d.ellipse((662,y+7,671,y+16),fill=GOLD)
    block(d,686,y,t,F(22),MUT,510,30)
save(im,6)

if "--plates-only" in sys.argv:
    print("Scene plates ready.")
    sys.exit(0)

# Frame the actual browser demonstration with small chapter captions.
captions=[(0,"LIVE ROOM","Selected drone and camera"),(8,"VALIDATION","Enable two reversible defects"),
          (14,"BROWSER RUN","Checks run without fault flags"),(22,"REPORT","Compare observed screen and API values"),
          (33,"PRESENCE","Inspect the duplicate-join finding"),(41,"FRESHNESS","Inspect the stale telemetry finding"),
          (47,"RESTORE","Clear the injected defects")]
frames=sorted((tmp/"demo").glob("*.jpg"))
assert len(frames)==300, f"Expected 300 captured frames, got {len(frames)}"
for i,src in enumerate(frames):
    sec=i/5; _,tag,caption=next(x for x in reversed(captions) if sec>=x[0])
    frame=Image.new("RGB",(W,H),BG); d=ImageDraw.Draw(frame)
    shot=Image.open(src).convert("RGB").resize((1208,680),Image.Resampling.LANCZOS)
    frame.paste(shot,(36,8)); d.rectangle((35,7,1244,689),outline=LINE,width=1)
    d.text((36,695),tag,font=M(13),fill=GOLD)
    d.text((190,694),caption,font=F(15),fill=MUT)
    d.text((1178,695),"05 / 07",font=M(13),fill=MUT)
    frame.save(demo/f"{i:05}.jpg",quality=88)

durations=[18,30,27,30,60,29,26]
def run(args):
    subprocess.run([ff,"-hide_banner","-loglevel","error","-y",*args],check=True)
for i,duration in enumerate(durations):
    dest=parts/f"{i}.mp4"
    if i==4:
        run(["-framerate","5","-i",str(demo/"%05d.jpg"),"-vf","fps=24,format=yuv420p",
             "-t",str(duration),"-c:v","libx264","-preset","veryfast","-crf","22","-threads","4",str(dest)])
    else:
        scene=plates/f"scene-{i}.png"
        vf=(" [0:v]zoompan=z='min(pzoom+0.000035,1.025)':d=1:s=1280x720:fps=24,"
            f"fade=t=in:st=0:d=0.3,fade=t=out:st={duration-0.3}:d=0.3[base];"
            f"[base][1:v]overlay=x='-1280+1280*t/{duration}':y=717:shortest=1,format=yuv420p")
        run(["-loop","1","-framerate","24","-i",str(scene),"-f","lavfi","-i","color=c=0xd0b487:s=1280x4:r=24",
             "-filter_complex_threads","2","-filter_complex",vf.strip(),"-t",str(duration),
             "-c:v","libx264","-preset","veryfast","-crf","22","-threads","4",str(dest)])
    print("Encoded scene",i+1,flush=True)
listing=parts/"concat.txt"
listing.write_text("".join("file '"+(parts/f"{i}.mp4").as_posix()+"'\n" for i in range(7)),encoding="utf-8")
run(["-f","concat","-safe","0","-i",str(listing),"-c","copy","-movflags","+faststart",str(art/"FlytBase-Walkthrough-Draft.mp4")])
cues=json.loads((root/"public"/"narration.json").read_text(encoding="utf-8"))
def stamp(s): return f"{s//60:02}:{s%60:02}"
(art/"Walkthrough-Narration.txt").write_text("\n\n".join(
    f"{stamp(c['start'])}–{stamp(c['end'])}  {c['title']}\n{c['text']}" for c in cues),encoding="utf-8")
print("Walkthrough draft and narration script ready.",flush=True)
