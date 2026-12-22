"""Build the two-page landscape design brief from the approved workspace capture."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader

root=Path(__file__).resolve().parents[1]
out=root/'artifacts'/'FlytBase-Design.pdf'
fonts=Path('C:/Windows/Fonts')
for name,file in [('UI','segoeui.ttf'),('Bold','segoeuib.ttf'),('Serif','georgia.ttf'),('Mono','consola.ttf')]:
    pdfmetrics.registerFont(TTFont(name,str(fonts/file)))
pdfmetrics.registerFontFamily('UI',normal='UI',bold='Bold',italic='UI',boldItalic='Bold')
W,H=landscape(letter)
bg='#F8F0E1'; ink='#30231F'; muted='#665745'; line='#D3B993'; accent='#9C542D'; dark='#44262A'; pale='#EAD5B7'
website='https://flytbase-live-incident-response-two.vercel.app'
repository='https://github.com/SOURABREDDY394/flytbase-live-incident-response'
c=canvas.Canvas(str(out),pagesize=(W,H))
c.setTitle('Live Incident Response | Design brief')
c.setAuthor('FlytBase assignment candidate')
def col(v): return colors.HexColor(v)
def rect(x,y,w,h,fill,stroke=None,r=0):
    c.setFillColor(col(fill))
    if stroke: c.setStrokeColor(col(stroke))
    if r: c.roundRect(x,H-y-h,w,h,r,fill=1,stroke=bool(stroke))
    else: c.rect(x,H-y-h,w,h,fill=1,stroke=bool(stroke))
def txt(x,y,s,font='UI',size=10,color=ink):
    c.setFont(font,size);c.setFillColor(col(color));c.drawString(x,H-y-size,s)
def para(x,y,w,s,size=10.5,leading=14,color=ink):
    p=Paragraph(s,ParagraphStyle('p',fontName='UI',fontSize=size,leading=leading,textColor=col(color)))
    _,h=p.wrap(w,700);p.drawOn(c,x,H-y-h);return y+h
def base(n,tag):
    rect(0,0,W,H,bg);rect(0,0,W,6,dark)
    txt(36,18,'FLYTBASE  /  ENGINEERING ASSIGNMENT','Mono',9,muted)
    txt(675,18,tag,'Mono',9,accent);rect(36,38,720,1,line)
    rect(36,582,720,1,line);txt(36,589,'LIVE INCIDENT RESPONSE  /  DESIGN BRIEF','Mono',8,muted)
    txt(711,589,f'0{n} / 02','Mono',8,muted)
def heading(x,y,s): txt(x,y,s,'Bold',14,ink);return y+21
def box(x,y,w,title,body):
    rect(x,y,w,48,pale,line,5);txt(x+9,y+5,title,'Bold',11)
    para(x+9,y+20,w-18,body,9,11,muted)
def link(x,y,label,url):
    txt(x,y,label,'Mono',8,accent)
    width=pdfmetrics.stringWidth(url,'Mono',8)
    txt(x,y+12,url,'Mono',8,accent)
    c.linkURL(url,(x,H-y-22,x+width,H-y-11),relative=0,thickness=0)

base(1,'BUILD')
txt(36,49,'Live Incident Response','Serif',27)
para(36,87,450,'A shared room gives responders one map, camera view and conversation for a changing incident. Information age and origin remain visible.',10.5,14)
shot=root/'artifacts'/'FlytBase-Workspace.png'
c.drawImage(ImageReader(str(shot)),36,H-125-247.5,width=440,height=247.5,mask='auto')
txt(36,378,'FIG. 1  /  Approved workspace, hosted simulation','Mono',8,muted)
y=heading(36,403,'Design and scope')
y=para(36,y,440,'The incident dossier sits beside the map and aircraft inspector. Instrument Serif, warm ink colors and an aircraft illustration give the room its visual identity. Map layers, expansion and aircraft following support inspection. Selecting an aircraft changes its camera and telemetry together.',10.5,14)
y=para(36,y+7,440,'Hosted mode uses a server-timed simulator and bundled clips. The local bridge consumes starter Socket.IO topics and WHEP video. The live adapter needs an approved FlytBase source and remains unverified with a real tenant.',10,13)
assert y<575,y
txt(500,87,'SYSTEM FLOW','Mono',9,accent)
box(500,106,256,'Data source','Server simulation or compatible socket feed')
box(500,165,256,'Room service','WebSockets, Redis events and presence')
box(500,224,256,'Browser clients','Map, video, chat, presence and history')
y=heading(500,289,'Build direction')
y=para(500,y,256,'I directed one Codex session (GPT-6) in successive passes across source integration, room experience and independent browser verification. Observable results guided each pass. Hosted shared service followed local starter integration.',10.5,14)
y=heading(500,y+13,'Freshness and records')
y=para(500,y,256,'Each field retains its source or arrival time. Live is up to 2.5 s, delayed up to 6 s, then stale. Lost connections and absent data have separate states. Hosted rooms retain ordered events and sample telemetry every 30 s. Closing freezes the room.',10,13)
assert y<575,y
c.showPage()

base(2,'VERIFY')
txt(36,49,'Testing the shared picture','Serif',27)
para(36,87,720,'The local Playwright checker operates two browser sessions. It compares rendered values and positions with the socket-derived view, room API and simulator snapshot. The hosted checker runs six browser checks against the shared service.',10.5,14)
y=heading(36,124,'Evidence and coverage')
y=para(36,y,345,'<b>Level 1.</b> Desktop and phone layout, keyboard navigation, joining, chat, direct receipts and map annotation.',10.5,14)
y=para(36,y+6,345,'<b>Level 2.</b> Independent map projection, simulator distance, altitude, camera selection, frame progression and stale labels.',10.5,14)
y=para(36,y+6,345,'<b>Level 3.</b> Two-user updates, offline outbox, reconnect, ordered history, closure and animation stability.',10.5,14)
y=heading(36,y+13,'Injected defects')
for title,body in [
 ('Double join','Rapid Join clicks can duplicate a participant. Compare screen IDs with the room API.'),
 ('Stale data marked live','Old telemetry receives a live label and an altered altitude. Compare the screen with the last socket value.'),
 ('Duplicate replay','A reconnect repeats a visible event. Compare rendered event IDs and order with the room record.')]:
    rect(36,y+2,3,31,accent);txt(46,y,title,'Bold',10.5)
    y=para(46,y+14,335,body,10,13,muted)+8
assert y<575,y
y=heading(410,124,'Observed runs')
y=para(410,y,346,'Local runs passed 14/14 healthy, 12/14 with double join and stale data, and 13/14 with replay alone. The shared-service browser run passed 6/6 healthy and 3/6 with all three defects. Two server instances also passed a join, chat, offline replay, reload and closure exercise.',10.5,14)
y=heading(410,y+13,'Cost, reliability and next steps')
y=para(410,y,346,'Checks use observable invariants with no model calls. Timestamp tolerances and bounded waits reduce timing noise. Local runs retain screenshots and traces. The hosted runner returns observations in its report.',10.5,14)
y=para(410,y+7,346,'With two more weeks I would validate an approved live feed, measure latency under load, test long sessions and poor phone networks, expand accessibility coverage, and define production access and retention requirements.',10.5,14)
y=para(410,y+7,346,'Tools included Codex GPT-6, Node.js, Redis, Socket.IO, WebSockets, Playwright, Chrome, WHEP and ReportLab. These prototype runs do not establish production readiness.',10,13,muted)
assert y<507,y
rect(410,511,346,62,pale,line,5)
link(419,516,'WEBSITE',website)
link(419,542,'GITHUB',repository)
c.showPage();c.save()
print(out)
