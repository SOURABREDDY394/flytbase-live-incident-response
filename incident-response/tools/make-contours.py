"""Generate the workspace's decorative contour engraving."""
from math import sin, cos, pi
from pathlib import Path

root = Path(__file__).resolve().parents[1]
paths = []
for ring in range(1, 41):
    radius = 8 + ring * 12
    points = []
    for step in range(120):
        t = 2 * pi * step / 120
        ripple = 1 + .13*sin(3*t + radius*.006) + .07*cos(5*t-radius*.004)
        points.append((770 + radius*1.35*ripple*cos(t), 125 + radius*.65*ripple*sin(t)))
    def pair(p): return f'{p[0]:.1f},{p[1]:.1f}'
    d = 'M' + pair(points[0])
    for i in range(len(points)):
        a,b,c,e = (points[(i+j)%len(points)] for j in (-1,0,1,2))
        p = (b[0]+(c[0]-a[0])/6,b[1]+(c[1]-a[1])/6)
        q = (c[0]-(e[0]-b[0])/6,c[1]-(e[1]-b[1])/6)
        d += ' C'+pair(p)+' '+pair(q)+' '+pair(c)
    paths.append(f'<path d="{d} Z" stroke-width="{1.3 if ring%5==0 else .75}"/>')
svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 250" preserveAspectRatio="xMaxYMid slice"><g fill="none" stroke="#d7aa72" opacity=".48">'+''.join(paths)+'</g></svg>'
(root/'public'/'contours.svg').write_text(svg, encoding='utf-8')
