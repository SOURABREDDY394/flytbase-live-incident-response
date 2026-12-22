"""Package the starter and room, omitting installed packages and local session data."""
from pathlib import Path
import json, zipfile, sys
app=Path(__file__).resolve().parents[1]; kit=app.parent
art=app/"artifacts"; full="--with-traces" in sys.argv
out=kit.parent/("FlytBase-Project-With-Traces.zip" if full else "FlytBase-Project.zip")
evidence=set()
for name in ("baseline-report.json","demo-injected-report.json","duplicate-replay-report.json","report.json"):
    f=art/name
    if f.exists():
        r=json.loads(f.read_text(encoding="utf-8"))
        evidence.update(c["evidence"] for c in r.get("checks",[]) if c.get("evidence"))
        evidence.update(r.get("traces",[]))
skip={".git","node_modules","tmp","data","__pycache__"}
with zipfile.ZipFile(out,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
    for f in kit.rglob("*"):
        if not f.is_file(): continue
        rel=f.relative_to(kit)
        if any(part in skip for part in rel.parts) or f.suffix in (".log",".tmp"): continue
        if f.name==".env" or (f.name.startswith(".env.") and not f.name.endswith(".example")): continue
        if f.name.endswith("-trace.zip") and not full: continue
        if "evidence" in rel.parts and f.name not in evidence: continue
        mode=zipfile.ZIP_STORED if f.suffix in (".mp4",".jpg",".png",".zip",".pdf") else zipfile.ZIP_DEFLATED
        z.write(f,str(Path(kit.name)/rel).replace("\\","/"),compress_type=mode)
print(out,round(out.stat().st_size/1024/1024,1),"MB")
