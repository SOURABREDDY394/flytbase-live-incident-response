"""Build the two-page design brief. Run from any directory."""
from pathlib import Path
import json
from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

root=Path(__file__).resolve().parents[1]
out=root/"artifacts"/"FlytBase-Design.pdf"
fonts=Path("C:/Windows/Fonts")
for name,file in [("UI","segoeui.ttf"),("UIBold","segoeuib.ttf"),("Serif","georgia.ttf"),("Mono","consola.ttf")]:
    pdfmetrics.registerFont(TTFont(name,str(fonts/file)))
pdfmetrics.registerFontFamily("UI",normal="UI",bold="UIBold",italic="UI",boldItalic="UIBold")
W,H=letter
bg="#F5F2E9"; ink="#1B2923"; muted="#536257"; line="#D3D7C9"; accent="#A77B46"; dark="#203129"
c=canvas.Canvas(str(out),pagesize=letter)
c.setTitle("Live Incident Response | Design brief")
c.setAuthor("FlytBase assignment candidate")
def col(v): return colors.HexColor(v)
def rect(x,top,w,h,fill,stroke=None,r=0):
    c.setFillColor(col(fill))
    if stroke: c.setStrokeColor(col(stroke))
    if r: c.roundRect(x,H-top-h,w,h,r,fill=1,stroke=bool(stroke))
    else: c.rect(x,H-top-h,w,h,fill=1,stroke=bool(stroke))
def txt(x,top,s,font="UI",size=11,color=ink):
    c.setFont(font,size); c.setFillColor(col(color)); c.drawString(x,H-top-size,s)
def rule(y): rect(46,y,520,1,line)
def para(top,text,size=11.2,leading=15.5,x=46,width=520,color=ink):
    st=ParagraphStyle("p",fontName="UI",fontSize=size,leading=leading,textColor=col(color),spaceAfter=0)
    p=Paragraph(text,st); _,h=p.wrap(width,720); p.drawOn(c,x,H-top-h); return top+h
def heading(top,label):
    txt(46,top,label,"UIBold",15,ink); return top+23
def base(num,tag):
    rect(0,0,W,H,bg); rect(0,0,W,7,dark); rect(46,34,20,2,accent)
    txt(73,28,"FLYTBASE  /  ENGINEERING ASSIGNMENT","Mono",9,muted)
    txt(487,28,tag,"Mono",9,muted); rule(48)
    rule(754); txt(46,763,"LIVE INCIDENT RESPONSE  /  DESIGN BRIEF","Mono",8,muted)
    txt(531,763,f"0{num} / 02","Mono",8,muted)
def box(x,y,w,title,sub):
    rect(x,y,w,67,"#E6E9DB",line,7)
    txt(x+10,y+10,title,"UIBold",11,ink)
    para(y+28,sub,9.2,12,x+10,w-20,muted)

base(1,"BUILD")
txt(46,68,"Live Incident Response","Serif",30,ink)
txt(47,111,"Design brief  /  Shared operations workspace","Mono",10,accent)
y=para(143,"A shared room gives responders one map, camera view and conversation for a changing incident. The design keeps the age and origin of information visible so a stopped feed cannot quietly look current.",12,17)
txt(46,205,"SYSTEM FLOW","Mono",9,accent)
box(46,224,155,"Cockpit simulator","Drone state, telemetry and WHEP video")
box(227,224,155,"Room bridge","Socket cache, room events and local record")
box(408,224,158,"Browser clients","Map, video, chat, presence and history")
txt(207,246,"→","UIBold",13,accent); txt(388,246,"→","UIBold",13,accent)
y=heading(314,"Build direction")
y=para(y,"One Codex session (GPT-6) worked in successive passes. I supplied the assignment and visual direction, then used the linked requirements to separate the work into the simulator bridge, the room experience and an independent browser checker. Each pass was checked against the running product before the next was treated as complete.")
y=heading(y+19,"Product decisions")
y=para(y,"<b>Shared picture.</b> The bridge consumes the starter kit’s Socket.IO topics and publishes a room view to browser clients. A georeferenced aerial mosaic places drones, people and point or area annotations. Selecting a drone changes its WHEP feed and telemetry together.")
y=para(y+9,"<b>Freshness.</b> Each field retains its source or arrival time. Live is up to 2.5 s, delayed up to 6 s, and stale after 6 s. Lost connections and absent data have separate states. Video freshness follows presented frames. The detail view expands arbitrary telemetry fields.")
y=para(y+9,"<b>Coordination and record.</b> Named participants join a room link, share a map position or photo, send room or direct messages, and see read receipts. The browser queues messages during an interruption. The server records ordered events and 30 s telemetry checkpoints. Closing freezes the room’s view and history.")
y=heading(y+18,"Scope and simplifications")
y=para(y,"The prototype runs locally with name-only joining, a JSON record and simulated participants. Room links and names are suitable for demonstration only. Locations are set on the map or shared on request. Drone control stays in the starter Cockpit. The record samples telemetry rather than retaining every frame.")
assert y<746, f"Page 1 overflow: {y}"
c.showPage()

base(2,"VERIFY")
txt(46,68,"Testing the shared picture","Serif",27,ink)
y=para(115,"The checker uses Playwright to operate two independent browser sessions. It inspects rendered values and positions, then compares them with the bridge’s socket-derived view, the room API and the starter’s simulator snapshot. It never reads the injected-bug switches.",11.2,15.5)
y=heading(y+17,"Evidence and coverage")
y=para(y,"<b>Level 1.</b> Desktop and phone layout, keyboard navigation, joining, chat, direct receipts and map annotation. <b>Level 2.</b> Independent map projection, simulator distance, altitude, camera selection, frame progression and stale labels. <b>Level 3.</b> Two-user updates, offline outbox, reconnect, ordered history, closure and a short animation stability sample.")
y=para(y+7,"Map positions use an independent Web Mercator calculation. A live socket position may be up to 35 m from the later simulator sample. Video checks the requested WHEP URL and advancing playback. Failures retain screenshots, observed values and browser traces.",10.5,14.5,color=muted)
y=heading(y+17,"Injected defects")
rows=[
 ("Double join","Two rapid Join clicks can duplicate the visible participant. Compare screen IDs with the room API."),
 ("Stale data marked live","Old telemetry receives a live label and an altered altitude. Drop updates and compare the screen with the last socket value."),
 ("Duplicate replay","A reconnect repeats a visible event. Compare rendered event IDs and order with the room record.")
]
for title,desc in rows:
    rect(46,y+2,3,34,accent)
    txt(57,y,title,"UIBold",10.5,ink)
    y=para(y+14,desc,10,13.5,57,509,muted)+8
y=para(y+2,"<b>Observed runs.</b> The healthy run passed 14 of 14 checks. Double join and stale telemetry produced 12 of 14. Replay alone produced 13 of 14. The reports retain the failing observations and browser evidence.",10.5,14.5,color=muted)
y=heading(y+6,"Cost, reliability and next steps")
y=para(y,"The repeatable checks use a fixed browser and observable invariants with no model calls. Timestamp tolerances and bounded waits avoid pixel comparisons and timing guesses. A screenshot and trace accompany each run. Tools included Codex GPT-6, Node.js, Socket.IO, Playwright with Chrome, WHEP and ReportLab.")
y=para(y+7,"With two more weeks I would validate real phone networks and long sessions, move the record to durable storage, add a production access model, expand device and assistive-technology coverage, and measure end-to-end latency under load. The local run does not establish production readiness.",10.8,15)
assert y<746, f"Page 2 overflow: {y}"
c.showPage(); c.save()
print(out)
