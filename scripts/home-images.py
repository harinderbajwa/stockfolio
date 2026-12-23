"""Makes the pictures on the home page, and the ones behind the color themes. Not part of the site: run it by hand after changing a scene.

    python3 -m venv /tmp/v && /tmp/v/bin/pip install bpy numpy pillow      (bpy is Blender as a Python package)
    /tmp/v/bin/python scripts/home-images.py landscape                     (a name from SHOTS, or nothing for all)

The hills are the closing prices of ten stocks in data/prices, side by side. The fog and the page
background are one color, so the pictures melt into the page: change BG here and --bg in
src/app/home.module.css together.

The pictures in THEMED are for the pages inside. They hold no color, only how strong the picture is
at each point, and the page fills them with a color from the theme (.art in src/app/globals.css).
Each has two versions: "light" draws the shade, for light themes, and "dark" draws the light.
"""
import sys,math,json,subprocess
from pathlib import Path
import bpy,bmesh
import numpy as np
from mathutils import noise,Vector
from PIL import Image

ROOT=Path(__file__).resolve().parent.parent
BG='#dcefe7'
# name -> width, height, samples
SHOTS={'landscape':(2400,1250,32),'landscape-tall':(1080,1640,28),'ending':(2200,1000,28),'calm-or-bumpy':(1200,840,32),'range':(1200,840,32),'jump':(1200,840,32)}
THEMED={'hills':(1920,528,24)}|{f'ride-{i}':(880,640,32) for i in(1,2,3,4)}
SHOTS|={f'{k}-{v}':s for k,s in THEMED.items() for v in('light','dark')}
if len(sys.argv)<2:   # each picture gets a fresh Blender
    for k in SHOTS:subprocess.run([sys.executable,__file__,k],check=True)
    sys.exit()
which=sys.argv[1];w,h,samples=SHOTS[which]
name,_,mode=which.rpartition('-')
if name not in THEMED:name,mode=which,''
night=mode=='dark'
BALL='#0c1512';HILL='#9fd0bd'
if mode:BG,HILL=('#000000','#c8c8c8') if night else ('#ffffff','#bdbdbd')
if night:BALL='#ffffff'
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
S.render.engine='CYCLES';S.cycles.samples=samples;S.cycles.use_denoising=True;S.cycles.max_bounces=6
S.render.resolution_x=w;S.render.resolution_y=h
S.view_settings.view_transform='Standard'
S.render.image_settings.file_format='PNG'
W=bpy.data.worlds.new('w');S.world=W;W.use_nodes=True

def lin(hx):
    v=[int(hx[i:i+2],16)/255 for i in(1,3,5)]
    return tuple(c/12.92 if c<=.04045 else((c+.055)/1.055)**2.4 for c in v)+(1,)
def world(c,k):
    n=W.node_tree.nodes.get('Background') or W.node_tree.nodes.new('ShaderNodeBackground')
    n.inputs[0].default_value=lin(c);n.inputs[1].default_value=k
    o=next((x for x in W.node_tree.nodes if x.type=='OUTPUT_WORLD'),None) or W.node_tree.nodes.new('ShaderNodeOutputWorld')
    W.node_tree.links.new(n.outputs[0],o.inputs[0])
def mat(c,rough=.4,metal=0,coat=0,trans=0,sheen=0):
    m=bpy.data.materials.new('m');m.use_nodes=True
    b=next(x for x in m.node_tree.nodes if x.type=='BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value=lin(c);b.inputs['Roughness'].default_value=rough;b.inputs['Metallic'].default_value=metal
    b.inputs['Coat Weight'].default_value=coat;b.inputs['Transmission Weight'].default_value=trans;b.inputs['Sheen Weight'].default_value=sheen
    return m,b
def mesh(v,f,m,smooth=True):
    me=bpy.data.meshes.new('x');me.from_pydata(v,[],f);me.materials.append(m)
    if smooth:me.polygons.foreach_set('use_smooth',[True]*len(me.polygons))
    o=bpy.data.objects.new('x',me);S.collection.objects.link(o);return o
def area(loc,target,size,power,c='#ffffff'):
    l=bpy.data.lights.new('a','AREA');l.size=size;l.energy=power;l.color=lin(c)[:3]
    o=bpy.data.objects.new('a',l);o.location=loc;o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler();S.collection.objects.link(o)
def cam(loc,target,lens,dof=None,sx=0,sy=0):
    c=bpy.data.cameras.new('c');c.lens=lens;c.shift_x=sx;c.shift_y=sy;c.clip_end=500
    o=bpy.data.objects.new('c',c);o.location=loc;o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler();S.collection.objects.link(o);S.camera=o
    if dof:c.dof.use_dof=True;c.dof.focus_distance=dof[0];c.dof.aperture_fstop=dof[1]
def sky(c):
    nt=W.node_tree;o=next(x for x in nt.nodes if x.type=='OUTPUT_WORLD');b=next(x for x in nt.nodes if x.type=='BACKGROUND')
    b2=nt.nodes.new('ShaderNodeBackground');b2.inputs[0].default_value=lin(c);b2.inputs[1].default_value=1
    lp=nt.nodes.new('ShaderNodeLightPath');mx=nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(lp.outputs['Is Camera Ray'],mx.inputs[0]);nt.links.new(b.outputs[0],mx.inputs[1]);nt.links.new(b2.outputs[0],mx.inputs[2]);nt.links.new(mx.outputs[0],o.inputs[0])
def ball(loc,rad,m):
    bm=bmesh.new();bmesh.ops.create_icosphere(bm,subdivisions=6,radius=1)
    for v in bm.verts:v.co=v.co.normalized()*rad
    me=bpy.data.meshes.new('s');bm.to_mesh(me);me.polygons.foreach_set('use_smooth',[True]*len(me.polygons))
    zm=min(v.co.z for v in me.vertices);o=bpy.data.objects.new('s',me);o.location=(loc[0],loc[1],loc[2]-zm);me.materials.append(m);S.collection.objects.link(o)

if name in('landscape','landscape-tall','ending','hills'):
    world('#cfe6dc',.12 if night else .6);sky(BG)
    syms=['AAPL','MSFT','GOOGL','AMZN','JPM','META','NVDA','QQQ','SPY','TSLA']
    n=900;R=[]
    for q in syms:
        d=json.load(open(ROOT/f'data/prices/{q}.json'));p=np.log(np.array([r[4] for r in d],float));p=np.convolve(np.pad(p,6,'edge'),np.ones(13)/13,'valid')
        p=p-np.linspace(p[0],p[-1],len(p));p=np.interp(np.linspace(0,len(p)-1,n),np.arange(len(p)),p);R.append((p-p.min())/(p.max()-p.min()))
    R=np.array(R)
    m,b=mat(HILL,.5,0,0)
    nt=m.node_tree;cd=nt.nodes.new('ShaderNodeCameraData');mr=nt.nodes.new('ShaderNodeMapRange');mr.inputs[1].default_value=13;mr.inputs[2].default_value=46
    em=nt.nodes.new('ShaderNodeEmission');em.inputs[0].default_value=lin(BG);mx=nt.nodes.new('ShaderNodeMixShader');out=next(q for q in nt.nodes if q.type=='OUTPUT_MATERIAL')
    nt.links.new(cd.outputs['View Distance'],mr.inputs[0]);nt.links.new(mr.outputs[0],mx.inputs[0]);nt.links.new(b.outputs[0],mx.inputs[1]);nt.links.new(em.outputs[0],mx.inputs[2]);nt.links.new(mx.outputs[0],out.inputs[0])
    rows=80;H=[]
    for i in range(rows):
        t=i/(rows-1)*(len(R)-1);a=int(min(t,len(R)-2));u=t-a;u=u*u*(3-2*u)
        prof=(R[a]*(1-u)+R[a+1]*u)
        H.append(prof*(2.6+4.6*(i/rows)))
    H=np.array(H);X=np.linspace(-20,20,n);Y=np.linspace(-6,34,rows)
    th=(Y[1]-Y[0])*.55
    for i in range(rows):   # thin standing slats, one per row
        v=[];f=[]
        for c in range(n):
            v+=[(X[c],Y[i]-th/2,-3),(X[c],Y[i]-th/2,H[i,c]),(X[c],Y[i]+th/2,H[i,c]),(X[c],Y[i]+th/2,-3)]
            if c:
                b0=4*(c-1);f+=[(b0,b0+4,b0+5,b0+1),(b0+1,b0+5,b0+6,b0+2),(b0+2,b0+6,b0+7,b0+3)]
        mesh(v,f,m,False)
    ri=26;ci=int(n*.60);hx,hy,hz=X[ci],Y[ri],H[ri,ci]
    mk,bb=mat(BALL,.12,0,1)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.62,location=(hx,hy,hz+.62),segments=64,ring_count=32);o=bpy.context.object;o.data.materials.append(mk);bpy.ops.object.shade_smooth()
    area((-30,14,12),(0,8,0),5,15000,'#fff4dc')
    if which=='landscape':cam((0,-13,7.2),(0,8,2.8),30,None,0,.10)
    if name=='hills':cam((0,-13,7.2),(0,8,2.8),30,None,0,.064)
    if which=='landscape-tall':cam((1.2,-15,8.0),(2.6,8,2.8),44,None,0,.17)
    if which=='ending':cam((-7,-3.5,8.6),(hx+3.5,hy+1,hz-1.0),34,None,0,.02)

if name in('calm-or-bumpy','range','jump') or name.startswith('ride'):
    S.render.film_transparent=True;S.render.image_settings.color_mode='RGBA'
    world('#e6f3ed',.12 if night else .75)
    fl=mesh([(-60,-60,0),(60,-60,0),(60,60,0),(-60,60,0)],[(0,1,2,3)],mat(BG,.8)[0]);fl.is_shadow_catcher=True
    g=mat(HILL,.5)[0];bk=mat(BALL,.12,0,1)[0]
    def slat(X,y,H,t,m=g):
        v=[];f=[]
        for c in range(len(X)):
            v+=[(X[c],y-t,0),(X[c],y-t,H[c]),(X[c],y+t,H[c]),(X[c],y+t,0)]
            if c:
                b=4*(c-1);f+=[(b,b+4,b+5,b+1),(b+1,b+5,b+6,b+2),(b+2,b+6,b+7,b+3)]
        e=4*(len(X)-1);f+=[(0,1,2,3),(e,e+3,e+2,e+1)];mesh(v,f,m,False)
    def ball2(x,y,z,R):ball((x,y,z),R,bk)
    if which=='calm-or-bumpy':
        for side,(x0,am,fq,off) in enumerate([(-4.3,.35,.55,1.0),(.5,2.6,1.15,.25)]):
            X=np.linspace(x0,x0+3.9,260);Y=np.linspace(-2,2,17)
            for y in Y:
                def ht(x):
                    e=.5+.5*noise.noise(Vector((x*fq+5,y*fq*.55,3+side*4)))
                    if side:e=e**1.5+.28*abs(noise.noise(Vector((x*3.1,y*1.2,8))))
                    return off+am*e
                slat(X,y,[ht(x) for x in X],.07)
            bx=x0+(1.9 if not side else 1.35);y=Y[7];ball2(bx,y,max(ht(bx+d) for d in(-.12,0,.12)),.34)
        cam((0,-15,8.0),(.2,0,1.0),45)
    if name.startswith('ride'):   # one block, from calm (1) to very bumpy (4)
        k=int(name[-1])-1;am,fq,off,jag=[(.35,.55,1.0,0),(1.0,.75,.75,.04),(1.8,.95,.45,.14),(2.6,1.15,.25,.28)][k]
        X=np.linspace(-1.95,1.95,260);Y=np.linspace(-2,2,17)
        for y in Y:
            def ht(x):
                e=.5+.5*noise.noise(Vector(((x+2.45)*fq+5,y*fq*.55,7)))
                return off+am*(e**(1+k/6)+jag*abs(noise.noise(Vector(((x+2.45)*3.1,y*1.2,8)))))
            slat(X,y,[ht(x) for x in X],.07)
        y=Y[7];ball2(-.6,y,max(ht(-.6+d) for d in(-.12,0,.12)),.34)
        cam((0,-15,8.0),(0,0,1.15),78)
    if which=='range':
        n=24
        for i in range(n):
            t=i/(n-1);x=-2.9+t*6.4;h=.22+1.75*t**.55;K=64;v=[];w2=.075
            for sx in(-w2,w2):
                for k in range(K):
                    q=2*math.pi*k/K;v.append((x+sx,h*math.cos(q),2.25+h*math.sin(q)))
            f=[tuple(range(K))[::-1],tuple(range(K,2*K))]+[(k,(k+1)%K,K+(k+1)%K,K+k) for k in range(K)]
            mesh(v,f,g,False)
        ball((-3.75,0,2.25-.36),.36,bk)
        cam((-8.5,-13,5.2),(.2,0,1.75),46)
    if which=='jump':
        n=19;kx=13
        for i in range(n):
            x=-4+i*8/(n-1);h=1.0+.12*noise.noise(Vector((i*.7,2,2)))
            if i>=kx:h=3.3+.12*noise.noise(Vector((i*.7,2,2)))
            slat([x-.12,x+.12],0,[h,h],1.5)
            if i==kx:ball2(x+.4,-.2,h+.02,.42)
        cam((-7,-13.5,7.0),(.3,0,1.45),46)
    area((-6,-5,13),(0,0,1),4,2100,'#fff4dc')

png=f'/tmp/{which}.png'
S.render.filepath=png
bpy.ops.render.render(write_still=True)
im=Image.open(png)
if im.mode=='RGBA':   # tint the shadows green instead of grey, and fade them out
    a=np.asarray(im).astype(float);al=a[...,3:]/255
    sh=np.clip((1-al)*4,0,1)*(a[...,:3].max(2,keepdims=True)<60)
    a[...,:3]=a[...,:3]*(1-sh)+np.array([90,90,90] if mode else [28,92,72])*sh
    yy,xx=np.mgrid[0:im.height,0:im.width];edge=np.minimum(np.minimum(xx,im.width-1-xx)/im.width,np.minimum(yy,im.height-1-yy)/im.height)
    soft=np.clip((al-.07)/.93,0,1)*np.clip(edge/.1,0,1)[...,None]   # no flat haze, and nothing left at the edges
    a[...,3:]=255*(al*(1-sh)+(0 if night else soft*sh))   # there is no shadow on black
    im=Image.fromarray(a.astype('uint8'),'RGBA')
if mode:   # keep only the strength: the shade on white, or the light on black
    page=Image.new('RGBA',im.size,BG);page.alpha_composite(im.convert('RGBA'))
    v=np.asarray(page.convert('L')).astype(float)/255;v=v if night else 1-v
    a=np.zeros((im.height,im.width,4),'uint8');a[...,3]=255*np.clip((v-.015)/.985,0,1)
    Image.fromarray(a,'RGBA').save(ROOT/f'public/art/{which}.webp',quality=70,alpha_quality=80,method=6)
else:im.save(ROOT/f'src/app/home/{which}.webp',quality=82,method=6)
