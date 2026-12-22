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
bg="#F8F0E1"; ink="#30231F"; muted="#665745"; line="#D3B993"; accent="#9C542D"; dark="#44262A"
website="https://flytbase-live-incident-response-two.vercel.app"
repository="https://github.com/SOURABREDDY394/flytbase-live-incident-response"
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
    rect(x,y,w,67,"#EAD5B7",line,7)
    txt(x+10,y+10,title,"UIBold",11,ink)
    para(y+28,sub,9.2,12,x+10,w-20,muted)

base(1,"BUILD")
txt(46,68,"Live Incident Response","Serif",30,ink)
txt(47,111,"Design brief  /  Shared operations workspace","Mono",10,accent)
y=para(130,"A shared room gives responders one map, camera view and conversation for a changing incident. Information age and origin remain visible.",11,15)
from reportlab.lib.utils import ImageReader
shot=root/"artifacts"/"FlytBase-Workspace.png"
c.drawImage(ImageReader(str(shot)),46,H-174-292.5,width=520,height=292.5,mask="auto")
c.setStrokeColor(col(line)); c.setLineWidth(.7)
c.rect(46,H-174-292.5,520,292.5,fill=0,stroke=1)
txt(46,472,"FIG. 1  /  Approved incident workspace, hosted simulation","Mono",8,muted)
txt(46,494,"SYSTEM FLOW","Mono",9,accent)
box(46,511,155,"Data source","Server simulation or compatible socket feed")
box(227,511,155,"Room service","WebSockets, Redis events and presence")
box(408,511,158,"Browser clients","Map, video, chat, presence and history")
txt(207,533,"→","UIBold",13,accent); txt(388,533,"→","UIBold",13,accent)
y=heading(591,"Build direction")
y=para(y,"I directed one Codex session (GPT-6) in successive passes across source integration, room experience and independent browser verification. Observable results guided each pass. Hosted shared service followed the local starter integration.",10.5,14)
y=heading(y+11,"Design and scope")
y=para(y,"The incident dossier sits beside the map and aircraft inspector. Instrument Serif, warm ink colors and an aircraft illustration give the room its visual identity. Hosted mode uses a server-timed simulator and bundled clips. The live adapter needs an approved FlytBase source and remains unverified with a real tenant.",10.5,14)
assert y<746, f"Page 1 overflow: {y}"
c.showPage()

base(2,"VERIFY")
txt(46,68,"Testing the shared picture","Serif",27,ink)
y=para(115,"The local Playwright checker operates two browser sessions. It compares rendered values and positions with the socket-derived view, room API and simulator snapshot. The hosted checker runs six browser checks against the shared service. Neither checker reads the injected-bug switches.",11.2,15.5)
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
y=para(y+2,"<b>Observed runs.</b> Local runs passed 14/14 healthy, 12/14 with double join and stale data, and 13/14 with replay alone. The shared-service browser run passed 6/6 healthy and 3/6 with all three defects. Two server instances also passed a join, chat, offline replay, reload and closure exercise.",10.5,14.5,color=muted)
y=heading(y+6,"Cost, reliability and next steps")
y=para(y,"Repeatable checks use observable invariants with no model calls. Timestamp tolerances and bounded waits reduce timing noise. Local runs retain screenshots and traces. The hosted runner returns observations in its report. Tools included Codex GPT-6, Node.js, Redis, Socket.IO, WebSockets, Playwright, Chrome, WHEP and ReportLab.")
y=para(y+7,"With two more weeks I would validate an approved live feed, measure latency under load, test long sessions and poor phone networks, expand assistive-technology coverage, and define production access and retention requirements. These prototype runs do not establish production readiness.",10.8,15)
assert y<676, f"Page 2 link panel overlap: {y}"
rect(46,680,520,65,"#EAD5B7",line,7)
txt(56,686,"Project links","UIBold",11,ink)
for top,label,url in [(704,"WEBSITE",website),(722,"GITHUB",repository)]:
    txt(56,top,label,"Mono",8,muted)
    txt(113,top,url,"Mono",8.5,"#804B2B")
    width=pdfmetrics.stringWidth(url,"Mono",8.5)
    c.setStrokeColor(col("#804B2B")); c.setLineWidth(.4)
    c.line(113,H-top-10,113+width,H-top-10)
    c.linkURL(url,(113,H-top-12,113+width,H-top+2),relative=0,thickness=0)
c.showPage(); c.save()
print(out)
