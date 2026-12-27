// Resolve residual leg contact on the skinned skirt after the XPBD pass.
// For a raised leg the top of the stocking, brief and exposed thigh form
// a local support surface. Sample those actual triangles, including morphs.
// Work in the same material coordinates on both tiers and both lace bands.
import {around,mul,rotate,undo,sub} from './rules.js'
import {colliders} from './colliders.js'
import {settlePalms,supportHeight,loadRuffles,trackSupport} from './palm.js'
import {foldedLayers} from './pleats.js'
import {heelSupport} from './footContact.js'
export {saveCuffs} from './palm.js'
const cache=new WeakMap()
const W=176, SPACING=.005, GRID=1/SPACING, N=78, CELL=.006
const clip=x=>x<0?0:x>1?1:x
function smooth(x){x=clip(x);return x*x*(3-2*x)}
const field=(x,y)=>x+N*y

function prepare(figure) {
  const parts=[],obstacles=[]
  // Keep the rear hem on its own sheet so a heel cannot lift the front.
  const height=new Float32Array(W*W), lift=new Float32Array(2*N*N)
  const work=new Float32Array(2*N*N)
  const active=[]
  figure.outfit.scene.traverse(m=>{
    if(!m.isSkinnedMesh) return
    const name=m.name.replace(/_mesh$/,'')
    const g=m.geometry,p=g.attributes.position, rest=p.array
    const cloth=name==='skirt'||name==='skirt_lace'
    const skin=name==='skin_shapes'||name==='skin'
    if(!cloth && !skin && !['brief','stockings','leg_lace','shoes'].includes(name)) return
    const ids=[], xyz=new Float32Array(rest.length)
    const selected=new Uint8Array(p.count)
    const si=g.attributes.skinIndex.array,sw=g.attributes.skinWeight.array
    const legs=m.skeleton.bones.map(b=>/Leg|Foot|Toe/.test(b.name))
    for(let i=0;i<p.count;i++) {
      const y=rest[3*i+1],z=rest[3*i+2]
      if(cloth && (y>1.004 || z<-.05&&y>.855))continue
      if(skin) {
        let w=0
        for(let k=4*i;k<4*i+4;k++) if(legs[si[k]])w+=sw[k]
        if(w<.20)continue
      }
      if(name==='brief' && (y>.809||z<-.01)) continue
      if(name==='leg_lace' && y<.4)continue
      if(name==='stockings' && y<.34)continue
      ids.push(i);selected[i]=1
    }
    if(!ids.length)return
    if(cloth) {
      const uv=new Float32Array(2*p.count)
      for(const i of ids) {
        uv[2*i]=N*.5+rest[i*3]/CELL
        uv[2*i+1]=(1.04-rest[i*3+1])/CELL+(rest[i*3+2]<-.05?N:0)
      }
      const faces=[],idx=g.index.array
      for(let t=0;t<idx.length;t+=3)if(selected[idx[t]]&&selected[idx[t+1]]&&selected[idx[t+2]])
        faces.push(3*idx[t],3*idx[t+1],3*idx[t+2])
      // The lower tier has long diagonal spans. Both ends can be clear
      // while the middle of a span cuts through a raised knee.
      const spans=[],seen=new Set()
      for(let t=0;t<faces.length;t+=3)for(let j=0;j<3;j++){
        const a=faces[t+j],b=faces[t+(j+1)%3]
        if(Math.min(rest[a+2],rest[b+2])<.025)continue
        const key=Math.min(a,b)*rest.length+Math.max(a,b)
        if(seen.has(key))continue
        seen.add(key)
        const d=Math.hypot(rest[a]-rest[b],rest[a+1]-rest[b+1],rest[a+2]-rest[b+2])
        if(d>.045)spans.push([a,b,Math.ceil(d/.015)])
      }
      // Keep separate UV and normal indices welded when a diagonal
      // constraint reaches just one copy of the same material point.
      const groups=new Map()
      for(const i of ids){
        const key=rest[i*3]+','+rest[i*3+1]+','+rest[i*3+2]
        if(!groups.has(key))groups.set(key,[])
        groups.get(key).push(i)
      }
      const seams=[...groups.values()].filter(g=>g.length>1)
      parts.push({m,p,si,sw,ids,xyz,uv,spans,seams,faces:new Uint32Array(faces),before:new Float32Array(rest.length),moved:false})
    } else {
      const faces=[],idx=g.index.array
      for(let j=0;j<idx.length;j+=3) {
        const a=idx[j],b=idx[j+1],c=idx[j+2]
        if(selected[a]&&selected[b]&&selected[c])faces.push(3*a,3*b,3*c)
      }
      obstacles.push({m,ids,p,si,sw,xyz,faces:new Uint32Array(faces)})
    }
  })
  return {parts,weft:bindWeft(parts,figure.clearance.parts),obstacles,height,lift,work,active,legs:new Float32Array(W*W),pressure:new Float32Array(W*W)}
}

// The panel centre lines used for the approach do not include the lace,
// secondary motion or the folds displaced by the knees. Use the finished
// surface as a unilateral constraint on the arm, after the cloth step.
function probes(figure) {
  const parts=[]
  figure.outfit.scene.traverse(m=>{
    if(!m.isSkinnedMesh)return
    const name=m.name.replace(/_mesh$/,'')
    if(!['skin','cuffs','sleeve_ends','jacket'].includes(name))return
    const g=m.geometry,p=g.attributes.position,ids=[],sides=[[],[]]
    const si=g.attributes.skinIndex.array,sw=g.attributes.skinWeight.array
    const arm=m.skeleton.bones.map(b=>/Hand|Thumb|Index|Middle|Ring|Little|LowerArm/.test(b.name))
    for(let i=0;i<p.count;i++){
      if(name==='jacket'&&p.getY(i)>1.076)continue
      let weight=0
      for(let k=i*4;k<i*4+4;k++)if(arm[si[k]])weight+=sw[k]
      if(weight<.4)continue
      ids.push(i);sides[+(p.getX(i)<0)].push(3*i)
    }
    if(!ids.length)return
    // A lace peak can pass between two adjacent forearm rings. Insert
    // material samples on the long edges after skinning these rings.
    const spans=[]
    let length=3*p.count
    if(name==='jacket'){
      const valid=new Set(ids),idx=g.index.array,seen=new Set()
      for(let t=0;t<idx.length;t+=3)for(let j=0;j<3;j++){
        const a=idx[t+j],b=idx[t+(j+1)%3]
        if(!valid.has(a)||!valid.has(b))continue
        const k=Math.min(a,b)*p.count+Math.max(a,b)
        if(seen.has(k))continue
        seen.add(k)
        const n=Math.ceil(Math.hypot(p.getX(a)-p.getX(b),p.getY(a)-p.getY(b),p.getZ(a)-p.getZ(b))/.012)
        for(let l=1;l<n;l++){
          spans.push([3*a,3*b,l/n,length])
          sides[+(p.getX(a)<0)].push(length)
          length+=3
        }
      }
    }
    parts.push({m,p,si,sw,ids,sides,spans,xyz:new Float32Array(length)})
  })
  return parts
}
export function supportArms(figure,solution,limitLap){
  const state=cache.get(figure),P=figure.placed,rig=figure.rig
  const H=P.hips.p,inv=undo(P.hips.q)
  const release=()=>{
    const held=figure.motion.palmTurns&&settlePalms(figure,solution,state)
    if(held)figure.motion.capsules=colliders(figure.rig,figure.placed)
  }
  if(!state||!state.loaded)return release()
  const releasing=state.pressed>0
  if(!releasing&&H[1]>rig.at.hips.pos[1]-.08)return release()
  const sides=['left','right']
  const weights=sides.map(side=>{
    const wrist=rotate(inv,sub(P[side+'Hand'].p,H))
    return smooth((wrist[2]-.044)/.091)*smooth((.43-wrist[1])/.15)*smooth((rig.at.hips.pos[1]-H[1]-.08)/.12)
  })
  if(!weights[0]&&!weights[1]){
    release()
    if(releasing) {
      for(const part of state.parts)updatePoints(part,H[0]-.44,H[2]-.28,state.active)
      pressCloth(figure,state,H[0]-.44,H[2]-.28,0,null,limitLap)
    }
    return
  }
  const {height,parts,active}=state
  const x0=H[0]-.44,z0=H[2]-.28
  height.fill(-10)
  for(const part of parts){
    part.m.skeleton.update()
    updatePoints(part,x0,z0,active)
    raster(height,part)
  }
  state.arms??=probes(figure)
  for(const part of state.arms){
    part.m.skeleton.update()
    updatePoints(part,x0,z0,active)
  }
  const resting=settlePalms(figure,solution,state,x0,z0,GRID,W)
  if(resting){
    for(const part of state.arms){part.m.skeleton.update();updatePoints(part,x0,z0,active)}
    if(trackSupport(figure,solution,state,W))for(const part of state.arms){
      part.m.skeleton.update()
      updatePoints(part,x0,z0,active)
    }
    if(loadRuffles(figure,state,W))for(const part of state.arms)
      if(!part.m.name.startsWith('skin'))updatePoints(part,x0,z0,active)
  }
  for(const {spans,xyz} of state.arms)for(const [a,b,t,k] of spans)
    for(let j=0;j<3;j++)xyz[k+j]=(1-t)*xyz[a+j]+t*xyz[b+j]
  pressCloth(figure,state,x0,z0,resting,weights,limitLap)
  if(resting)figure.motion.capsules=colliders(figure.rig,figure.placed)
}

// These glTF meshes have identity bind matrices and relative morphs.
// Evaluate only active targets and selected vertices in a compact loop.
function updatePoints({m,ids,p,si,sw,xyz},x0,z0,active) {
  const weights=m.morphTargetInfluences, M=m.skeleton.boneMatrices
  active.length=0
  if(weights)for(let j=0;j<weights.length;j++)if(weights[j])active.push(j)
  const delta=m.geometry.morphAttributes.position,base=p.array
  for(const i of ids) {
    const k=i*3
    let x=base[k],y=base[k+1],z=base[k+2]
    for(let a=0;a<active.length;a++) {
      const j=active[a],w=weights[j],d=delta[j].array
      x+=w*d[k];y+=w*d[k+1];z+=w*d[k+2]
    }
    let X=0,Y=0,Z=0
    for(let j=i*4;j<i*4+4;j++) {
      const w=sw[j]
      if(!w)continue
      const k=16*si[j]
      X+=w*(x*M[k]+y*M[k+4]+z*M[k+8]+M[k+12])
      Y+=w*(x*M[k+1]+y*M[k+5]+z*M[k+9]+M[k+13])
      Z+=w*(x*M[k+2]+y*M[k+6]+z*M[k+10]+M[k+14])
    }
    xyz[k]=(X-x0)*GRID
    xyz[k+1]=Y
    xyz[k+2]=(Z-z0)*GRID
  }
}

export function restoreSkirt(figure) {
  const s=cache.get(figure)
  if(!s)return
  for(const p of s.parts)if(p.moved){
    p.p.array.set(p.before);p.p.needsUpdate=true;p.moved=false
  }
}

// Rasterise the upper envelope on an XZ grid. A triangle can be viewed
// from either side, since the actual garment has rounded, folded edges.
function raster(H,{xyz:t,faces:f}){
  for(let i=0;i<f.length;i+=3) {
    const a=f[i],b=f[i+1],c=f[i+2],x=t[a],z=t[a+2]
    const X=t[b],Z=t[b+2],U=t[c],V=t[c+2]
    const u=X-x,v=Z-z,r=U-x,s=V-z,d=u*s-r*v
    if(Math.abs(d)<1e-5)continue
    const l=Math.max(0,Math.ceil(Math.min(x,X,U))),h=Math.min(W-1,Math.floor(Math.max(x,X,U)))
    const m=Math.max(0,Math.ceil(Math.min(z,Z,V))),n=Math.min(W-1,Math.floor(Math.max(z,Z,V)))
    const y=t[a+1],bY=t[b+1]-y,cY=t[c+1]-y
    for(let j=m;j<=n;j++)for(let k=l;k<=h;k++) {
      const p=((k-x)*s-(j-z)*r)/d,q=((j-z)*u-(k-x)*v)/d
      if(p>=0&&q>=0&&p+q<=1){
        const at=j*W+k,H0=y+bY*p+cY*q
        if(H0>H[at])H[at]=H0
      }
    }
  }
}

// Compact support keeps a vertex in a wrinkle from popping up alone.
function pad(work,u,v,value) {
  const x=Math.floor(u),y=Math.floor(v)
  for(let j=Math.max(0,y-9);j<=Math.min(2*N-1,y+10);j++){
    for(let i=Math.max(0,x-9);i<=Math.min(N-1,x+10);i++){
      const d=(i-u)*(i-u)+(j-v)*(j-v),at=field(i,j)
      if(d<100)work[at]=Math.max(work[at],value*smooth((100-d)/98))
    }
  }
}

// Skinning is an affine blend. Map an upward world offset through the
// inverse linear part, without changing the bind matrices or joint weights.
function up(part,i,amount) {
  const {p,si,sw,m}=part,M=m.skeleton.boneMatrices
  let a=0,b=0,c=0,d=0,e=0,f=0,g=0,h=0,k=0
  for(let j=i*4;j<i*4+4;j++){
    const w=sw[j],t=16*si[j]
    if(w===0)continue
    a+=w*M[t];b+=w*M[t+4];c+=w*M[t+8]
    d+=w*M[t+1];e+=w*M[t+5];f+=w*M[t+9]
    g+=w*M[t+2];h+=w*M[t+6];k+=w*M[t+10]
  }
  const x=c*h-b*k,y=a*k-c*g,z=b*g-a*h,det=d*x+e*y+f*z
  if(Math.abs(det)<.1)return
  p.array[3*i]+=x*amount/det
  p.array[3*i+1]+=y*amount/det
  p.array[3*i+2]+=z*amount/det
}

function peakAt(h,x,z){
  const a=Math.floor(x),b=Math.floor(z)
  if(a<0||b<0||a>=W-1||b>=W-1)return -10
  const k=b*W+a
  return Math.max(h[k],h[k+1],h[k+W],h[k+W+1])
}

// A kinetic contact constraint shared by both pleats and the lace.
// Deposit hand and sleeve pressure onto the upper envelope. The common
// footprint moves the two sheets together, while a separate per-vertex
// memory carries the restoring deformation with the cloth during release.
function pressCloth(figure,state,x0,z0,resting,weights,limitLap){
  const {parts,pressure,height,legs,dt,active}=state
  if(!weights&&!state.pressed)return
  pressure.fill(0)
  // A brushing sleeve applies a fraction of the load of a resting hand.
  // Transfer only compressive work where the trial hand meets material.
  // Translation of the support or motion of the other arm is irrelevant.
  if(weights)for(let j=0;j<2;j++){
    const onCloth=figure.motion.palmWeights?.[j]||0
    if(!weights[j]&&!onCloth)continue
    const supported=smooth((onCloth-.32)/.63)
    const load=supported+(1-supported)*.48*weights[j]
    for(const {sides,xyz,m} of state.arms)for(const i of sides[j]){
    const x=xyz[i],y=xyz[i+1],z=xyz[i+2]
    // Use the same continuous surface as the wrist. Taking the highest
    // grid corner here adds spurious pressure on steep kneeling folds.
    const depth=supportHeight(height,W,x,z)-y+(m.name.startsWith('skin') ? .0001 : .0012)
    if(depth<=0||depth>.050)continue
    const a=Math.round(x),b=Math.round(z)
    const amount=load*Math.min(.018,depth)*smooth((.05-depth)/.025)
    if(pressure[a+b*W]>=amount)continue
    // A concentrated fingertip load first compresses the loft. Once
    // that travel is taken up, tension spreads a deeper load farther.
    const radius=(.019+.026*smooth((amount-.010)/.008))*GRID
    const reach=Math.ceil(radius)
    for(let v=Math.max(0,b-reach);v<=Math.min(W-1,b+reach);v++)
      for(let u=Math.max(0,a-reach);u<=Math.min(W-1,a+reach);u++){
        const d=((u-a)**2+(v-b)**2)/(radius*radius),k=u+v*W
        if(d<1)pressure[k]=Math.max(pressure[k],amount*smooth((1-d)/.88))
      }
   }
  }
  const decay=dt>0?Math.exp(-dt*15):0,attack=dt>0?1-Math.exp(-dt/.037):1
  let max=0
  for(const part of parts){
    const {xyz,p,ids,uv,spans}=part
    const press=part.press??=new Float32Array(p.count)
    const unloaded=part.unloaded??=new Float32Array(p.count)
    for(const i of ids){
      if(uv[i*2+1]>=N)continue
      const x=xyz[i*3],y=xyz[i*3+1],z=xyz[i*3+2]
      const demand=supportHeight(pressure,W,x,z)
      const free=y-peakAt(legs,x,z)-.0055
      const front=smooth((p.getZ(i)+.016)/.060)*smooth((1.004-p.getY(i))/.045)
      const restY=1.04-uv[i*2+1]*CELL
      const slack=(.009+.020*smooth((.943-restY)/.152))*smooth((1.015-restY)/.067)
      const want=Math.min(demand,slack)*front,old=dt>0?press[i]:0
      unloaded[i]=y
      press[i]=Math.max(0,Math.min(free,old+(want-old)*(want>old?attack:1-decay)))
    }
    // Check long diagonals too, so force from a palm cannot press the
    // centre of a span through a knee below it.
    for(const [a,b,n] of spans){
      const left=a/3,right=b/3
      if(!press[left]&&!press[right])continue
      for(let j=1;j<n;j++){
        const t=j/n,s=1-t
        const h=peakAt(legs,s*xyz[a]+t*xyz[b],s*xyz[a+2]+t*xyz[b+2])
        const free=Math.max(0,s*xyz[a+1]+t*xyz[b+1]-h-.004)
        const demand=s*press[left]+t*press[right]
        if(demand>free){
          press[left]*=free/demand
          press[right]*=free/demand
        }
      }
    }
    for(const seam of part.seams){
      let shift=Infinity
      for(const i of seam)shift=Math.min(shift,press[i])
      for(const i of seam)press[i]=shift
    }
  }
  limitLap(parts)
  for(const part of parts){
    const {p,press,ids}=part
    if(!part.moved)part.before.set(p.array)
    for(const i of ids)if(press[i]>1e-5){
      up(part,i,-press[i])
      max=Math.max(max,press[i])
      part.moved=true
    }
    if(part.moved)p.needsUpdate=true
  }
  state.pressed=max
  figure.motion.lapCompression=max
  if(!max)return
  // The two tiers have different tessellations. Re-project displaced
  // faces before accepting the new support envelope under the wrists.
  foldedLayers(figure)
  height.fill(-10)
  for(const part of parts){
    updatePoints(part,x0,z0,active)
    raster(height,part)
  }
}

// The lining, leg, or upper tier can return part of the trial movement.
// Report and shade the actual indentation on the final skinned surface.
export function measureLap(figure,cloth){
  const state=cache.get(figure)
  if(!state?.pressed)return 0
  let result=0
  for(const {m,points} of cloth.parts){
    const part=state.parts.find(p=>p.m===m)
    if(!part?.press)continue
    const load=m.geometry.attributes.clothLoad
    for(const {i,p} of points){
      if(part.press[i]<=1e-5)continue
      const d=Math.min(part.press[i],part.unloaded[i]-p[1])
      if(d<=0)continue
      result=Math.max(result,d)
      if(load)load.array[i]=Math.max(load.array[i],d)
    }
    if(load)load.needsUpdate=true
  }
  return result
}

// Sample the lower weft in material order, excluding the narrow return
// inside each pleat. The mobile edge has more degrees of freedom than
// the supporting panel bones. Give the edge, its lining and its lace
// the same vertical displacement at a given material coordinate.
function bindWeft(parts,original){
  const skirt=parts.find(q=>q.m.name.replace(/_mesh$/,'')==='skirt')
  if(!skirt||skirt.m.geometry.index.count!==3*3902)return null
  const rest=part=>original.find(q=>q.attr===part.p)?.rest||part.p.array
  const ids=skirt.m.geometry.index.array,p=rest(skirt),chain=[]
  for(let k=0;k<85;k++){
    const key=3*(2372+10*85+2*k),i=ids[key+1],j=ids[key+2]
    const x=p[3*i],z=p[3*i+2]
    if(z<.040||(p[3*j]-x)*(z-.022)*1.45-(p[3*j+2]-z)*x<0)continue
    chain.push({i:3*i,x,z})
  }
  chain.sort((a,b)=>a.x-b.x)
  if(chain.length<9)return null
  for(const part of parts){
    const pos=rest(part)
    part.weft=[]
    for(const i of part.ids){
      const x=pos[3*i],z=pos[3*i+2],y=pos[3*i+1]
      if(z<=.04||y>=.905)continue
      const j=chain.findIndex(q=>q.x>=x)
      if(j<=0||chain[j].x<=chain[j-1].x)continue
      const a=chain[j-1],b=chain[j]
      const u=(x-a.x)/(b.x-a.x),fade=smooth((z-.04)/.077)*smooth((.905-y)/.15)
      part.weft.push({i,j,u,fade})
    }
  }
  return {chain,skirt}
}
function bendWeft(state,P,load){
  if(!state.weft||!load)return
  const dy=s=>P[s+'LowerLeg'].p[1]-P[s+'UpperLeg'].p[1]
  const force=load*smooth((Math.abs(dy('left')-dy('right'))-.067)/.22)
  if(!force)return
  const {chain,skirt}=state.weft,xyz=skirt.xyz
  const d=(a,b)=>Math.max(.001,Math.hypot((xyz[a.i]-xyz[b.i])/GRID,(xyz[a.i+2]-xyz[b.i+2])/GRID,a.y-b.y))
  for(const p of chain){
    p.base=p.y=xyz[p.i+1]
    const h=peakAt(state.legs,xyz[p.i],xyz[p.i+2])
    p.bottom=Math.max(-.007,Math.min(0,h+.0085-p.y))
    p.rate=force*smooth((p.z-.052)/.067)
    p.move=0
  }
  for(let pass=0;pass<4;pass++){
    for(let k=2;k<chain.length-2;k++){
      const l=chain[k-2],r=chain[k+2],p=chain[k]
      const a=d(l,p),b=d(p,r)
      const strain=(p.y-l.y)/a+(p.y-r.y)/b
      if(strain<=.18)continue
      const lever=p.y-(l.y*b+r.y*a)/(a+b)
      const impulse=p.rate*smooth((strain-.18)/.52)*.007*Math.tanh(lever/.024)
      p.move-=impulse
      chain[k-1].move-=.23*impulse
      chain[k+1].move-=.23*impulse
      l.move+=.46*impulse;r.move+=.46*impulse
    }
    for(const p of chain){
      const diff=p.y+p.move-p.base
      p.y=p.base+Math.max(p.bottom,Math.min(.012,diff))
      p.move=0
    }
  }
  for(const part of state.parts){
    for(const {i,j,u,fade} of part.weft){
      const a=chain[j-1],b=chain[j]
      const shift=fade*((1-u)*(a.y-a.base)+u*(b.y-b.base))
      if(Math.abs(shift)<1e-6)continue
      if(!part.moved){part.before.set(part.p.array);part.moved=true;part.p.needsUpdate=true}
      up(part,i,shift)
      part.xyz[i*3+1]+=shift
    }
  }
}

export function legContact(figure,dt,enabled) {
  let state=cache.get(figure)
  figure.motion.lapCompression=0
  if(!enabled||!(dt>0)||!figure.motion.palmLoad)figure.motion.supportElbows=null
  figure.motion.previousPalmWeights=dt>0?figure.motion.palmWeights:undefined
  figure.motion.palmWeights=[0,0]
  figure.motion.palmLoad=0
  if(!enabled||!(dt>0))figure.motion.palmTurns=null
  if(state)state.dt=dt
  const P=figure.placed
  const raised=Math.max(P.leftLowerLeg.p[1]-P.leftUpperLeg.p[1],P.rightLowerLeg.p[1]-P.rightUpperLeg.p[1])
  const load=smooth((raised+.275)/.10)
  const rear=Math.max(load,heelSupport(figure))
  if(!enabled||!rear){
    if(state){
      state.loaded=false
      state.lift.fill(0)
      if(state.pressed)for(const part of state.parts)part.press.fill(0)
      state.pressed=0
    }
    return
  }
  if(!state) {state=prepare(figure);cache.set(figure,state)}
  const {parts,obstacles,height,work,lift,active}=state
  const x0=P.hips.p[0]-.44,z0=P.hips.p[2]-.28
  height.fill(-10);work.fill(0)
  for(const ob of obstacles){
    ob.m.skeleton.update()
    updatePoints(ob,x0,z0,active)
    raster(height,ob)
  }
  state.loaded=true;state.legs.set(height);state.dt=dt
  let any=false
  for(const part of parts){
    part.m.skeleton.update()
    updatePoints(part,x0,z0,active)
  }
  bendWeft(state,P,load)
  for(const part of parts){
    const {ids,uv,xyz}=part
    for(const i of ids){
      const u=xyz[3*i],v=xyz[3*i+2]
      const a=Math.floor(u),b=Math.floor(v)
      if(a<0||b<0||a>=W-1||b>=W-1)continue
      const idx=b*W+a
      const h=Math.max(height[idx],height[idx+1],height[idx+W],height[idx+W+1])
      // The rear hem may rest on folded shoes when kneeling. Ignore the
      // pelvis and upper leg, which sit on the other side of this panel.
      if(uv[2*i+1]>=N && h>P.hips.p[1]-.032)continue
      // Longer triangles at the lower tier can span a curved kneecap.
      const margin=.0055+.0025*smooth((.9-part.p.array[3*i+1])/.06)
      const penetration=h+margin-xyz[3*i+1]
      if(penetration<=0||penetration>.037)continue
      const amount=Math.min(.021,penetration)*smooth((.037-penetration)/.016)
      pad(work,uv[2*i],uv[2*i+1],amount)
      any=true
    }
    for(const [a,b,n] of part.spans){
      let need=0
      for(let j=1;j<n;j++){
        const t=j/n,s=1-t
        const x=Math.floor(s*xyz[a]+t*xyz[b]),z=Math.floor(s*xyz[a+2]+t*xyz[b+2])
        if(x<0||z<0||x>=W-1||z>=W-1)continue
        const i=z*W+x
        const h=Math.max(height[i],height[i+1],height[i+W],height[i+W+1])
        const depth=h+.0055-(s*xyz[a+1]+t*xyz[b+1])
        if(depth>0&&depth<.037)need=Math.max(need,Math.min(.021,depth)*smooth((.037-depth)/.016))
      }
      if(need>0){
        pad(work,uv[2*a/3],uv[2*a/3+1],need)
        pad(work,uv[2*b/3],uv[2*b/3+1],need)
        any=true
      }
    }
  }
  // Enforce contact immediately but let the cloth settle on release.
  const decay=dt>0 ? Math.exp(-dt*27) : 0
  for(let i=0;i<lift.length;i++){
    lift[i]=Math.max(work[i],lift[i]*decay)
    if(lift[i]>1e-6)any=true
  }
  if(!any)return
  for(const part of parts) {
    const {ids,uv,p,before}=part
    if(!part.moved)before.set(p.array)
    for(const i of ids) {
      const x=uv[2*i],y=uv[2*i+1],u=Math.floor(x),v=Math.floor(y)
      if(u<0||v<0||u>=N-1||v>=2*N-1)continue
      const k=field(u,v),s=x-u,t=y-v
      const value=(1-t)*((1-s)*lift[k]+s*lift[k+1])+t*((1-s)*lift[k+N]+s*lift[k+N+1])
      if(value>1e-6) {
        const z=before[3*i+2]+.05
        const taper=y>=N ? smooth(-z/.027)*smooth((.855-before[3*i+1])/.055)
                         : smooth(z/.075)*smooth((1.004-before[3*i+1])/.045)
        up(part,i,value*(y>=N?rear:load)*taper)
      }
    }
    p.needsUpdate=true;part.moved=true
  }
}
