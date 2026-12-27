// Metres, world coordinates. The solved drape already includes gravity and
// the large swing that puts the cloth on the knees. Integrate the remaining
// motion in world space, with the drape as the elastic equilibrium.
import { add, sub, rotate, mul, undo, between } from './rules.js'
import {supportCurve} from './padField.js'
import { SheetSweep } from './continuous.js'

const H = 1 / 120
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x))
const length = (a,b) => Math.sqrt((a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2)
const smooth=t=>t<0?0:t>1?1:t*t*(3-2*t)
const zero = () => [0,0,0]
const copy = (a,b) => { a[0]=b[0]; a[1]=b[1]; a[2]=b[2] }

// Closest point on a material edge. Contacts interpolate the particle
// masses on the two ends. A hit between joints cannot slip through them.
function nearest(a,b,c) {
  const x=b[0]-a[0], y=b[1]-a[1], z=b[2]-a[2]
  return clamp(((c[0]-a[0])*x+(c[1]-a[1])*y+(c[2]-a[2])*z)/(x*x+y*y+z*z+1e-14),0,1)
}
function gap(a,b,c) {
  const u=nearest(a,b,c)
  return Math.sqrt((a[0]-c[0]+u*(b[0]-a[0]))**2+(a[1]-c[1]+u*(b[1]-a[1]))**2+(a[2]-c[2]+u*(b[2]-a[2]))**2)
}

import { acceleration } from './bodyField.js'
export class SkirtPhysics {
  constructor(rig) {
    this.rig=rig
    this.S=rig.json.skirt
    if (!this.S) return
    const panels=this.S.panels
    const rest=panels.flatMap(p=>p.at)
    this.x=rest.map(x=>x.slice())
    this.v=rest.map(zero)
    this.last=rest.map(zero)
    this.goal=rest.map(zero)
    this.raw=rest.map(zero)
    this.bend=new Float64Array(rest.length)
    this.sag=new Float64Array(rest.length)
    this.cover=rest.map((p,i)=>smooth((p[2]-.035)/.095))
    this.allowance=rest.map((p,i)=>length(p,rest[(i+4)%rest.length]))
    this.previous=rest.map(zero)
    this.equilibrium=rest.map(zero)
    this.lambda=rest.map(zero)
    this.mass=rest.map((_,i)=>[0,.35,.72,1][i%4])
    this.spheres=this.S.balls.map(b=>({
      bone:b.bone,offset:sub(b.at,rig.at[b.bone].pos),center:zero(),radius:b.r,
      external:b.kind==='arm',rest:b.at
    }))
    this.edges=[]
    const link=(i,j,compliance,contact)=>{
      const clear=contact ? this.spheres.map(s=>Math.min(s.radius+.009,gap(rest[i],rest[j],s.rest)-.0002)) : null
      this.edges.push({i,j,compliance,clear,lambda:0,goal:0})
    }
    for(let i=0;i<rest.length;i+=4){
      const j=(i+4)%rest.length
      for(let k=1;k<=3;k++){
        link(i+k-1,i+k,.000002,true) // warp
        link(i+k,j+k,.00007,true)    // weft
        link(i+k-1,j+k,.00045,false) // bias against shearing
        link(j+k-1,i+k,.00045,false)
        if(k>1) link(i+k-2,i+k,.0003,false) // bending
      }
    }
    // Opposite folds can touch. Exclude directly linked panels and retain
    // the small separations that were intentional in the rest pattern.
    this.self=[]
    for(let i=0;i<rest.length;i++) for(let j=i+1;j<rest.length;j++) {
      const panels=Math.abs((i>>2)-(j>>2))
      if(Math.min(panels,rest.length/4-panels)<=1||(!this.mass[i]&&!this.mass[j])) continue
      this.self.push([i,j,Math.min(.018,length(rest[i],rest[j])*.65)])
    }
    const faces=[]
    for(let i=0;i<rest.length;i+=4){
      const j=(i+4)%rest.length
      for(let k=0;k<3;k++)faces.push([i+k,j+k,i+k+1],[j+k,j+k+1,i+k+1])
    }
    this.sweep=new SheetSweep(faces,this.mass)
    this.before=rest.map(zero)
    this.reset()
  }

  reset() { this.ready=false; this.still=0; this.previousCaps=null;this.sweep.reset() }

  // The drape finds the minimum support angle of each panel in
  // isolation. On two knees a narrow unsupported strip cannot follow that
  // entire angle change. Weft tension spans the gap, transferring only
  // the upward component to the adjacent hinges. Keep slack for gravity.
  tension(placed,capsules){
    const {goal,bend,cover,allowance,sag:y}=this,N=goal.length
    const slope=s=>placed[s+'LowerLeg'].p[1]-placed[s+'UpperLeg'].p[1]
    const load=smooth((Math.max(slope('left'),slope('right'))+.236)/.216)
    if(!load)return
    // The portions outside the knee line carry their own weight. Bend
    // the unsupported length as an arc. Its horizontal reach decreases
    // as it hangs, rather than stretching the outer seam straight down.
    const supports=capsules.filter(c=>c.kind==='thigh')
    if(supports.length)for(let i=0;i<N;i++){
      if(i%4<2)continue
      const p=goal[i],o=goal[i-i%4]
      const span=i%4===2?.158:.262
      const lifted=load*smooth((p[1]-o[1]+span*.94)/(span*.78))
      if(!lifted)continue
      let s=Infinity,ux=0,uz=0
      for(const {a,b,r} of supports){
        const ax=b[0]-a[0],az=b[2]-a[2]
        const t=clamp(((p[0]-a[0])*ax+(p[2]-a[2])*az)/(ax*ax+az*az+1e-10),0,1)
        const x=p[0]-a[0]-ax*t,z=p[2]-a[2]-az*t
        const dist=Math.sqrt(x*x+z*z)
        if(dist-r>=s)continue
        s=dist-r;ux=x/(dist||1);uz=z/(dist||1)
      }
      s=Math.min(span*.55,s-.008)
      if(s<=0)continue
      const theta=lifted*Math.min(i%4===2?.43:1.10,s/.091)
      const inward=s*(1-Math.sin(theta)/theta)
      p[0]-=ux*inward;p[2]-=uz*inward
      p[1]-=s*(1-Math.cos(theta))/theta
    }
    for(let i=0;i<N;i++)y[i]=goal[i][1]
    bend.fill(0)
    for(let sweep=0;sweep<5;sweep++){
      for(let i=0;i<N;i++){
        if(!cover[i]||i%4<2)continue
        const l=(i+N-4)%N,r=(i+4)%N,a=goal[l],b=goal[r],p=goal[i]
        const u=length(a,p),v=length(b,p)
        const strain=(u+v)/(allowance[i]+allowance[l])
        const tension=load*cover[i]*smooth((strain-1.04)/.7)
        const chord=(a[1]*v+b[1]*u)/(u+v+1e-12)
        // A hanging span keeps a shallow catenary between the supports.
        // Its small-sag approximation grows quadratically with the span.
        const sag=.002+.255*(u+v)**2/Math.sqrt(Math.max(1,strain))
        const lift=chord-y[i]-sag
        bend[i]=.91*tension*clamp(lift,0,i%4===2?.022:.056)
      }
      for(let i=0;i<N;i++)goal[i][1]=y[i]+bend[i]
    }
    // A single raised thigh pulls on the panels to either side of
    // its support. A purely vertical projection makes a triangular peak:
    // limit the weft extension over a steep slope, allowing the gathered
    // edge its slack before transmitting load to the adjacent flounce.
    const pull=load*smooth((Math.abs(slope('left')-slope('right'))-.095)/.206)
    if(pull>0){
      for(let i=0;i<N;i++)y[i]=goal[i][1]
      for(let i=0;i<N;i++){
        if(!cover[i]||i%4<2)continue
        let need=0
        for(const j of [(i+N-4)%N,(i+4)%N]){
          const delta=y[j]-y[i]
          if(delta<=0)continue
          const span=allowance[j===(i+4)%N?i:j]
          const dx=goal[j][0]-goal[i][0],dz=goal[j][2]-goal[i][2]
          const extension=Math.sqrt(dx*dx+dz*dz+delta*delta)-1.09*span
          need=Math.max(need,extension*smooth((delta/span-.40)/.62))
        }
        const bound=i%4===2?.009:.019
        goal[i][1]+=pull*cover[i]*bound*Math.tanh(.36*need/bound)
      }
      // When a raised knee bears the hem, the two neighbouring folds
      // share the bend. A short high spot is supported, so relieve the
      // angle by lifting its two flanks rather than lowering the apex
      // into the knee. The outer free edge has more bend travel.
      bend.fill(0)
      for(let i=0;i<N;i++){
        if(!cover[i]||i%4<2)continue
        const l=(i+N-4)%N,r=(i+4)%N,a=goal[l],b=goal[r],p=goal[i]
        const u=length(a,p),v=length(b,p)
        const angle=(p[1]-a[1])/u+(p[1]-b[1])/v
        const demand=p[1]-(a[1]*v+b[1]*u)/(u+v)-.004
        if(angle<=.24||demand<=0)continue
        const limit=i%4===2?.009:.019
        const t=pull*cover[i]*smooth((angle-.24)/.68)*limit*Math.tanh(demand/limit)
        for(const j of [l,r]){
          const k=(2*N+2*j-i)%N
          bend[j]=Math.max(bend[j],t)
          bend[k]=Math.max(bend[k],.43*t)
        }
      }
      for(let i=0;i<N;i++)goal[i][1]+=bend[i]
    }
  }

  update(solution,placed,dt,capsules=[],strength=1) {
    if (!this.S) return solution
    const {rig,S,goal,previous,x,v}=this
    let motion=0
    for(let i=0;i<S.panels.length;i++){
      const {bones}=S.panels[i]
      for(let k=0;k<4;k++){
        const j=i*4+k
        const p=k===3?rig.tip(bones[2],placed):placed[bones[k]].p
        copy(this.raw[j],p)
        copy(goal[j],p)
      }
    }
    this.tension(placed,capsules)
    const pad=rig.drape?.support
    if(pad)supportCurve(pad,goal,placed.hips.p)
    for(let j=0;j<goal.length;j++)motion=Math.max(motion,length(previous[j],goal[j]))
    const instant=!this.ready || !(dt>0 && dt<=.5)
    this.ready=true
    for(const s of this.spheres){
      const b=placed[s.bone]
      copy(s.center,add(b.p,rotate(b.q,s.offset)))
    }
    // The initial solution has calibrated the free standing silhouette.
    // Increase clearance as the pelvis lowers and the skirt folds onto
    // the thighs. Keep active contacts while the hem has momentum.
    const high=placed[S.parent].p[1]
    this.loaded=clamp((rig.at[S.parent].pos[1]-high-.13)/.19,0,1)
    const handHeight=Math.min(placed.leftHand.p[1],placed.rightHand.p[1])
    this.armGain=clamp((high+.185-handHeight)/.045,0,1)
    const sweepCaps=capsules.filter(c=>['thigh','calf','foot','hand','arm'].includes(c.kind))
    const lastCaps=this.previousCaps
    const prior=lastCaps?.length===sweepCaps.length && sweepCaps.every((c,i)=>c.bone===lastCaps[i].bone && c.kind===lastCaps[i].kind)?lastCaps:null
    this.previousCaps=sweepCaps
    let travel=motion
    if(!instant&&prior)for(let i=0;i<sweepCaps.length;i++){
      const c=sweepCaps[i],p=prior[i]
      if(p)travel=Math.max(travel,length(p.a,c.a),length(p.b,c.b))
    }
    // Arm motion alone can wake a resting skirt.
    this.still=instant ? .9 : travel>1e-7 || this.frame ? 0 : this.still+dt
    const settle=instant||this.still>=.66
    const count=settle?1:clamp(Math.ceil(Math.max(dt/H,travel/.025)),1,60)
    this.sweep.reset()
    const h=settle?H:clamp(dt/count,.0002,.012)
    const carry=clamp(strength,0,1.4)
    const fade=clamp((this.still-.28)/.38,0,1)
    const dynamic=settle?0:(1-fade*fade*(3-2*fade))*carry
    let start=prior
    for(let s=1;s<=count;s++){
      const f=s/count
      const end=s===count||!prior?sweepCaps:sweepCaps.map((c,i)=>{
        const mix=(a,b)=>[a[0]+f*(b[0]-a[0]),a[1]+f*(b[1]-a[1]),a[2]+f*(b[2]-a[2])]
        return {bone:c.bone,kind:c.kind,r:c.r,a:mix(prior[i].a,c.a),b:mix(prior[i].b,c.b)}
      })
      this.caps=end.filter(c=>c.kind==='hand'||c.kind==='arm')
      for(let i=0;i<x.length;i++) {
        copy(this.before[i],x[i])
        const target=this.last[i]
        for(let k=0;k<3;k++){
          target[k]=previous[i][k]+(goal[i][k]-previous[i][k])*f
          if(settle||!this.mass[i]) {x[i][k]=target[k];v[i][k]=0}
        }
      }
      this.step(h,dynamic,settle,start,end)
      start=end
    }
    // Ease into the exact zero-velocity contact solution. A previously
    // pressed hem should not jump at the end of the settling interval.
    if(fade>0 && !settle && this.loaded>0){
      const y=this.equilibrium
      for(let i=0;i<x.length;i++) copy(y[i],goal[i])
      this.x=y
      this.step(H,0,true)
      this.x=x
      const f=fade*fade*(3-2*fade)
      for(let i=0;i<x.length;i++) for(let k=0;k<3;k++) x[i][k]+=f*(y[i][k]-x[i][k])
    }
    for(let i=0;i<x.length;i++) copy(previous[i],goal[i])

    if(pad)supportCurve(pad,x,placed.hips.p)
    // Keep each joint length exact and retain the twist selected by drape.
    // A pure swing around the local pivot also preserves skin bind matrices.
    for(let i=0;i<S.panels.length;i++){
      const names=S.panels[i].bones
      let parent=placed[S.parent].q, from=x[i*4]
      for(let k=0;k<3;k++){
        const j=4*i+k, name=names[k], axis=sub(this.raw[j+1],this.raw[j])
        const swing=between(axis,sub(x[j+1],from))
        const world=mul(swing,placed[name].q)
        solution.turn[name]=mul(undo(parent),world)
        from=add(from,rotate(swing,axis))
        parent=world
      }
    }
    return solution
  }

  step(h,strength,settle,start,end) {
    const {x,v,last,mass,lambda,edges}=this
    const invH2=1/(h*h)
    const damp=Math.exp(-h*10)
    for(let i=0;i<x.length;i++) if(mass[i]){
      const force=this.frame&&acceleration(this.frame,x[i],v[i],.51)
      for(let k=0;k<3;k++){
        lambda[i][k]=0
        if(settle) continue
        const p=x[i][k]
        if(force)v[i][k]+=force[k]*h*strength*mass[i]
        x[i][k]+=v[i][k]*damp*h
        v[i][k]=p
      }
    }
    for(const e of edges){e.goal=length(last[e.i],last[e.j]);e.lambda=0}
    for(let iter=0;iter<4;iter++){
      for(let i=0;i<x.length;i++) if(mass[i]){
        const m=mass[i], compliance=(.0002+.0019*m*m)*invH2
        for(let k=0;k<3;k++){
          const dl=(last[i][k]-x[i][k]-compliance*lambda[i][k])/(m+compliance)
          lambda[i][k]+=dl; x[i][k]+=m*dl
        }
      }
      for(const e of edges){
        const a=x[e.i], b=x[e.j], ma=mass[e.i], mb=mass[e.j]
        const d=length(a,b)+1e-12, alpha=e.compliance*invH2
        const dl=(e.goal-d-alpha*e.lambda)/(ma+mb+alpha)
        e.lambda+=dl
        for(let k=0;k<3;k++) {
          const u=(a[k]-b[k])*dl/d
          a[k]+=ma*u; b[k]-=mb*u
        }
      }
      if(iter===1||iter===3) this.contacts(strength)
      for(let i=0;i<x.length;i++) if(mass[i]){
        const p=x[i], q=last[i], d=length(p,q)
        const limit=(.021*this.loaded+.024*strength)*mass[i]
        if(d>limit) for(let k=0;k<3;k++) p[k]=q[k]+(p[k]-q[k])*limit/d
        p[1]=Math.max(p[1],Math.min(q[1],this.S.floor??0))
      }
    }
    if(!settle){
      this.sweep.solve(this.before,x,start,end)
      // The waistband is backed by the pelvis. A swept contact can be
      // much larger than an elastic substep, particularly when the sleeve
      // is allowed to reach a pleat. Limit inbound travel of the panel
      // hinges in the local cross-section after, not only before, CCD.
      // Fine compression remaining between the hinges and the body is
      // solved separately on the rendered mesh.
      const half=(x.length>>1)
      for(let i=0;i<x.length;i++)if(mass[i]){
        const p=x[i],q=last[i],o=last[(i+half)%x.length]
        const dx=q[0]-o[0],dy=q[1]-o[1],dz=q[2]-o[2]
        const norm=Math.sqrt(dx*dx+dy*dy+dz*dz)||1
        const travel=((q[0]-p[0])*dx+(q[1]-p[1])*dy+(q[2]-p[2])*dz)/norm
        const slack=i%4===1?.0005:i%4===2?.004:.016
        if(travel>slack){
          const t=(travel-slack)/norm
          p[0]+=dx*t;p[1]+=dy*t;p[2]+=dz*t
        }
        // A fitted facing resists shear as well as normal load. The
        // second ring has longer folds and the hem remains free.
        const drift=length(p,q)
        const travelLimit=i%4===1?.0017:i%4===2?.015:.035
        if(drift>travelLimit){
          const u=travelLimit/drift
          for(let k=0;k<3;k++)p[k]=q[k]+(p[k]-q[k])*u
        }
      }
    }
    if(!settle) for(let i=0;i<x.length;i++) if(mass[i]){
      for(let k=0;k<3;k++) v[i][k]=clamp((x[i][k]-v[i][k])/h,-1.45,1.45)
    }
  }

  contacts(strength) {
    const {mass,x,spheres,caps}=this
    // Local thickness projection before the continuous sheet solve.
    for(let n=0;n<this.self.length;n++) {
      const pair=this.self[n],i=pair[0],j=pair[1],gap=pair[2],a=x[i],b=x[j]
      const dx=a[0]-b[0]
      if(Math.abs(dx)>=gap)continue
      const dy=a[1]-b[1], dz=a[2]-b[2], d2=dx*dx+dy*dy+dz*dz
      if(d2>=gap*gap||d2<1e-14)continue
      const amount=(gap/Math.sqrt(d2)-1)/(mass[i]+mass[j])
      for(let k=0;k<3;k++){
        const correction=(a[k]-b[k])*amount
        a[k]+=mass[i]*correction;b[k]-=mass[j]*correction
      }
    }
    for(const e of this.edges) if(e.clear){
      const a=x[e.i],b=x[e.j],ma=mass[e.i],mb=mass[e.j]
      const xmin=Math.min(a[0],b[0]),xmax=Math.max(a[0],b[0])
      const ymin=Math.min(a[1],b[1]),ymax=Math.max(a[1],b[1])
      const zmin=Math.min(a[2],b[2]),zmax=Math.max(a[2],b[2])
      for(let j=0;j<spheres.length;j++){
        const c=spheres[j].center,r=e.clear[j]
        if(c[0]<xmin-r||c[0]>xmax+r||c[1]<ymin-r||c[1]>ymax+r||c[2]<zmin-r||c[2]>zmax+r) continue
        project(a,b,ma,mb,c,r,spheres[j].external ? .04*this.armGain*strength : .65)
      }
      for(const c of caps) {
        const r=c.r+.002
        if((c.a[1]>ymax+r&&c.b[1]>ymax+r)||(c.a[1]<ymin-r&&c.b[1]<ymin-r)) continue
        const u=nearest(c.a,c.b,b)
        const point=[c.a[0]+u*(c.b[0]-c.a[0]),c.a[1]+u*(c.b[1]-c.a[1]),c.a[2]+u*(c.b[2]-c.a[2])]
        if(c.kind==='hand'||this.loaded<.1) project(a,b,ma,mb,point,r,.06*this.armGain*strength)
      }
    }
  }
}

function project(a,b,ma,mb,c,r,gain) {
  const u=nearest(a,b,c), t=1-u
  const dx=a[0]*t+b[0]*u-c[0],dy=a[1]*t+b[1]*u-c[1],dz=a[2]*t+b[2]*u-c[2]
  const d2=dx*dx+dy*dy+dz*dz
  if(d2>=r*r||d2<1e-14) return
  const d=Math.sqrt(d2), delta=gain*(r-d)/(d*Math.max(.28,t*t*ma+u*u*mb))
  for(let k=0;k<3;k++){
    const correction=delta*(a[k]*t+b[k]*u-c[k])
    a[k]+=ma*t*correction; b[k]+=mb*u*correction
  }
}
