// A knife pleat reverses the circumferential direction for a narrow return.
// The two panels on either side can cross when a bent knee narrows that
// return. Preserve which lip was outside, using the actual rendered triangles.
import { layers, depth, setPlane, belowPlane } from './layers.js'
const cache=new WeakMap()
function prepare(figure) {
  const m=figure.outfit.scene.children.find(o=>o.isSkinnedMesh&&o.name.replace(/_mesh$/,'')==='skirt')
  if(!m||m.geometry.index.count!==3902*3)return null
  const g=m.geometry,{position,skinIndex,skinWeight}=g.attributes
  const rest=figure.clearance.parts.find(p=>p.attr===position).rest
  const ids=g.index.array, all=[], points=[],folds=[]
  for(const [lo,hi,start,cols] of [[616,2091,896,82],[2091,3717,2372,85]]){
    const weld=new Map()
    for(let i=lo;i<hi;i++){
      const j=3*i,x=rest[j],y=rest[j+1],z=rest[j+2],key=x+','+y+','+z
      let v=weld.get(key)
      if(!v){
        const d=Math.hypot(x,1.45*(z-.022))
        v={i,ids:[],x,y,z,ux:x/d,uz:1.45*(z-.022)/d,xyz:[0,0,0],n:[0,0,0],shift:0,prev:0}
        weld.set(key,v)
      }
      v.ids.push(j);all[i]=v
    }
    const face=(row,col,t)=>{
      const o=3*(start+2*(row*cols+(col+cols)%cols)+t)
      return [all[ids[o]],all[ids[o+1]],all[ids[o+2]]]
    }
    for(let k=0;k<cols;k++){
      const [,b,c]=face(4,k,0),x=c.x-b.x,z=c.z-b.z
      if(x*b.uz-z*b.ux>=0)continue
      const side=x*b.ux+z*b.uz>0?1:-1
      for(let row=0;row<6;row++){
        const outer=[face(row,k+side,0),face(row,k+side,1)]
        const lips=[...new Set([...outer.flat()])]
        const pairs=[]
        const bridge=[face(row,k,0),face(row,k,1)]
        // The zig-zag cut of the lower hem can put different rows at the
        // same height on opposite sides of a return. Pair by material
        // height, leaving a small allowance for shear across the fold.
        const add=(a,b,margin)=>{
          if(a.some(v=>b.includes(v)))return
          const gap=(p,q)=>Math.min(p[0].y,p[1].y,p[2].y)-Math.max(q[0].y,q[1].y,q[2].y)
          if(gap(a,b)>.004||gap(b,a)>.004)return
          pairs.push({a,b,margin})
        }
        for(let r=0;r<6;r++)for(let i=0;i<2;i++){
          const inner=face(r,k-side,i),back=face(r,k,i)
          for(const a of outer){
            add(a,inner,.00050)
            add(a,back,.00025)
          }
          for(const a of bridge)add(a,inner,.00075)
        }
        folds.push({pairs,lips})
        for(const p of [...lips,...face(row,k-side,0),...face(row,k-side,1)])if(!p.used){p.used=true;points.push(p)}
      }
    }
  }
  return {m,points,folds,position,si:skinIndex.array,sw:skinWeight.array,
    topPoints:points.filter(p=>p.i<2091),topFolds:folds.filter(f=>f.lips[0].i<2091)}
}
function project(s,v){
  const {i,xyz,n,ux,uz}=v,{si,sw}=s,M=s.m.skeleton.boneMatrices,p=s.position.array
  const x=p[i*3],y=p[i*3+1],z=p[i*3+2]
  let X=0,Y=0,Z=0,a=0,b=0,c=0
  for(let k=i*4;k<i*4+4;k++){
    const r=16*si[k],w=sw[k]
    if(!w)continue
    X+=w*(M[r]*x+M[r+4]*y+M[r+8]*z+M[r+12])
    Y+=w*(M[r+1]*x+M[r+5]*y+M[r+9]*z+M[r+13])
    Z+=w*(M[r+2]*x+M[r+6]*y+M[r+10]*z+M[r+14])
    a+=w*(M[r]*ux+M[r+8]*uz)
    b+=w*(M[r+1]*ux+M[r+9]*uz)
    c+=w*(M[r+2]*ux+M[r+10]*uz)
  }
  const t=v.scale=1/Math.max(.25,Math.sqrt(a*a+b*b+c*c))
  xyz[0]=X;xyz[1]=Y;xyz[2]=Z;n[0]=a*t;n[1]=b*t;n[2]=c*t
  v.shift=0;v.step=0
}
export function foldedLayers(figure,dt=0,closing=false){
  pleats(figure,dt,null,closing)
  const upper=layers(figure,dt,closing)
  if(upper)pleats(figure,0,upper)
}
export function pleats(figure,dt=0,upper=null,closing=false){
  if(!cache.has(figure))cache.set(figure,prepare(figure))
  const s=cache.get(figure)
  if(!s)return
  const points=upper?s.topPoints:s.points,folds=upper?s.topFolds:s.folds
  if(!upper){
    s.m.skeleton.update()
    for(const p of points)project(s,p)
  }else{
    // The lower flounce may have pushed one lip out more than the
    // other. Reuse the skinned frames and only revisit loaded cells.
    for(const p of points){
      const v=upper[p.i]
      p.loaded=v.moved
      for(let k=0;k<3;k++)p.xyz[k]=v.xyz[k]
      p.shift=0;p.step=0
    }
  }
  const fade=dt>0?Math.exp(-40*dt):0
  for(let pass=0;pass<3;pass++){
    for(const {pairs,lips} of folds){
      let amount=0
      for(const {a,b,margin} of pairs){
        if(upper&&!(a[0].loaded||a[1].loaded||a[2].loaded||b[0].loaded||b[1].loaded||b[2].loaded))continue
        if(setPlane(a,a[0].n,amount-margin-1e-8)&&belowPlane(b))continue
        // After a fold has changed direction, a distant return can lie
        // wholly above the lip in this local chart. Re-applying that
        // one-sided gap on every lining pass stretches the same pleat.
        // Reclose only pairs whose physical thickness still overlaps.
        const d=depth(a,b,a[0].n,margin)
        if(d>amount&&(!closing||depth(b,a,a[0].n,margin+.0001)>0))amount=d
      }
      if(amount>0)for(const p of lips)p.step=Math.max(p.step,amount)
    }
    let active=false
    for(const p of points){
      const step=Math.min(.005-p.shift,Math.max(p.step,pass?0:p.prev*fade))
      if(step>1e-6){
        p.shift+=step
        p.loaded=1
        for(let k=0;k<3;k++)p.xyz[k]+=step*p.n[k]
        active=true
      }
      p.step=0
    }
    if(!active)break
  }
  let changed=0,delta=0
  for(const p of points) {
    if(!upper)p.prev=closing?Math.min(.005,p.prev+p.shift):p.shift
    if(!p.shift)continue
    if(upper)for(let k=0;k<3;k++)upper[p.i].xyz[k]=p.xyz[k]
    const amount=p.shift*p.scale
    for(const k of p.ids){
      s.position.array[k]+=p.ux*amount
      s.position.array[k+2]+=p.uz*amount
    }
    changed++
    delta=Math.max(delta,amount)
  }
  if(changed)s.position.needsUpdate=true
  if(closing)figure.motion.pleats.backed={changed,mm:delta*1000}
  else if(upper)figure.motion.pleats.reloaded={changed,mm:delta*1000}
  else figure.motion.pleats={changed,mm:delta*1000}
  return changed
}
