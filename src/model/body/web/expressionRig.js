// Brow strips are three-dimensional. Wrap each sample against the actual
// forehead as it moves, including the seam between the face and scalp.
// A small x/y triangle bin avoids tracing through every triangle at runtime.
import {cap,resolveFace,phonemes} from './faceShapes.js'
function smooth(a,b,x){
  const v=cap((x-a)/(b-a))
  return v*v*(3-2*v)
}
const mm=i=>i*1000
const cell=(x,y)=>Math.floor(x/4)+Math.floor(y/4)*256
function forehead(face,skin) {
  const cells=new Map()
  for(const {geometry:{attributes:{position:p},index}} of [face,skin]){
    for(let i=0;i<index.count;i+=3){
      const a=index.getX(i)
      if(p.getY(a)<1.47||p.getY(a)>1.56||p.getZ(a)<.032||p.getX(a)<.002)continue
      const b=index.getX(i+1),c=index.getX(i+2)
      const [x,y,z]=[mm(p.getX(a)),mm(p.getY(a)),mm(p.getZ(a))]
      const [u,v,w]=[mm(p.getX(b))-x,mm(p.getY(b))-y,mm(p.getZ(b))-z]
      const [q,r,s]=[mm(p.getX(c))-x,mm(p.getY(c))-y,mm(p.getZ(c))-z]
      const inv=1/(u*r-q*v)
      if(!Number.isFinite(inv))continue
      const poly={x,y,z,ax:r*inv,ay:-q*inv,az:w,bx:-v*inv,by:u*inv,bz:s}
      const x0=Math.floor((x+Math.min(0,u,q))/4),x1=Math.floor((x+Math.max(0,u,q))/4)
      const y0=Math.floor((y+Math.min(0,v,r))/4),y1=Math.floor((y+Math.max(0,v,r))/4)
      for(let row=y0;row<=y1;row++)for(let col=x0;col<=x1;col++) {
        const k=col+256*row
        if(!cells.has(k))cells.set(k,[])
        cells.get(k).push(poly)
      }
    }
  }
  return (x,y)=>{
    let depth=-Infinity
    const polys=cells.get(cell(x,y))
    if(polys)for(const p of polys){
      const dx=x-p.x,dy=y-p.y,a=p.ax*dx+p.ay*dy,b=p.bx*dx+p.by*dy
      if(a<-.0002||b<-.0002||a+b>1.0002)continue
      depth=Math.max(depth,p.z+p.az*a+p.bz*b)
    }
    return depth
  }
}
function brow(mesh,surface){
  const p=mesh.geometry.attributes.position,sign=Math.sign(p.getX(0))
  const samples=[]
  for(let i=0;i<p.count;i++){
    const x=mm(p.getX(i))*sign,y=mm(p.getY(i)),z=mm(p.getZ(i)),t=cap((x-26.1)/56.54)
    // Last outer rings are only 0.23 mm high. A smooth taper to the
    // cap prevents the swept brow tip from disappearing in a grazing view.
    const stop=p.count===242?i===240?0:i===241?232:i-i%8:i
    let center=0
    for(let j=0;j<(p.count===242?8:1);j++)center+=mm(p.getY(stop+j))
    if(p.count===242)center*=.125
    const edge=(y-center)*smooth(.67,.995,t)*(.28+.82*smooth(.866,1,t))
    samples.push({x,y,z,t,edge,origin:surface(x,y)})
  }
  let last=''
  return ({lift,tilt,arch,inset})=>{
    const key=[lift,tilt,arch,inset].join('|')
    if(last===key)return
    last=key
    for(let i=0;i<p.count;i++) {
      const {x,y,z,t,origin,edge}=samples[i]
      const u=x-inset*(1-t)**2
      const offset=lift+tilt*(1-1.63*t)+arch*4*t*(1-t)
      const v=y+Math.max(-23.85+10*t,offset)+edge
      const h=surface(u,v)
      const delta=Number.isFinite(h-origin)?h-origin+.245*smooth(1,4,Math.abs(offset))+.387*smooth(.69,.974,t):0
      p.setXYZ(i,.001*u*sign,.001*v,.001*(z+delta))
    }
    p.needsUpdate=true
  }
}

// Deltas are evaluated on the posed lip and eyelid vertices. Subtracting
// that point again leaves the authored glTF blink and speech targets intact.
// Lash and lid share one continuous warp even on intermediate frames.
function surfaceMotion(mesh) {
  const g=mesh.geometry,p=g.attributes.position,dict=mesh.morphTargetDictionary||{}
  const delta=k=>g.morphAttributes.position?.[dict[k]]?.array
  const lids=[],lips=[],isFace=/^(skin|face)/.test(mesh.name)
  const isMouth=/^(mouth|teeth|tongue)/.test(mesh.name)
  const sounds=phonemes.map(delta)
  for(let i=0;i<p.count;i++){
    const a=mm(p.getX(i)),x=Math.abs(a),y=mm(p.getY(i)),z=mm(p.getZ(i))
    if((isFace||!isMouth)&&x>9&&x<88&&y>1432&&y<1508&&z>40){
      const side=a>0?0:1
      const b=delta(side?'blinkRight':'blinkLeft')
      if(b||isFace){
        const vert=smooth(1432,1448,y)*(1-smooth(1485,1504,y))
        const hor=smooth(12,30,x)*(1-smooth(65,86,x))*smooth(42,69,z)
        lids.push({i,side,a,x,y,z,w:vert*hor,b:(b?.[3*i+1]||0)*1e3})
      }
    }else if((isFace||isMouth)&&x<40&&y>1384&&y<1435&&z>65){
      const w=(1-smooth(18,39,x))*smooth(1390,1408,y)*(1-smooth(1414,1434,y))*smooth(81,109,z)
      if(w>0)lips.push({i,a,x,y,z,w})
    }
  }
  let lastL='',lastM=''
  return ({sides,vowels,curve,pinch,look,flush,tear})=>{
    const keyL=sides.map(({blink,top,bottom,slant,smiling},i)=>[blink,top,bottom,slant,smiling,look[i]].join('/')).join(' ')
    if(lids.length&&keyL!==lastL) {
      lastL=keyL
      for(const {i,side,x,y,z,w,b} of lids){
        const {blink,top,bottom,slant,smiling}=sides[side]
        const t=(x-46)/24,up=smooth(1456,1469,y)
        const follow=look[side]*(.133+.277*up)
        const mix=up*top+(1-up)*bottom+(.23+.77*up)*slant*t+follow
        const py=y+b*blink,expr=mix*(1-blink)+blink*(2.65*smiling*(1-1.8*t*t)+.52*slant*t)
        const dy=expr*w
        const dz=-.006*dy*(2*(py-1464.3)+dy)
        p.setY(i,(y+dy)*.001)
        p.setZ(i,(z+dz)*.001)
      }
      p.needsUpdate=true
    }
    const keyM=[curve,pinch,...Object.values(vowels)].join('/')
    if(lips.length&&keyM!==lastM){
      lastM=keyM
      for(const {i,a,x,y,z,w} of lips){
        let u=a,v=y
        for(let j=0;j<phonemes.length;j++){
          const amp=vowels[phonemes[j]]
          if(!amp||!sounds[j])continue
          u+=1e3*sounds[j][i*3]*amp
          v+=1e3*sounds[j][i*3+1]*amp
        }
        const k=Math.min(1,Math.abs(u/15.7)**1.68)
        const dx=-.216*pinch*w*u
        const spread=Math.min(1,(vowels.aa+vowels.oh)*1.1+.43*vowels.ee+.26*vowels.ou)
        const lift=w*curve*k*(1-.51*spread)
        const puff=pinch*(.86+.42*smooth(3,15,Math.abs(u)))
        const dy=lift+pinch*w*(1.41*smooth(10,13,Math.abs(u))-1.1)
        p.setXYZ(i,.001*(a+dx),.001*(y+dy),.001*(z+w*puff+.064*dy))
      }
      p.needsUpdate=true
    }
    if(isFace)mesh.userData.mood={flush,pinch,tear}
  }
}

import {mul,around,turned} from './rules.js'
const eyes=['leftEye','rightEye'],forward=[0,0,0,1],yaw=[0,1,0],pitch=[1,0,0]
// Local eye rotations are a separate layer. Gaze in a timeline key can
// cross-fade with a recorded eye rotation without resetting cloth or fingers.
export function eyeTurn(q,i,[x,y,near,override]){
  if(!x&&!y&&!near&&!override)return q
  const weight=1-override
  const h=cap(weight*turned(q,yaw)+14*x+(i?5:-5)*near,-14,14)
  const v=cap(weight*turned(q,pitch)+9*y,-9,9)
  return mul(around(yaw,h),around(pitch,v))
}
function glance(q) {
  if(!q)return 0
  // Vertical component of the optical axis times its effective lever arm.
  return 80*(q[1]*q[2]-q[3]*q[0])
}
export class ExpressionRig {
  constructor(f) {
    const named=id=>f.meshes.find(m=>m.name===id+'_mesh')
    this.f=f
    this.source=eyes.map(k=>f.nodes[k]?.quaternion?.toArray()||forward)
    this.look=this.source.map(glance)
    const face=named('face'),scalp=named('skin')
    if(!face||!scalp||!named('brow_L')||!named('brow_R'))return
    const surf=forehead(face,scalp)
    this.brows=['brow_L','brow_R'].map(k=>brow(named(k),surf))
    this.eyes=['eye_L','eye_R'].map(named)
    this.parts=f.meshes.filter(m=>/^(face|skin|lash_|mouth|tongue|teeth)/.test(m.name)).map(surfaceMotion)
    this.active=resolveFace({})
  }
  gaze(turn) {
    if(!this.active)return
    this.source[0]=turn.leftEye||forward
    this.source[1]=turn.rightEye||forward
    this.drive(false)
  }
  drive(force) {
    const {f,source,active}=this
    const lq=eyeTurn(source[0],0,active.gaze),rq=eyeTurn(source[1],1,active.gaze)
    if(force||lq!==source[0]||rq!==source[1])for(let i=0;i<2;i++){
      const k=eyes[i],node=f.nodes[k],q=i?rq:lq
      if(!node)continue
      node.quaternion.fromArray(q)
      if(force)node.updateMatrixWorld(true)
      if(f.placed?.[k]&&f.placed?.head)f.placed[k]={...f.placed[k],q:mul(f.placed.head.q,q)}
    }
    const l=glance(lq),r=glance(rq)
    if(force){this.look=[l,r];return}
    if(Math.abs(l-this.look[0])+Math.abs(r-this.look[1])<.0001)return
    this.look=[l,r];this.apply()
  }
  apply(){
    const q=this.active
    q.look=this.look
    for(const deform of this.parts)deform(q)
  }
  set(e){
    if(!this.active)return e
    const q=this.active=resolveFace(e)
    this.drive(true)
    for(const [i,side] of q.sides.entries()){
      this.brows[i](side)
      if(this.eyes[i])this.eyes[i].userData.optics=side.optics
    }
    this.apply()
    return {...e,...q.vowels,blinkLeft:q.sides[0].blink,blinkRight:q.sides[1].blink}
  }
}
