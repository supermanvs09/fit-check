# The lock of the login page, in layers: the circuit board as wide as the whole card, unlit and lit, and the lock on it. Own work, no stock material. Needs Blender as a Python module:
#   pip install bpy pillow && python lock.py folder 840 44, then python layers.py folder from this directory.
import bpy, bmesh, json, math, random, sys
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
out, SIZE, SPP = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
random.seed(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
def lin(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)]
    return tuple(x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in c)+(1,)
def mat(name, col, metal=0, rough=.5, emit=None, power=0, coat=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=lin(col); b.inputs['Metallic'].default_value=metal; b.inputs['Roughness'].default_value=rough
    b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.12
    if emit: b.inputs['Emission Color'].default_value=lin(emit); b.inputs['Emission Strength'].default_value=power
    return m
BOARD=mat('board','#04243f',.0,.5); STEEL=mat('steel','#c3d3e0',1,.3); SHACKLE=mat('shackle','#e6eef5',1,.16)
CHIP=mat('chip','#06233b',.0,.4,coat=.25); PIN=mat('pin','#5fb4de',1,.32); TRACE=mat('trace','#3f8fc4',.85,.4); MID=mat('mid','#1d5f8e',.6,.5); DIM=mat('dim','#083457',.1,.6)
HOT=mat('hot','#001018',0,.5,'#00AEEF',1.05); RIM=mat('rim','#001018',0,.5,'#00B4F5',2.6); GLYPH=mat('glyph','#00283a',0,.4,'#00AEEF',.95); DEEP=mat('deep','#06121e',.1,.45)
BLUE=mat('blue','#0068AC',.2,.35,coat=.5); PALE=mat('pale','#a9c6da',.7,.35); LIT=mat('lit','#003a52',0,.35,'#00AEEF',.8)
def prism(name, pts, z0, z1, m, bevel=0, seg=4):
    me=bpy.data.meshes.new(name); bm=bmesh.new(); f=bm.faces.new([bm.verts.new((x,y,z0)) for x,y in pts])
    bm.normal_update()
    if f.normal.z<0: f.normal_flip()
    r=bmesh.ops.extrude_face_region(bm,geom=[f]); bmesh.ops.translate(bm,vec=(0,0,z1-z0),verts=[v for v in r['geom'] if isinstance(v,bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
    o=bpy.data.objects.new(name,me); sc.collection.objects.link(o)
    if m: me.materials.append(m)
    if bevel:
        b=o.modifiers.new('b','BEVEL'); b.width=bevel; b.segments=seg; b.limit_method='ANGLE'; b.angle_limit=math.radians(50)
    return o
def rrect(w,h,r,cx=0,cy=0,n=14):
    p=[]
    for sx,sy,a in ((1,1,0),(-1,1,90),(-1,-1,180),(1,-1,270)):
        for i in range(n+1):
            t=math.radians(a+90*i/n); p.append((cx+sx*(w/2-r)+r*math.cos(t), cy+sy*(h/2-r)+r*math.sin(t)))
    return p
def disc(r,cx,cy,n=72): return [(cx+r*math.cos(2*math.pi*i/n),cy+r*math.sin(2*math.pi*i/n)) for i in range(n)]
def tube(name, pts, rad, m, res=2, cyclic=False):
    c=bpy.data.curves.new(name,'CURVE'); c.dimensions='3D'; c.bevel_depth=rad; c.bevel_resolution=res; c.use_fill_caps=True
    for line in (pts if isinstance(pts[0],list) else [pts]):
        s=c.splines.new('POLY'); s.points.add(len(line)-1); s.use_cyclic_u=cyclic
        for q,p in zip(s.points,line): q.co=(*p,1)
    c.materials.append(m); o=bpy.data.objects.new(name,c); sc.collection.objects.link(o); return o
# the board
prism('board',[(-40,-40),(40,-40),(40,40),(-40,40)],-.3,0,BOARD)
# the chip under the lock, with its pins
C=2.05
prism('chip',rrect(2*C,2*C,.12),0,.2,CHIP,.03)
pins=[]; N=15
for side in range(4):
    for i in range(N):
        t=-C+.22+(2*C-.44)*i/(N-1); a=side*math.pi/2; ca,sa=round(math.cos(a)),round(math.sin(a))
        def R(x,y): return (x*ca-y*sa, x*sa+y*ca)
        prism('pin',[R(C-.02,t-.055),R(C+.34,t-.055),R(C+.34,t+.055),R(C-.02,t+.055)],.0,.09,PIN if (i+side)%4 else LIT,.015,2)
        pins.append((R(C+.3,t),(ca,sa)))
# circuit lines: walkers on a grid that never cross each other
G=.19; used=set(); lim=62
cell=lambda x,y:(round(x/G),round(y/G))
for i in range(-14,15):
    for j in range(-14,15):
        if max(abs(i),abs(j))*G<C+.28: used.add((i,j))
D=[(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)]
cold,hot,vias=[],[],[]
def walk(c,d,steps,home):
    path=[c]; used.add(c); run=0
    for _ in range(steps):
        opts=[d]
        if run>random.randint(3,9): 
            alt=[(home+k)%8 for k in (-1,0,1)]; random.shuffle(alt); opts=[k for k in alt if k!=d and (k-d)%8 in (1,7)]+[d]
        for k in opts+[(home+j)%8 for j in (0,1,-1)]:
            n=(c[0]+D[k][0],c[1]+D[k][1])
            if n in used or max(map(abs,n))>lim: continue
            if D[k][0] and D[k][1] and ((c[0]+D[k][0],c[1]) in used and (c[0],c[1]+D[k][1]) in used): continue
            run=0 if k!=d else run+1; d=k; c=n; used.add(c); path.append(c); break
        else: break
    return path
order=list(range(len(pins))); random.shuffle(order)
def keep(p):
    if len(p)<4: return
    pts=[(x*G,y*G,.018) for x,y in p]; lit=random.random()<.2
    (hot if lit else cold).append(pts); vias.append((pts[-1],lit))
for i in order:
    (x,y),(dx,dy)=pins[i]; h=D.index((dx,dy)); keep(walk(cell(x,y),h,random.randint(14,46),h))
for _ in range(620):
    c=(random.randint(-lim,lim),random.randint(-lim,lim))
    if c in used: continue
    h=random.choice((0,2,4,6)); keep(walk(c,h,random.randint(8,30),h))
    if random.random()<.5: vias.append(((c[0]*G,c[1]*G,.018),False))
side=lambda p:(p[0]+p[1])*.7071
bins=[[],[],[]]
for line in cold:
    run=[line[0]]; k=None
    for a,b in zip(line,line[1:]):
        q=side(a); j=0
        if k is not None and j!=k: bins[k].append(run); run=[a]
        k=j; run.append(b)
    bins[k].append(run)
tube('cold',bins[0],.02,TRACE)
tube('hot',hot,.024,HOT)
rings=[[],[],[]]
for (x,y,z),h in vias: rings[1 if h else 0].append([(x+.085*math.cos(a*math.pi/8),y+.085*math.sin(a*math.pi/8),.022) for a in range(16)])
for r,m in zip(rings,(TRACE,HOT,DIM)):
    if r: tube('via',r,.021,m,2,True)
# small parts on the board
placed=[]
for _ in range(900):
    a=random.random()*2*math.pi; r=abs(random.gauss(4.2,2.2)); x,y=r*math.cos(a),r*math.sin(a); w=random.choice((.17,.22,.3,.38)); h=w*random.choice((1,1,1.6,.6))
    if max(abs(x),abs(y))<C+.75 or any(abs(x-p)<(w+q)/2+.12 and abs(y-s)<(h+t)/2+.12 for p,s,q,t in placed): continue
    placed.append((x,y,w,h)); prism('part',rrect(w,h,.02,x,y,2),0,random.choice((.07,.1,.14)),random.choice((BLUE,BLUE,PALE,CHIP,DEEP,LIT)),.012,2)
    if len(placed)>95: break
# the lock, lying on the chip
BX,BY,Z0,Z1=2.35,2.75,.34,.98; ox=.42
prism('foot',rrect(BX-.3,BY-.3,.3,ox,0),.2,Z0+.02,DEEP)
prism('rim',rrect(BX+.03,BY+.03,.42,ox,0),Z0,Z0+.075,RIM,.03)
body=prism('body',rrect(BX,BY,.42,ox,0),Z0+.09,Z1,STEEL,.085,6)
def glyph(k):  # head and shoulders, k = how much wider all around
    hx,sx=ox-.36,ox+.1
    sh=[(sx-k*.9+.02,-.27-k*.7),(sx-k*.9+.02,.27+k*.7)]
    for i in range(1,13): t=i/12; sh.append((sx+.02+(.42)*t**1.6,(.27+k*.7)+(.36+k*.3)*math.sin(t*math.pi/2)))
    e=sx+.62+k; sh+=[(e-.06,.63+k),(e,.57+k),(e,-.57-k),(e-.06,-.63-k)]
    for i in range(12,0,-1): t=i/12; sh.append((sx+.02+(.42)*t**1.6,-(.27+k*.7)-(.36+k*.3)*math.sin(t*math.pi/2)))
    return disc(.36+k,hx,0), sh
for i,p in enumerate(glyph(.1)):
    cut=prism('cut',p,Z1-.13,Z1+.2,DEEP); cut.hide_render=True; cut.display_type='WIRE'
    b=body.modifiers.new('cut%d'%i,'BOOLEAN'); b.object=cut; b.solver='EXACT'; b.material_mode='TRANSFER'
body.data.materials.append(DEEP)
for p in glyph(0): prism('glyph',p,Z1-.14,Z1-.045,GLYPH,.02,3)
sr=.83; zz=(Z0+.09+Z1)/2; x0=ox-BX/2+.1; x1=x0-.72
arc=[(ox-.1,-sr,zz),(x1,-sr,zz)]+[(x1-sr*math.sin(math.pi*i/40),-sr*math.cos(math.pi*i/40),zz) for i in range(1,40)]+[(x1,sr,zz),(x0+.22,sr,zz)]
sk=tube('shackle',arc,.215,SHACKLE,10)
for y in (-sr,sr): tube('bodycollar',[(x0-.17,y,zz),(x0-.02,y,zz)],.262,STEEL,10)
for o in sc.objects:
    if o.name.startswith(('body','rim','glyph','cut')) and o.type=='MESH':
        for f in o.data.polygons: f.use_smooth=False
for s in sk.data.splines: s.use_smooth=True
# camera
cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co
az=math.radians(-45); el=math.radians(43); dist=30; view=6.7; cam.lens=100; cam.angle=2*math.atan(view/2/dist)
aim=Vector((-.12,.0,.45)); co.location=aim+Vector((math.cos(el)*math.cos(az),math.cos(el)*math.sin(az),math.sin(el)))*dist
co.rotation_euler=(aim-co.location).to_track_quat('-Z','Y').to_euler()
# columns of digits that rise from the board
def column(x,y,n,size,p0):
    for i in range(n):
        t=bpy.data.curves.new('d','FONT'); t.body=random.choice('01'); t.size=size; t.align_x='CENTER'; p=p0*(1-i/n)**1.1
        t.materials.append(DIG[min(7,int(8*(i/n)))]); o=bpy.data.objects.new('d',t); o.location=(x,y,.25+i*size*1.12); o.rotation_euler=co.rotation_euler; sc.collection.objects.link(o)
DIG=[]
for i in range(8):
    m=bpy.data.materials.new('dig'); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); o=nt.nodes.new('ShaderNodeOutputMaterial'); mix=nt.nodes.new('ShaderNodeMixShader'); e=nt.nodes.new('ShaderNodeEmission'); tr=nt.nodes.new('ShaderNodeBsdfTransparent')
    e.inputs[0].default_value=lin('#6fd0f7'); e.inputs[1].default_value=.95; mix.inputs[0].default_value=.85*(1-i/8)**1.2+.05
    nt.links.new(tr.outputs[0],mix.inputs[1]); nt.links.new(e.outputs[0],mix.inputs[2]); nt.links.new(mix.outputs[0],o.inputs[0]); DIG.append(m)
for x,y,n,s in ((-3.0,.2,7,.22),(-2.8,.75,5,.18),(-1.5,2.7,8,.22),(-.9,3.0,6,.18),(.3,3.05,5,.18)): column(x,y,n,s,1)
# light
def area(loc,size,power,col,target=(0,0,.4)):
    l=bpy.data.lights.new('l','AREA'); l.size=size; l.energy=power; l.color=lin(col)[:3]; o=bpy.data.objects.new('l',l); o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); sc.collection.objects.link(o)
area((-6,4,6),4,430,'#e4f3ff'); area((6,3,4),3,230,'#3dbcf5'); area((-1,-7,4),3,170,'#2f9be0'); area((2,1,9),2.2,90,'#ffffff')
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=lin('#0a5a94'); w.node_tree.nodes['Background'].inputs[1].default_value=.26
q=sc.render; q.engine='CYCLES'; q.resolution_x=q.resolution_y=SIZE; q.image_settings.file_format='PNG'; q.image_settings.color_mode='RGBA'; q.threads_mode='FIXED'; q.threads=4
sc.cycles.samples=SPP; sc.cycles.use_denoising=True; sc.cycles.max_bounces=6; sc.view_settings.view_transform='Khronos PBR Neutral'
BAR=[o for o in sc.objects if o.name.startswith('shackle')]; CASE=[o for o in sc.objects if o.name.startswith(('body','rim','glyph','foot'))]; DIGITS=[o for o in sc.objects if o.type=='FONT']
WIDE,TALL=2.4,1.5  # how much larger than the picture of the lock the board is
def shot(name,wide=False):
    q.resolution_x,q.resolution_y=(round(SIZE*WIDE),round(SIZE*TALL)) if wide else (SIZE,SIZE)
    cam.angle=2*math.atan(view*(WIDE if wide else 1)/2/dist); q.filepath=out+'/'+name+'.png'; bpy.ops.render.render(write_still=True)
def light(on):
    for m,p in ((HOT,1.05),(RIM,2.6),(GLYPH,.95),(LIT,.8)): m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=p if on else .04
for o in BAR+CASE: o.visible_camera=False
shot('glow',True)
light(False)
for o in DIGITS: o.hide_render=True
shot('board',True)
q.film_transparent=True
rest=[o for o in sc.objects if o.type in ('MESH','CURVE') and o not in BAR+CASE]
for o in rest: o.visible_camera=False
for o in CASE: o.visible_camera=not o.name.startswith('cut')
shot('case')
for o in BAR: o.visible_camera=True
light(True)
shot('lit')
light(False)
for o in CASE: o.hide_render=True
shot('bar')
cam.angle=2*math.atan(view/2/dist)
# where things stand in the picture, in parts of 100: the lit lines, the way of the bar, the sign on the case
bpy.context.view_layer.update()
def at(p): v=world_to_camera_view(sc,co,Vector(p)); return [round(v.x*100,2),round(100-v.y*100,2)]
a,b=at((0,0,zz)),at((-.62,0,zz))
json.dump({'lines':[[at(p) for p in l] for l in hot+cold],'open':[round(b[0]-a[0],2),round(b[1]-a[1],2)],'sign':at((ox+.12,0,Z1))},open(out+'/places.json','w'))
