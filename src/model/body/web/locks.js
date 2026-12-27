// Curved spring guides in world metres. Hair.glb is rigidly parented to head.
// Each rest section is [x,y,z,radius] measured in mm along the actual curl.
import {supportHeight} from './padField.js'
import { moveLocks as legacy } from './legacyLocks.js'
import { roll } from './groomRoll.js'
import { sweepFrame, sweepChain } from './hairSweep.js'
import { fibreContact } from './fibreContact.js'
import { add, sub, dot, rotate, undo, between, mul, slerp, around } from './rules.js'
const profile = [
  [98,1464,-60,7],[113,1441,-62,19],[126,1410,-61,29],[129,1381,-50,33],
  [127,1356,-28,34],[118,1337,4,32],[107,1320,36,30],[94,1303,61,27],
  [81,1280,83,24],[75,1253,95,22],[83,1232,93,20],[102,1215,76,19],
  [125,1200,58,18],[142,1178,48,17],[145,1156,50,16],[136,1135,62,15],
  [116,1122,79,11],[94,1115,94,6]
]
// Rest curvature of the combed locks, in mm, over the front of the jacket.
const groom = [
  [98,1464,-60],[113,1441,-58],[125,1411,-50],[129,1389,-28],
  [129,1368,3],[119,1353,36],[107,1338,68],[93,1313,88],
  [81,1286,104],[74,1257,108],[80,1231,109],[99,1211,102],
  [118,1192,90],[134,1169,87],[135,1143,90],[126,1126,98],
  [110,1116,107],[90,1118,116]
]
import { fabric } from './hairFabric.js'
const clamp = a => a < 0 ? 0 : a > 1 ? 1 : a
const smooth = a => (a = clamp(a), a*a*(3-2*a))
const len = a => Math.sqrt(dot(a,a))
const plus = (a,b,k) => [a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]]
const mix = (a,b,k) => plus(a,sub(b,a),k)
const N = profile.length

function capsule(c) {
  const axis = sub(c.b,c.a)
  return { ...c, axis, inv:1/Math.max(1e-12,dot(axis,axis)) }
}
function tangent(points,i) { return sub(points[Math.min(i+1,N-1)],points[Math.max(0,i-1)]) }
function separation(p,c) {
  const d = sub(p,c.a)
  return plus(d,c.axis,-clamp(dot(d,c.axis)*c.inv))
}
function prepare(mesh,sign) {
  const rolled=mesh.geometry.userData.roll
  const path = (rolled?roll:profile).map(([x,y,z]) => [sign*x*.001,y*.001,z*.001])
  const attr = mesh.geometry.attributes, base = attr.position.array.slice()
  const count = base.length/3, idx = new Uint8Array(count), blend = new Float32Array(count)
  // Smooth the projection through bends of the guide. The soft nearest
  // point avoids changing projection branch at the inner radius of a curl.
  for(let i=0;i<count;i++) {
    if(rolled){
      const t=rolled.s[i]
      idx[i]=Math.min(N-2,Math.floor(t));blend[i]=t-idx[i]
      continue
    }
    const p=[base[3*i],base[3*i+1],base[3*i+2]]
    let w=0,u=0
    for(let k=0;k<N;k++) {
      const a=sub(p,path[k]), d=dot(a,a)
      const g=Math.exp(-d/.00125)
      w+=g; u+=k*g
    }
    const value=u/w*smooth((1.469-p[1])/.019)
    idx[i]=Math.min(N-2,Math.floor(value));blend[i]=value-idx[i]
  }
  const channels=[['position',base],['normal',attr.normal?.array.slice()],['tangent',attr.tangent?.array.slice()]]
  const rest=(rolled?roll:groom).map(([x,y,z])=>[sign*x*.001,y*.001,z*.001])
  const lengths=rest.map((p,i)=>i ? len(sub(p,rest[i-1])) : 0)
  const vel=path.map(()=>[0,0,0])
  const radius=(rolled?roll:profile).map(p=>p[3]*.001)
  return {path,rest,attr,idx,blend,channels,sign,lengths,vel,radius,rolled,index:mesh.geometry.index.array}
}

// The drawing can already be tangent to a simplified body capsule. Preserve
// that clearance separately per guide and collider; never inflate the rest pose.
function limits(h,caps,rig) {
  return h.path.map((p,i)=>caps.map(c=>{
    const rest=rig?.at[c.bone]?.pos
    if (!rest || !c.frame) return c.r+h.radius[i]

    const v=add(c.frame.p,rotate(c.frame.q,sub(p,rest)))
    const gap=len(separation(v,c))
    // The shoulder can flatten a bundle of fibres. Keep the swept core
    // narrow here and resolve the loose perimeter against the sleeve.
    const squeeze=c.bone.endsWith('UpperArm')||c.bone.endsWith('Shoulder')
      ? .52+.48*smooth((i-3)/5) : 1
    return Math.min(gap-1e-6,c.r+h.radius[i]*squeeze+.001)
  }))
}
// The same moving capsules are visited by every guide node several times
// per substep. Build bounds once for that substep, including the fingers.
// Keep the original order and double precision for simultaneous contacts.
const stride=14
function pack(h,caps){
  if(h.bounds?.length!==stride*caps.length)h.bounds=new Float64Array(stride*caps.length)
  const q=h.bounds
  for(let i=0,k=0;i<caps.length;i++,k+=stride){
    const {a,b,axis,inv,kind}=caps[i]
    for(let j=0;j<3;j++){
      q[k+j]=Math.min(a[j],b[j])
      q[k+3+j]=Math.max(a[j],b[j])
      q[k+6+j]=a[j];q[k+9+j]=axis[j]
    }
    q[k+12]=inv;q[k+13]=+(kind==='arm'||kind==='hand')
  }
  return q
}
function project(p,q,limits) {
  for(let i=0,k=0;k<q.length;k+=stride,i++){
    const r=limits[i]
    if(p[1]+r<q[k+1]||p[1]-r>q[k+4]||
       p[0]+r<q[k]||p[0]-r>q[k+3]||
       p[2]+r<q[k+2]||p[2]-r>q[k+5])continue
    const x=p[0]-q[k+6],y=p[1]-q[k+7],z=p[2]-q[k+8]
    const u=q[k+9],v=q[k+10],w=q[k+11]
    const t=clamp((x*u+y*v+z*w)*q[k+12])
    const a=x-t*u,b=y-t*v,f=z-t*w,l=a*a+b*b+f*f
    if(l<r*r && l>1e-14) {
      const k=r/Math.sqrt(l)-1
      p[0]+=a*k; p[1]+=b*k; p[2]+=f*k
    }
  }
}
// Resolve the span between guide nodes as well as the nodes themselves.
// A long span must slide together instead of splitting around an elbow.
function bridge(x,caps,limits,q) {
  for(let i=2;i<N;i++){
    const a=x[i-1],b=x[i],u=sub(b,a)
    const l=dot(u,u)
    if(l<.0014)continue
    for(let k=0,h=0;k<caps.length;k++,h+=stride){
      if(!q[h+13])continue
      const r=Math.min(limits[i-1][k],limits[i][k])-.004
      if(a[1]+Math.max(0,u[1])+r<q[h+1]||a[1]+Math.min(0,u[1])-r>q[h+4]||
         a[0]+Math.max(0,u[0])+r<q[h]||a[0]+Math.min(0,u[0])-r>q[h+3]||
         a[2]+Math.max(0,u[2])+r<q[h+2]||a[2]+Math.min(0,u[2])-r>q[h+5])continue
      const c=caps[k]
      const v=c.axis,w=sub(a,c.a)
      const uv=dot(u,v),uw=dot(u,w),vw=dot(v,w)
      const D=l-uv*uv*c.inv
      let t=clamp((uv*vw*c.inv-uw)/Math.max(1e-10,D))
      const j=clamp((vw+uv*t)*c.inv)
      if(j===0||j===1)t=(j*uv-uw)/l
      if(t<.1 || t>.9)continue
      const d=plus(plus(w,u,t),v,-j),len=Math.sqrt(dot(d,d))
      if(len>=r || len<.00001) continue
      const f=.72*(r/len-1)/(t*t+(1-t)*(1-t))
      for(let axis=0;axis<3;axis++){
        a[axis]+=f*d[axis]*(1-t); b[axis]+=f*d[axis]*t
      }
    }
  }
}
import { acceleration } from './bodyField.js'
// A hanging spring that tries to pass through a table or a bed must
// shed its normal displacement as travel on the support. Carry the curl
// along the projected tie tangent. The direction is set by the local
// head and shoulder frame, never a pose ID or a stored destination.
function spread(h,aim,curve,placed,pad,load){
  if(!pad||!load)return 0
  const {rest,lengths,radius,sign}=h,hip=placed.hips.p
  const floor=(p,i)=>supportHeight(pad,p,hip)+radius[i]+.0015
  // The last third hangs freely. Its potential arc reaches the support
  // before a compressed rest spring does. Spread gradually on approach.
  let buried=.76*(floor(aim[0],0)-aim[0][1]+lengths.reduce((a,b)=>a+b,0)*.86)
  for(let i=2;i<N;i++)buried=Math.max(buried,floor(aim[i],i)-aim[i][1])
  if(buried<=0)return 0
  const root=aim[0],down=rotate(placed.upperChest.q,[0,-1,0])
  const out=rotate(placed.upperChest.q,[sign,0,0])
  const tangent=sub(aim[2],root)
  const pin=clamp((floor(root,0)-root[1]+.057)/.068)
  const v=add(plus(out,down,1.32-.99*pin),plus([0,0,0],tangent,12))
  const length=Math.hypot(v[0],v[2])
  if(length<.0001)return 0
  const ux=v[0]/length,uz=v[2]/length
  const w=smooth(buried/.245)*clamp(load)
  const path=[root]
  for(let i=1;i<N;i++){
    const [dx,dy,dz]=sub(rest[i],rest[i-1])
    const roll=Math.atan2(dx*sign*.75+dz*.71,-dy)-.26
    const c=Math.cos(roll),s=Math.sin(roll)*sign
    const dir=[ux*c+uz*s,0,uz*c-ux*s],a=path[i-1],l=lengths[i]
    const b=plus(a,dir,l)
    const sink=floor(b,i)
    // Keep tensile length while gravity pulls a loose arc over the edge.
    const dh=Math.max(-.77*l,Math.min(.64*l,sink-a[1]))
    const p=plus(a,dir,Math.sqrt(Math.max(0,l*l-dh*dh)))
    p[1]=a[1]+dh
    path.push(p)
  }
  const neutral=aim.slice()
  for(let i=1;i<N;i++){
    const d=mix(sub(neutral[i],neutral[i-1]),sub(path[i],path[i-1]),w)
    const ratio=lengths[i]/Math.max(.003,len(d))
    aim[i]=plus(aim[i-1],d,1+(ratio-1)*smooth(w*3))
  }
  for(let i=1;i<N-1;i++){
    const q=plus(add(path[i-1],path[i+1]),path[i],-2)
    curve[i]=mix(curve[i],q,w)
  }
  return w
}
function solve(h,placed,dt,caps,power,rig,origin,fabric,sweep,material={}) {
  const {gravity:load=1,bend=1,damping=1,friction=1}=material
  const {rest,lengths,vel}=h, head=placed.head
  const chest=placed.upperChest, chestRest=rig.at.upperChest.pos
  // Parallel transport from the tied section to a hanging frame. Resolve
  // the mean load in that frame, then integrate its residual as acceleration.
  // The free part can hang vertically without losing the set of the curl.
  const down=[0,-1,0], gLocal=rotate(chest.q,down)
  const swing=between(gLocal,down)
  const hang=mul(swing,chest.q)
  const gravity=sub([0,-9.81,0],rotate(chest.q,[0,-9.81,0]))
  const free=i=>smooth((i-3)/5)*clamp(power)*Math.min(1,.94*load)
  // Neck flexion translates the tie even if the chest is completely still.
  // Follow the tie in the world frame, with no rigid pitch at the tips.
  const tie=add(head.p,rotate(head.q,sub(rest[0],origin)))
  const shift=sub(tie,add(chest.p,rotate(chest.q,sub(rest[0],chestRest))))
  const carry=shift.map((x,j)=>Math.tanh(x/.078)*[.03,.039,.058][j])
  const omega=i=>32-22*(i/(N-1))**.92
  const curvature=rest.map((p,i)=>{
    if(!i||i===N-1)return null
    const curve=plus(add(rest[i-1],rest[i+1]),p,-2)
    return mix(rotate(head.q,curve),rotate(slerp(chest.q,hang,free(i)),curve),smooth((i-1)/6))
  })
  const aim=rest.map((p,i)=>{
    const pinned=add(head.p,rotate(head.q,sub(p,origin)))
    const draped=add(add(chest.p,rotate(chest.q,sub(p,chestRest))),carry)
    const goal=mix(pinned,draped,smooth((i-.8)/8))
    if(i>4){
      const lever=sub(p,rest[4])
      const offset=sub(rotate(hang,lever),rotate(chest.q,lever))
      for(let j=0;j<3;j++)goal[j]+=offset[j]*free(i)
    }
    // The free end bears more of its own weight. A small vertical preload
    // lets the bundle settle against the slope of the collar even at rest.
    return plus(goal,plus(mix(gravity,[0,0,0],free(i)),[0,-1,0],1.65),load*power*smooth(i/8)/omega(i)**2)
  })
  const weight=h.bearing=spread(h,aim,curvature,placed,material.pad,power*load)
  const support=(point,i)=>{
    const pad=material.pad,hip=placed.hips.p,r=h.radius[i]
    let y=supportHeight(pad,point,hip)+r
    if(!weight||!pad.cushion||point[1]-y>.067||r<.003)return y
    // Support function of the swept cross section on a curved surface.
    // Project contact at the uphill edge too, even on a near-vertical welt.
    const q=point.slice()
    const edge=.79*r
    for(let j=0;j<4;j++){
      const k=j&2
      q[k]=point[k]+((j&1)?edge:-edge)
      y=Math.max(y,supportHeight(pad,q,hip)+.62*r)
      q[k]=point[k]
    }
    return y
  }
  if(!h.limits || h.limits[0].length!==caps.length) h.limits=limits(h,caps,rig)
  const touch=new Float32Array(N)
  const relax=(x,passes,obstacles=caps,surface=true)=>{
    const bounds=pack(h,obstacles)
    for(let pass=0;pass<passes;pass++){
      for(let k=1;k<N;k++){
        const i=pass%2 ? N-k : k
        const a=x[i-1],b=x[i],v=sub(b,a),l=Math.max(1e-6,len(v))
        // Tufts can gather along the inside of a bend. A symmetric rigid
        // link under compression would buckle into alternating sharp kinks.
        const e=(1-lengths[i]/l)*(l<lengths[i]?.24+.56*weight:.87)
        const w=i===1?1:.5
        for(let j=0;j<3;j++) { b[j]-=w*e*v[j]; a[j]+=(1-w)*e*v[j] }
        if(i<N-1 && pass%2===0) {
          // Bending energy around the combed curvature. Stiffer near the tie.
          const f=bend*(.34-.14*i/N)
          for(let j=0;j<3;j++) b[j]+=f*((a[j]+x[i+1][j]-2*b[j])-curvature[i][j])
        }
      }
      if(pass)bridge(x,obstacles,h.limits,bounds)
      for(let i=1;i<N;i++){
        project(x[i],bounds,h.limits[i])
        if(material.pad&&i>=2)x[i][1]=Math.max(x[i][1],support(x[i],i))
        if(fabric&&i>=3&&surface){
          const depth=fabric.press(x[i],h.radius[i]*.88+.002)
          touch[i]=Math.max(touch[i],depth)
        }
      }
    }
    // Propagate excess strain down the free end. Resolving a collision at
    // a single node must not stretch the span above it like rubber.
    for(let k=0;k<10;k++){
      let taut=false
      for(let i=1;i<N;i++){
        const a=x[i-1],p=x[i],d=sub(p,a),l=len(d),bound=1.05*lengths[i]
        if(l<=bound)continue
        taut=true
        const e=1-bound/l
        for(let j=0;j<3;j++){
          if(i>1)a[j]+=.18*e*d[j]
          p[j]-=(i===1?1:.82)*e*d[j]
        }
        project(p,bounds,h.limits[i])
        if(material.pad&&i>=2)p[1]=Math.max(p[1],support(p,i))
        if(fabric&&surface&&i>=3)fabric.press(p,h.radius[i]*.88+.002)
      }
      if(!taut)break
    }
  }
  const prev=h.goal
  h.goal=aim
  if(!h.x || !sweep.whole || power<=0 || len(sub(h.x[0],aim[0]))>.25){
    h.x=aim.map(v=>v.slice())
    relax(h.x,12)
    for(const v of vel)v.fill(0)
  }else{
    const x=h.x, steps=sweep.intervals.length, step=dt/steps
    const rootShift=sub(aim[0],x[0])
    for(let s=0;s<steps;s++){
      const old=x.map(v=>v.slice()), interval=sweep.intervals[s]
      x[0]=mix(prev[0],aim[0],(s+1)/steps)
      touch.fill(0)
      for(let i=1;i<N;i++){
        const f=i/(N-1),w=omega(i),spring=w*w,damp=2*w*(.84-.38*f)*damping
        const p=x[i],v=vel[i],goal=mix(prev[i],aim[i],(s+1)/steps)
        const force=material.frame&&acceleration(material.frame,p,v,.82)
        const carry=1-Math.min(1.2,power)*(.1+.86*f)
        for(let j=0;j<3;j++){
          const shift=rootShift[j]*carry/steps
          if(force)v[j]+=force[j]*step*f*power
          v[j]=(v[j]+spring*(goal[j]-p[j]-shift)*step)/(1+damp*step+spring*step*step)
          p[j]+=shift+v[j]*step
        }
      }
      sweepChain(old,x,h.limits,interval)
      relax(x,4,interval.to,s===steps-1)
      for(let i=1;i<N;i++){
        const v=vel[i],carry=1-Math.min(1.2,power)*(.1+.86*i/(N-1))
        for(let j=0;j<3;j++)v[j]=(x[i][j]-old[i][j]-rootShift[j]*carry/steps)/step
        if(touch[i]>0){
          // Inelastic normal collision and limited sliding friction relative
          // to the moving garment, with no sticking once contact is lost.
          const n=fabric.normal
          const base=sub(aim[i],prev[i]).map((d,j)=>(d-rootShift[j]*carry)/dt)
          const rel=sub(v,base),tan=plus(rel,n,-dot(rel,n))
          const drag=Math.min(1,friction*.21*touch[i]/step/Math.max(.00001,len(tan)))
          for(let j=0;j<3;j++)v[j]=base[j]+(1-drag)*tan[j]
        }
        const scale=2.1/Math.max(2.1,len(v))
        for(let j=0;j<3;j++)v[j]*=scale
      }
    }
  }
  const inv=undo(head.q)
  if(h.rolled){
    // Lateral compliance differs between the individual lobes. A soft
    // bed carries the distal weight, so loose tips fan out about the
    // natural axis of the curl. As the tips lift, torsion brings them back.
    const gap=weight? h.x[N-2][1]-supportHeight(material.pad,h.x[N-2],placed.hips.p)-h.radius[N-2] : Infinity
    const load=weight*smooth((.068-gap)/.061)
    h.relief=sweep.whole&&dt>0?(h.relief||0)+(load-(h.relief||0))*(1-Math.exp(-dt*13)):load
    h.up=rotate(inv,[0,1,0])
    // Relative motion of the smaller spirals about the heavier centre.
    // Integrate a second, softer mode, driven by actual guide velocity.
    const t=Math.min(.06,Math.max(dt,0))
    h.shear??=vel.map(()=>[0,0,0])
    for(let i=0;i<N;i++){
      const flow=rotate(inv,vel[i])
      const goal=flow.map(v=>-.0048*Math.tanh(v*2.8))
      h.shear[i]=sweep.whole&&t>0?mix(h.shear[i],goal,1-Math.exp(-t*16)):[0,0,0]
    }
  }
  return h.x.map(q=>add(origin,rotate(inv,sub(q,head.p))))
}

function skin(h,path) {
  const {idx,blend,attr,channels}=h
  // Linear blend of rigid transforms. Transform normals and tangents as
  // directions with the same weights, retaining UV seams and normal-map signs.
  const X=[1,0,0],Y=[0,1,0],Z=[0,0,1]
  const frames=path.map((p,i)=>{
    let q=i ? between(tangent(h.path,i),mix(tangent(h.path,i),tangent(path,i),.53+.44*(h.bearing||0))) : [0,0,0,1]
    if(h.rolled&&h.bearing>0&&i>3){
      // A supported curl can unwind under the moment of its own weight.
      // Rotate the material frame about the tangent, including the normals.
      const unwound=h.bearing*smooth((i-3)/(N-4))
      q=mul(q,around(tangent(h.path,i),-h.sign*143*unwound))
    }
    return [...rotate(q,X),...rotate(q,Y),...rotate(q,Z),...sub(p,rotate(q,h.path[i]))]
  })
  const part=h.rolled&&h.relief>.0001,root=path[11]
  const [nx,ny,nz]=h.up??[0,1,0]
  for(const [k,base] of channels) {
    if(!base) continue
    const dst=attr[k].array, stride=attr[k].itemSize, point=k==='position'
    for(let j=0,i=0;j<idx.length;j++,i+=stride) {
      const a=frames[idx[j]],b=frames[idx[j]+1],t=blend[j]
      const x=base[i],y=base[i+1],z=base[i+2]
      for(let c=0;c<3;c++){
        const u=a[c]*x+a[c+3]*y+a[c+6]*z+(point?a[c+9]:0)
        const v=b[c]*x+b[c+3]*y+b[c+6]*z+(point?b[c+9]:0)
        const lag=point&&h.rolled?h.rolled.ripple[j]*((1-t)*h.shear[idx[j]][c]+t*h.shear[idx[j]+1][c]):0
        dst[i+c]=u+t*(v-u)+lag
      }
      if(part&&idx[j]>=11){
        const angle=h.relief*h.rolled.ripple[j]*.126*smooth((idx[j]+t-11)/5.4)
        const u=Math.sin(angle),v=1-Math.cos(angle)
        const cx=dst[i]-(point?root[0]:0),cy=dst[i+1]-(point?root[1]:0),cz=dst[i+2]-(point?root[2]:0)
        const d=nx*cx+ny*cy+nz*cz
        dst[i]+=(ny*cz-nz*cy)*u+(nx*d-cx)*v
        dst[i+1]+=(nz*cx-nx*cz)*u+(ny*d-cy)*v
        dst[i+2]+=(nx*cy-ny*cx)*u+(nz*d-cz)*v
      }
    }
    attr[k].needsUpdate=true
  }
}

// Narrow pass for the edges of wide locks and ribbon loops. Contacts are
// computed in bind space, once per capsule. Inside the last 1.5 mm, use a
// rounded onset so that a passing sleeve cannot flick a single edge vertex.
function finish(h,caps) {
  const dst=h.attr.position.array
  // The render mesh is in strand order. Bound a short run once for all
  // capsules, then grow its bounds as soon as a contact displaces a vertex.
  // A later capsule or pass therefore tests exactly the same set of hits.
  const block=3*48,blocks=Math.ceil(dst.length/block)
  const bounds=h.impactBounds??=new Float64Array(6*blocks)
  for(let j=0,k=0;j<dst.length;j+=block,k+=6){
    let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity
    const end=Math.min(j+block,dst.length)
    for(let i=j;i<end;i+=3){
      const a=dst[i],b=dst[i+1],c=dst[i+2]
      x=Math.min(x,a);X=Math.max(X,a)
      y=Math.min(y,b);Y=Math.max(Y,b)
      z=Math.min(z,c);Z=Math.max(Z,c)
    }
    bounds[k]=x;bounds[k+1]=X;bounds[k+2]=y;bounds[k+3]=Y;bounds[k+4]=z;bounds[k+5]=Z
  }
  for (let pass=0;pass<3;pass++) {
    let touched=false
    for(const c of caps) {
      const extra=c.bone.endsWith('LowerArm')?.018:c.kind==='hand'?.007:c.bone.endsWith('UpperArm')?.016:0
      const a=c.a, b=c.b, d=c.axis, r=c.r+.0014+extra
      const loX=Math.min(a[0],b[0])-r,hiX=Math.max(a[0],b[0])+r
      const loY=Math.min(a[1],b[1])-r,hiY=Math.max(a[1],b[1])+r
      const loZ=Math.min(a[2],b[2])-r,hiZ=Math.max(a[2],b[2])+r
      if(hiY<1 || loY>1.58 || (h.sign>0?hiX<-.055:loX>.055)) continue
      for(let j=0,k=0;j<dst.length;j+=block,k+=6){
        if(bounds[k]>hiX||bounds[k+1]<loX||bounds[k+2]>hiY||bounds[k+3]<loY||bounds[k+4]>hiZ||bounds[k+5]<loZ)continue
        const end=Math.min(j+block,dst.length)
        for(let i=j;i<end;i+=3){
        const X=dst[i], Y=dst[i+1], Z=dst[i+2]
        if(X<loX||X>hiX||Y<loY||Y>hiY||Z<loZ||Z>hiZ)continue
        const x=X-a[0],y=Y-a[1],z=Z-a[2]
        const t=clamp((x*d[0]+y*d[1]+z*d[2])*c.inv)
        const dx=x-t*d[0],dy=y-t*d[1],dz=z-t*d[2]
        const l=dx*dx+dy*dy+dz*dz
        if (l>=r*r || l<1e-12) continue
        touched=true
        const distance=Math.sqrt(l),e=r-distance
        const scale=(e<.0015?e*e/.003:e-.00075)/distance
        dst[i]+=dx*scale; dst[i+1]+=dy*scale; dst[i+2]+=dz*scale
        bounds[k]=Math.min(bounds[k],dst[i]);bounds[k+1]=Math.max(bounds[k+1],dst[i])
        bounds[k+2]=Math.min(bounds[k+2],dst[i+1]);bounds[k+3]=Math.max(bounds[k+3],dst[i+1])
        bounds[k+4]=Math.min(bounds[k+4],dst[i+2]);bounds[k+5]=Math.max(bounds[k+5],dst[i+2])
        }
      }
    }
    if(!touched) break
  }
}
// A short damped translational spring at the forehead. Fade to zero at
// the hairline; the tips slide laterally or away from the face, never into it.
// Narrow phase for the lowest strands. The guide protects its core,
// but curls at a bevel can extend beyond a tangent support sphere.
function bedEdges(h,head,origin,hip,pad){
  if(!pad?.cushion||head.p[1]>pad.at[1]+.57)return
  const inv=undo(head.q),a=h.attr.position.array
  const I=rotate(inv,[1,0,0]),J=rotate(inv,[0,1,0]),K=rotate(inv,[0,0,1])
  const neutral={...pad,cushion:[]}
  const p=head.p.slice(),top=pad.at[1]+.13
  let max=0
  for(let i=0;i<a.length;i+=3){
    const x=a[i]-origin[0],y=a[i+1]-origin[1],z=a[i+2]-origin[2]
    p[1]=head.p[1]+J[0]*x+J[1]*y+J[2]*z
    if(p[1]>top)continue
    p[0]=head.p[0]+I[0]*x+I[1]*y+I[2]*z
    p[2]=head.p[2]+K[0]*x+K[1]*y+K[2]*z
    const floorY=supportHeight(neutral,p,hip),room=Math.max(0,floorY-pad.at[1]-.01)
    // Two compliances in series. A ribbon can dent the filling, then
    // folds against the surface. Lighter flyaways transmit far less force.
    const cap=Math.min(h.bow?.032:.0014,room*.7)
    const penetration=Math.max(0,floorY-p[1])
    const sink=cap>0?cap*Math.tanh(penetration*(h.bow?.64:.33)/cap):0
    const sep=floorY-p[1]-sink+(h.bow?.0016:.00125)
    if(sep<=-.002)continue
    const d=sep>=.002?sep:(sep+.002)**2/.008
    a[i]+=d*J[0];a[i+1]+=d*J[1];a[i+2]+=d*J[2]
    max=Math.max(d,max)
  }
  return max
}
function sway(b,head,dt,strength) {
  if (!b) return
  const point=add(head.p,rotate(head.q,[0,.08,.115]))
  if(!b.last || dt<=0 || dt>.12 || strength<=0) {
    b.x=point.slice()
    b.v=[0,0,0]
  } else {
    const steps=Math.ceil(dt*120), t=dt/steps
    for(let s=1;s<=steps;s++) for(let j=0;j<3;j++) {
      const pull=b.last[j]+(point[j]-b.last[j])*s/steps-b.x[j]
      b.v[j]=(b.v[j]+t*2200*pull)/(1+64*t+t*t*2200)
      b.x[j]+=t*b.v[j]
    }
  }
  b.last=point
  const lag=rotate(undo(head.q),sub(b.x,point))
  const x=.004*Math.tanh(lag[0]*40)*Math.max(0,strength)
  const z=.0025*Math.tanh(Math.abs(lag[2])*42)*Math.max(0,strength)
  const pos=b.attr.array
  for(let i=0;i<pos.length;i+=3) {
    const w=smooth((1.556-b.base[i+1])/.075)
    pos[i]=b.base[i]+w*x;pos[i+2]=b.base[i+2]+w*z
  }
  b.attr.needsUpdate=true
}
const cache=new WeakMap()
export function moveLocks(scene,placed,dt=0,capsules=[],strength=1,rig,figure) {
  let hair=cache.get(scene)
  if(!hair){
    hair=[]
    scene.traverse(m=>{
      if(m.isMesh && m.name.startsWith('hair_bangs')) {
        const attr=m.geometry.attributes.position
        hair.bangs={attr,base:attr.array.slice()}
      }
      if(m.isMesh && m.name.startsWith('tails_')) {
        const h=prepare(m,m.name.includes('_L')?1:-1)
        h.bow=m.name.includes('bow')
        hair.push(h)
      }
    })
    cache.set(scene,hair)
  }
  sway(hair.bangs,placed.head,dt,strength)
  if (strength<0) {
    hair.prevCaps=null
    if(!hair.old) {
      for (const h of hair) {
        h.x=null
        for(const [name,base] of h.channels) if(base) {
          h.attr[name].array.set(base)
          h.attr[name].needsUpdate=true
        }
      }
      scene.userData.sweep=null
      hair.old=true
    }
    legacy(scene,placed)
    return
  }
  hair.old=false
  const origin=rig?.at.head.pos || [0,1.4056239,.0035149]
  const caps=capsules.filter(c=>['head','neck','arm','hand','chest'].includes(c.kind)).map(c=>({...capsule(c),frame:placed[c.bone]}))
  const inv=undo(placed.head.q)
  const frame=p=>add(origin,rotate(inv,sub(p,placed.head.p)))
  const local=caps.map(c=>capsule({...c,a:frame(c.a),b:frame(c.b)}))
  // Mastoid area below the skull sphere, between ear and nape.
  local.push(capsule({bone:'head',kind:'head',a:[0,1.437,-.005],b:[0,1.472,-.009],r:.083}))
  for(const side of [-1,1])local.push(capsule({bone:'head',kind:'ear',
    a:[side*.099,1.448,-.004],b:[side*.101,1.474,-.004],r:.024}))
  const surface=fabric(figure,placed,rig)
  const sleeves=fibreContact(figure,placed,origin)
  // Open fingers reach beyond the palm. Keep the guide clear of the whole
  // hand and resolve the mesh against the closer outline of each finger.
  if(rig?.tip) for(const side of ['left','right']) {
    const wrist=placed[side+'Hand'].p, elbow=placed[side+'LowerArm'].p
    const near=frame(wrist)[1]>.94
    // Keep both cuffs in the world sweep even while a low wrist is far
    // from the head. Dropping one would break endpoint correspondence.
    caps.push(capsule({bone:side+'Cuff',kind:'arm',a:mix(wrist,elbow,.02),b:mix(wrist,elbow,.32),r:.047}))
    if(near)local.push(capsule({bone:side+'Cuff',kind:'cuff',a:frame(mix(wrist,elbow,.03)),b:frame(mix(wrist,elbow,.25)),r:.065}))
    for(const digit of ['Thumb','Index','Middle','Ring','Little']) {
      const name=side+digit, start=placed[name+'Proximal'],end=placed[name+'Distal'] && rig.tip(name+'Distal',placed)
      if(!start || !end)continue
      caps.push(capsule({bone:name,kind:'hand',a:start.p,b:end,r:.026}))
      if(near)local.push(capsule({bone:name,kind:'finger',a:frame(start.p),b:frame(end),r:.020}))
    }
  }
  const sweep=sweepFrame(hair.prevCaps,caps,dt)
  hair.prevCaps=caps
  scene.userData.sweep=sweep.stats
  for(const h of hair) {
    if (h.bow) continue
    const path=solve(h,placed,dt,caps,strength,rig,origin,surface,sweep,figure?.motion?.fiber)
    skin(h,path)
    const bow=hair.find(b=>b.bow && b.sign===h.sign)
    if (bow) {
      const slide=sub(path[2],h.path[2])
      const guide=bow.path.map((p,i)=>plus(p,slide,Math.min(i/3,.75)*.38))
      skin(bow,guide)
      finish(bow,local)
      bedEdges(bow,placed.head,origin,placed.hips.p,figure?.motion?.fiber?.pad)
    }
    finish(h,local)
    if(surface){
      const contact=surface.resolve(h)
      contact.tip=h.x[N-1].slice()
      if(figure.motion.fiber?.pad?.cushion)contact.footprint=h.x.map((p,i)=>[p[0],p[1],p[2],h.radius[i]])
      contact.stretch=Math.max(...h.x.slice(1).map((p,i)=>len(sub(p,h.x[i]))/h.lengths[i+1]))
      contact.lagMm=1000*len(sub(h.goal[N-1],contact.tip))
      if(figure.motion.inspect)contact.nodes=path.map(p=>p.map(x=>Math.round(x*1000)))
      sweep.stats[h.sign===1?'left':'right']=contact
      if(contact.maxPushMm>0){finish(h,local);surface.resolve(h)}
      contact.sleeveMm=sleeves?.(h)??0
      contact.bedMm=(bedEdges(h,placed.head,origin,placed.hips.p,figure.motion.fiber?.pad)??0)*1000
    }
  }
}
