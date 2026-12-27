// Contact in the cloth's radial cross sections. Positive axial distance
// runs towards the elbow. Include the palm, thumb pad and the open wrist
// border in the obstacle without ever writing to the skin mesh.
import {add,mul,rotate,undo,dot,sub,cross,unit,slerp} from './rules.js'

const cache=new WeakMap()
const sides=['left','right']
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
function axis(rig,s){
  const origin=rig.at[s+'Hand'].pos
  const along=unit(sub(rig.at[s+'LowerArm'].pos,origin))
  const across=unit(cross(along,[0,0,1])), front=cross(across,along)
  return {origin,along,across,front}
}
// The low-resolution cuff has a single intermediate ring spanning its
// outer panel. Identify the two long edges on each line of the pattern,
// excluding the tiny edges of the turned hems at either end.
function bandSpans(ids,uv){
  const tracks=sides.map(()=>new Map())
  if(!uv)return
  for(const v of ids){
    const map=tracks[v.side],key=uv.getX(v.j)
    if(!map.has(key))map.set(key,[])
    map.get(key).push(v)
  }
  for(const track of tracks)for(const row of track.values()){
    row.sort((a,b)=>uv.getY(a.j)-uv.getY(b.j))
    for(let k=1;k+1<row.length;k++){
      const v=row[k],lo=row[k+1],hi=row[k-1]
      if(hi.t-v.t>.014&&v.t-lo.t>.014)v.span={hi:hi.i,lo:lo.i}
    }
  }
}
// A stretched panel resists folding into a sharp corner. Intersect the
// edge-to-edge chord with this material section and ease towards it only
// where it would expand the cloth. Inward travel can pinch the lining.
function tension(ids,p,frames){
  for(const {i,side,t,span} of ids){
    if(!span)continue
    const {origin}=frames[side],{axis,dir,hi,lo}=span
    const pos=j=>origin.map((x,k)=>p[j+k]-x)
    const a=pos(hi),b=pos(lo),c=pos(i),u=dot(a,axis),v=dot(b,axis)
    if(u-v<=.002)continue
    const k=Math.min(1,Math.max(0,(u-t)/(u-v)))
    const chord=dot(a,dir)*(1-k)+dot(b,dir)*k
    const delta=.72*smooth((u-v-.002)/.004)*Math.max(0,chord-dot(c,dir))
    for(let j=0;j<3;j++)p[i+j]+=delta*dir[j]
  }
}
function setup(figure){
  const frames=sides.map(s=>axis(figure.rig,s))
  const parts=[],probes=[[],[]]
  let hand
  figure.outfit.scene.traverse(m=>{
    if(!m.isSkinnedMesh)return
    const name=m.name.replace(/_mesh$/,'')
    if(!['jacket','skin','cuffs','sleeve_ends'].includes(name))return
    const skin=name==='skin', sleeve=name==='jacket', frill=name==='sleeve_ends'
    const g=m.geometry,{position:p,normal:n,skinIndex:I,skinWeight:W}=g.attributes
    const joints=sides.map(side=>m.skeleton.bones.findIndex(b=>b.name===side+'LowerArmTwist100'))
    if(joints.includes(-1))return
    const base=figure.clearance.parts.find(v=>v.attr===p)?.rest??p.array.slice()
    const ids=[]
    if(skin)hand=m
    for(let j=0;j<p.count;j++){
      const i=j*3, side=base[i]>0?0:1
      const {origin,along,across,front}=frames[side]
      if(skin){
        const d=Math.hypot(base[i]-origin[0],base[i+1]-origin[1],base[i+2]-origin[2])
        if(d<.077)probes[side].push(j)
        continue
      }
      const q=[base[i]-origin[0],base[i+1]-origin[1],base[i+2]-origin[2]]
      const t=dot(q,along)
      if(sleeve&&(t>.108||Math.abs(base[i])<.11))continue

      ids.push({i,j,side,t,x:dot(q,across),z:dot(q,front)})
    }
    if(!skin&&!sleeve&&!frill)bandSpans(ids,g.attributes.uv)
    if(!skin)parts.push({g,p,n,I,W,ids,sleeve,frill,joints,si:I.array.slice(),sw:W.array.slice(),sn:n.array.slice()})
  })
  const cuff=parts.find(p=>!p.sleeve&&!p.frill)
  const sleeve=parts.find(p=>p.sleeve)
  if(cuff && sleeve){
    // Sample the inside of the cuff at its 24 stations, in winding order.
    const rings=sides.map((_,side)=>cuff.ids.filter(v=>v.side===side).slice(0,50).filter((v,i,a)=>v.t>.034&&a.findIndex(q=>q.x===v.x&&q.z===v.z)===i))
    for(const v of sleeve.ids){
      const ring=rings[v.side], center=v.side?-.005:.005
      const x=v.x-center,z=v.z+.002
      for(let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length]
        const ax=a.x-center,az=a.z+.002,bx=b.x-center,bz=b.z+.002
        const u=z*ax-x*az,h=x*bz-z*bx
        if(u*h<0 || ax*x+az*z<0)continue
        const k=u/(u+h)
        v.contact={x:a.x+k*(b.x-a.x),z:a.z+k*(b.z-a.z),t:a.t+k*(b.t-a.t),a:a.i}
        break
      }
    }
  }
  return {parts,frames,active:false,cuff,probes,hand,vec:hand.position.clone()}
}
function bind(part,on){
  const {ids,I,W,joints,si,sw}=part
  for(const {side,j,t} of ids){
    const i=4*j
    if(on&&part.sleeve) {
      const k=smooth((.102-t)/.050)
      let target=i
      for(let j=i;j<i+4;j++){
        if(si[j]===joints[side]){target=j;break}
        if(sw[j]<sw[target])target=j
      }

      for(let j=i;j<i+4;j++){
        const value=sw[j]*(1-k)
        W.array[j]=j===target?value+k:value
      }
      I.array[target]=joints[side]
    }else if(on){
      I.array[i]=joints[side]
      W.array[i]=1
      W.array.fill(0,i+1,i+4)
    }else{
      I.array.set(si.subarray(i,i+4),i)
      W.array.set(sw.subarray(i,i+4),i)
    }
  }
  I.needsUpdate=W.needsUpdate=true
}

const identity=[0,0,0,1]
function section(state,w,id){
  const side=sides[id],wrist=w[side+'Hand'],arm=w[side+'LowerArmTwist100']
  const {hand,vec,probes}=state
  const q=mul(undo(arm.q),wrist.q),inv=undo(wrist.q)
  const samples=new Float32Array(probes[id].length*3)
  let k=0
  for(const j of probes[id]){
    hand.getVertexPosition(j,vec).applyMatrix4(hand.matrixWorld)
    const p=rotate(inv,[vec.x-wrist.p[0],vec.y-wrist.p[1],vec.z-wrist.p[2]])
    samples[k++]=p[0];samples[k++]=p[1];samples[k++]=p[2]
  }
  return {q,samples,fromHand:undo(q)}
}
// Upper bound the skin surface in a radial direction within a section.
 // The flat central zone covers the cloth edge between neighbouring samples.
 // A tapered shoulder avoids reacting to distant knuckles or fingertips.
function support(samples,dir,axis,t){
  let r=0
  for(let i=0;i<samples.length;i+=3){
    const x=samples[i],y=samples[i+1],z=samples[i+2]
    const d=Math.abs(x*axis[0]+y*axis[1]+z*axis[2]-t)
    if(d>.027)continue
    r=Math.max(r,x*dir[0]+y*dir[1]+z*dir[2]-1.1*Math.max(0,d-.004))
  }
  return r
}

export function cuffContact(figure,enabled){
  let state=cache.get(figure)
  if(!state&&!enabled)return
  if(!state){state=setup(figure);cache.set(figure,state)}
  if(!enabled&&!state.active)return
  const hand=enabled && sides.map((s,j)=>section(state,figure.placed,j))
  for(const part of state.parts){
    const {p,g,n,ids,sleeve,frill,sn}=part
    if(state.active!==enabled)bind(part,enabled)
    if(!enabled){
      if(!sleeve&&!frill){n.array.set(sn);n.needsUpdate=true}
      continue
    }
    for(const {i,side,t,span,contact:rim} of ids){
      const {origin,along,across,front}=state.frames[side]
      const {q,samples,fromHand}=hand[side],sign=side?-1:1
      const raw=[p.array[i]-origin[0],p.array[i+1]-origin[1],p.array[i+2]-origin[2]]
      let a=dot(raw,along),u=dot(raw,across),v=dot(raw,front),rotation=identity
      if(sleeve){
        if(!rim||t>.058)continue
        const w=smooth((.058-t)/.013)
        const inset=.91-.17*smooth((.045-t)/.019)
        u+=w*(.005*sign+(rim.x-.005*sign)*inset-u)
        v+=w*(-.002+(rim.z+.002)*inset-v)
      }else{
        // Preserve every authored axial station. The band bends from the
        // forearm onto the palm, the free frill follows the hand. Alter
        // radius only, never retract either piece towards the elbow.
        a=t
        const weight=Math.min(1,Math.max(0,(.033-a)/.066))
        rotation=weight===1?q:slerp(identity,q,weight)
        if(weight) {
          const r=Math.hypot(u,v)||1
          // The outside of a folded hem needs its own clearance, or it
          // can collapse onto the lining as the wrist presses against it.
          const rimThickness=frill
            ? (t<-.034?0:t<-.033?.0025:t<-.027?.004:t<-.024?0:.002)
            : (t<-.0108?.002:t<-.010?0:t<-.009?.004:0)
          const margin=(frill?.004:.006)+rimThickness
          const plane=mul(fromHand,rotation)
          const radial=across.map((x,k)=>(x*u+front[k]*v)/r)
          const dir=rotate(plane,radial)
          if(span){
            span.axis=rotate(rotation,along)
            span.dir=rotate(rotation,radial)
          }
          const stop=support(samples,dir,rotate(plane,along),a)+margin
          let target=Math.max(r,stop)
          const press=figure.motion.wristLoad?.[sides[side]]
          if(press?.weight){
            // The ruffle yields more readily than its woven band. Keep
            // every axial sample and the radial stop against the hand.
            const force=press.weight*smooth((-dot(dir,press.out)-.15)/.71)
            target=Math.max(target-force*(frill?.006:.002),
              stop-force*(frill?.0031:.001))
          }
          if(target!==r){u*=target/r;v*=target/r}
        }
      }
      const pos=[0,1,2].map(k=>a*along[k]+u*across[k]+v*front[k])
      p.array.set(add(origin,rotation===identity?pos:rotate(rotation,pos)),i)
    }
    if(!frill&&!sleeve)tension(ids,p.array,state.frames)
    p.needsUpdate=true
    if(!sleeve)g.computeVertexNormals()
  }
  state.active=enabled
}
