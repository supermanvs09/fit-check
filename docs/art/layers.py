# Saves the layers as WebP and writes the circuit lines the signals follow into film.tsx.
import json,math,re,sys
from PIL import Image
d=sys.argv[1]; pub='../../frontend/public/brand/lock/'
for k in ('board','glow','case','bar','lit'):
    i=Image.open(f'{d}/{k}.png'); i=i.convert('RGBA' if k in('case','bar','lit') else 'RGB'); i.save(pub+k+'.webp',quality=82,alpha_quality=92,method=6)
p=json.load(open(d+'/places.json')); out=[]
for l in p['lines']:
    n=sum(math.dist(a,b) for a,b in zip(l,l[1:])); inside=sum(-2<x<102 and -2<y<102 for x,y in l)/len(l)
    if n>6 and inside>.5: out.append((n,l))
out=[t for t in out if t[0]>16 and min(math.dist(q,(50,53)) for q in t[1])<50]; out.sort(key=lambda t:-t[0]); out=out[:14]
def simple(l):
    r=[l[0]]
    for a,b,c in zip(l,l[1:],l[2:]):
        if abs((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]))>.05: r.append(b)
    return r+[l[-1]]
s='const LINES = ['+', '.join('"M'+'L'.join('%g %g'%(round(x,1),round(y,1)) for x,y in simple(l))+'"' for _,l in out)+'];'
f='../../frontend/src/components/film.tsx'; t=open(f).read(); t=re.sub(r'const LINES = \[.*\];',lambda m:s,t); open(f,'w').write(t); print(len(out),p['open'])
