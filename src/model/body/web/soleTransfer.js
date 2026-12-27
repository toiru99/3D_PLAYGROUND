import { bindSoles,stanceFoot,toeRoll } from './crossStep.js'
import {rotate,mul,sub,add,around,undo,cross,unit,blend} from './rules.js'
// In a deep fold both shoes start almost upside down. Treating the
// ankle centres as floor anchors drags the toes forward as the shoes turn.
// The stance solve is local to a transition. It never edits a gallery
// pose or a recorded sample and the answer is independent of seek order.
const d=Math.PI/180,sides=['left','right'],soleCache=new WeakMap()
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const smooth=(x,a,b)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
const lerp=(x,y,t)=>x+(y-x)*t
const {sin,cos,hypot,atan2}=Math
const I=[0,0,0,1]
// A pose is authored around the pelvis. With both shins resting on the
// ground it is the tibias that stay put. Use the midpoint of the load
// patch as the longitudinal origin, retaining any authored root travel.
// The offset is solved from bone geometry, including on a seek or cut.
export function shinAnchor(rig,p){
  if(Number.isFinite(p.floorTrack))return p.floorTrack
  if(!p.clothContact||!soleCache.has(rig.json.shoes)||(p.hips?.[1]??0)>-.25)return 0
  const rest=rig.rest,b=p.bones||{},root=b.hips||I
  let load=1,z=0
  for(const side of sides){
    const hip=rotate(root,rest[side+'UpperLeg'])
    const thigh=mul(root,b[side+'UpperLeg']||I)
    const leg=mul(thigh,b[side+'LowerLeg']||I)
    const k=add(hip,rotate(thigh,rest[side+'LowerLeg']))
    const shin=rotate(leg,rest[side+'Foot'])
    const h=rest.hips[1]+p.hips[1]+k[1]
    load=Math.min(load,smooth(h,.23,.16)*smooth(Math.abs(shin[1]),.104,.032)*smooth(-shin[2],.195,.303))
    z+=.5*(k[2]+.5*shin[2])
  }
  return -z*load
}
export function loadPose(rig,pose){
  const shift=floorAnchor(rig,pose)
  if(!shift)return pose
  return {...pose,hips:add(pose.hips??[0,0,0],[0,0,shift]),floorTrack:0}
}
// Both ankles turn together when rising onto the toes. Register the
// pelvis against the rolled sole, keeping any authored horizontal travel.
// A walk, a staggered stance and a free edit have no such shared origin.
export function heelRoll(rig,p){
  const radius=soleCache.get(rig.json.shoes)
  if(!radius||!p.senseGround||!p.clothContact||(p.hips?.[1]||0)<-.08)return null
  const b=p.bones||{},root=b.hips||I,rest=rig.rest
  let travel=0,first
  for(const s of sides){
    const hip=add(rest.hips,rotate(root,rest[s+'UpperLeg']))
    const q=mul(root,b[s+'UpperLeg']||I),r=mul(q,b[s+'LowerLeg']||I)
    const ankle=add(add(hip,rotate(q,rest[s+'LowerLeg'])),rotate(r,rest[s+'Foot']))
    const ref=rig.at[s+'Foot'].pos
    if(hypot(ankle[0]-ref[0],ankle[2]-ref[2])>.004)return null
    const base=rig.json.shoes[s+'Foot'].turn
    const angle=o=>{const v=rotate(o,[0,1,0]);return atan2(v[2],v[1])}
    const pitch=angle(mul(mul(r,b[s+'Foot']||I),base))
    if(first!==undefined&&Math.abs(first-pitch)>.019)return null
    first=pitch
    travel+=.5*(radius(pitch)[2]-radius(angle(base))[2])
  }
  return Math.abs(travel)<.0001?0:travel
}
export function floorAnchor(rig,p){
  if(Number.isFinite(p.floorTrack))return p.floorTrack
  return heelRoll(rig,p)||shinAnchor(rig,p)
}
// Toe and heel support of the mirrored pair in the sagittal plane.
// At pitch t, the velocity constraint at the lowest material point is
// dz/dt = h(t). Its integral gives the distance rolled by the ankle.
// The final height constraint still uses both complete skinned legs.
export function bindFootprint(figure){
  const o=figure.rig.at.leftFoot.pos
  const m=figure.outfit.scene.children.find(o=>/^shoes(_mesh)?$/.test(o.name))
  if(!m)return
  bindSoles(figure,m)
  const p=m.geometry.attributes.position
  let ankle=.025
  for(const part of figure.outfit.scene.children){
    if(!/^(leg_lace|leg_ribbons)(_mesh)?$/.test(part.name))continue
    const a=part.geometry.attributes.position
    for(let i=0;i<a.count;i++)if(a.getX(i)>0&&Math.abs(a.getY(i)-o[1])<.005)
      ankle=Math.max(ankle,hypot(a.getX(i)-o[0],a.getZ(i)-o[2]))
  }
  const grid=[]
  for(let k=-130;k<=220;k++){
    const s=sin(k*d),c=cos(k*d)
    let y=0
    for(let i=0;i<p.count;i++)if(p.getX(i)>0)y=Math.max(y,(p.getZ(i)-o[2])*s-(p.getY(i)-o[1])*c)
    grid.push({y})
  }
  for(let i=0;i<grid.length;i++){
    const lo=Math.max(0,i-4),hi=Math.min(grid.length-1,i+4)
    grid[i].slope=(grid[hi].y-grid[lo].y)/((hi-lo)*d)
    grid[i].travel=i?grid[i-1].travel+d*(grid[i].y+grid[i-1].y)*.5:0
  }
  const foot=t=>{
    const x=clamp(t/d+130,0,grid.length-1.00001),i=x|0,u=x-i,a=grid[i],b=grid[i+1]
    return [lerp(a.y,b.y,u),lerp(a.slope,b.slope,u),lerp(a.travel,b.travel,u)]
  }
  // A shoe cannot roll further once the ankle trim reaches the floor.
  foot.limit=90*d
  while(foot.limit<Math.PI-d&&foot(foot.limit+d)[0]>ankle)foot.limit+=d
  // Joints uses a lighter copy of the rig for path planning. Its shoe
  // definition is shared with the dressed figure.
  soleCache.set(figure.rig.json.shoes,foot)
}
function limb(w,p,s){
  const [hip,knee,ankle]=w.limb(p,s)
  const [,y,z]=sub(knee.p,hip.p),[,h,k]=sub(ankle.p,knee.p)
  const up=rotate(mul(ankle.q,w.rig.json.shoes[s+'Foot'].turn),[0,1,0])
  const a=atan2(-z,-y),b=atan2(-k,-h),theta=atan2(up[2],up[1])
  return {A:hypot(y,z),B:hypot(h,k),a,b,theta,z:ankle.p[2],x:ankle.p[0],hip:hip.p,knee,ankle}
}
// With the ankles crossed in front of the pelvis and both shins down
// behind it at the other end there is no common rolling support. Resolve
// the two transfers on opposite sides of a brief double-support phase.
// The joint positions come from leg length, sole height and ankle limits.
export function foldSupport(w,a,b){
  if(!soleCache.has(w.rig.json.shoes)||!(a.clothContact||b.clothContact))return
  if(![a,b].every(p=>{const k=w.kind(p);return k.left===1&&k.right===1}))return
  const shins=[a,b].map(p=>shinAnchor(w.rig,p))
  if(!!shins[0]===!!shins[1])return
  const folded=shins[0]?b:a
  const [l,r]=sides.map(s=>w.limb(folded,s))
  if(l[2].p[0]>=r[2].p[0]-.07||Math.max(l[0].p[1],r[0].p[1])>=.32)return
  const mid=blend(a,b,.5,w.rig.arm)
  mid.clothContact=true
  mid.bones.hips=I
  const basis=w.limb({},'left')[0].p
  mid.hips[1]=.76*w.long-basis[1]
  // Bring the ankles as close to the projection of the hips as
  // dorsiflexion allows, leaving the toes in full ground contact.
  for(const s of sides){
    const [hip,,foot]=w.limb({},s)
    for(const n of ['UpperLeg','LowerLeg','Foot','Toes'])mid.bones[s+n]=I
    const height=foot.p[1]
    const width=hip.p[0]*1.34
    let near=.1*w.long,far=.42*w.long
    for(let i=0;i<10;i++){
      const z=.5*(near+far),goal=add([width,height,z],[mid.hips[0],0,mid.hips[2]])
      w.reach(mid,s,goal,foot.q)
      if(w.joints.read(mid,s+'Foot')[0]<w.ankle[0]+1.4)near=z
      else far=z
    }
  }
  // Balance the trunk over the front of the load patch.
  const span=w.limb(mid,'left')[2].p[2]-mid.hips[2]
  const tilt=clamp(atan2(span,.38)/d,10,30)
  for(const [key,amt] of [['spine',.48],['chest',.32],['upperChest',.20],['neck',-.3],['head',-.16]]){
    const q=w.joints.read(mid,key)
    q[0]=clamp(tilt*amt,...w.rig.json.limits[key].x)
    w.joints.write(mid,key,q)
  }
  return mid
}
// A seated rise cannot translate the only loaded shoe while the other
// foot is lifted. Find double support with both knees still yielding.
// This also gives a crossed stance room to turn the toes inward or rise
// onto their tips after the legs have cleared one another.
export function riseSupport(w,a,b){
  if(!soleCache.has(w.rig.json.shoes)||!(a.clothContact||b.clothContact))return
  const height=p=>w.rig.rest.hips[1]+(p.hips?.[1]||0)
  const [low,high]=height(a)<height(b)?[a,b]:[b,a]
  if(height(high)<.69)return
  // An airborne leg needs an already planted opposite shoe. When its
  // next support is a stride away, complete that step before unloading.
  let rebuild=false
  if(height(low)>.55){
    const pair=[a,b].find(p=>sides.every(s=>w.kind(p)[s]===2))
    if(!pair)return
    const other=pair===a?b:a
    if(sides.every(s=>w.kind(other)[s]===2))return
    for(const s of sides){
      const from=w.limb(pair,s)[2],to=w.limb(other,s)[2]
      const [x,,z]=sub(from.p,to.p)
      const heading=q=>{const [x,,z]=rotate(q,[0,0,1]);return atan2(x,z)}
      if(w.kind(other)[s]===2&&(hypot(x,z)>.14||Math.abs(heading(from.q)-heading(to.q))>.36))rebuild=true
    }
    if(!rebuild)return
  }
  const A=w.kind(low),B=w.kind(high)
  if(!rebuild&&(!A.left||!A.right))return
  const step=sides.map(s=>w.limb(high,s)[2])
  const crossed=w.limb(low,'left')[2].p[0]<w.limb(low,'right')[2].p[0]-.07
  const soles=A.left===2&&A.right===2
  const both=B.left===2&&B.right===2
  const sideways=step.some(l=>Math.abs(l.p[0])>.36)
  const highSwing=step.some(l=>l.p[1]>.30||l.p[2]<-.315)
  const toe=step.every(l=>l.p[1]>.19)
  const inward=w.joints.read(high,'leftUpperLeg')[1]<-24&&w.joints.read(high,'rightUpperLeg')[1]>24
  const stretch=Math.abs(step[0].p[2]-step[1].p[2])>.43
  if(!rebuild&&!((!B.left&&!B.right)||sideways||crossed&&(!both&&highSwing||toe||inward)||soles&&(!both||toe||inward||stretch)))return
  const mid=blend(low,high,.5,w.rig.arm)
  mid.clothContact=mid.doubleSupport=mid.senseGround=true
  mid.bones.hips=I
  const planted=!both?sides.find(s=>B[s]===2):null
  const advance=planted?sub(w.limb(high,planted)[2].p,w.limb({},planted)[2].p):[0,0,0]
  const offset=[advance[0],0,advance[2]]
  mid.hips=add(offset,[0,-.024,0])
  for(const s of sides){
    for(const n of ['UpperLeg','LowerLeg','Foot','Toes'])mid.bones[s+n]=I
    const foot=w.limb({},s)[2]
    w.reach(mid,s,add(foot.p,offset),foot.q)
  }
  return mid
}
// Both ends must be supported. An airborne gesture, a walk cycle or
// an edit in free space has no planted target to which to transfer load.
export function planTransfer(w,plan,a,b){
  if(!soleCache.has(w.rig.json.shoes)||!(a.clothContact||b.clothContact))return
  const A=w.kind(a),B=w.kind(b)
  const folded=k=>k.left===1&&k.right===1
  const grounded=k=>k.left===2||k.right===2
  if(folded(A)&&folded(B)){
    const x=shinAnchor(w.rig,a),y=shinAnchor(w.rig,b)
    if(x&&y){
      plan.onShins=true
      plan.T=Math.max(plan.T,430+1250*Math.abs(x-y))
    }
    return
  }
  const fwd=folded(A)&&grounded(B),rev=folded(B)&&grounded(A)
  if(!fwd&&!rev)return
  const x=fwd?a:b,y=fwd?b:a
  const low=sides.map(s=>limb(w,x,s)),high=sides.map(s=>limb(w,y,s))
  if(!low.every(u=>u.theta>2&&u.hip[1]<.54))return
  const foldedEnd=high.every(u=>u.hip[1]>.26&&u.hip[1]<.61&&u.theta<1.15&&u.theta>0)
  if(!foldedEnd&&!high.every(u=>u.hip[1]>.68))return
  const support=w.kind(y)
  const score=high.map((r,j)=>support[sides[j]]===2?r.z:-Infinity)
  const lead=score[1]>=score[0]?1:0
  const swivel=sides.map(s=>smooth(Math.abs(w.joints.read(y,s+'UpperLeg')[1]),15,28))
  plan.transfer={low,high,lead,rev,track:shinAnchor(w.rig,x),endTrack:heelRoll(w.rig,y)||0,foldedEnd,swivel}
  // Budget a step for each support. A long free swing may need more
  // time, especially when the departing foot ends above the knee.
  const j=1-lead,turn=Math.abs(low[j].theta-high[j].theta)/d
  plan.T=Math.max(plan.T,foldedEnd?1420:1120+clamp((turn-146)*5,0,380))
}

// Y is the hip height required for contact. Z subtracts the distance
// rolled so a stationary sole is a constant target. J and K are their
// derivatives with respect to hip, knee and ankle flexion.
function project(leg,du,dk,df,radius){
  const {A,B}=leg,a=leg.a+du,b=leg.b+du+dk,g=leg.theta+du+dk+df
  const [heel,slope,roll]=radius(g)
  const x=-A*sin(a),z=-B*sin(b),h=A*cos(a),y=B*cos(b)
  return {Y:h+y+heel,Z:leg.hip[2]+x+z-roll,g,J:[x+z+slope,z+slope,slope],K:[-h-y-heel,-y-heel,-heel]}
}
// Select the reachable branch of the two-link inverse solve. Penalise
// travelling beyond each limit and unwinding to an inverted ankle.
function solve(leg,lo,hi,goY,goZ,radius,theta){
  const test=g=>{
    const [h,,r]=radius(g)
    const x=goZ+r-leg.hip[2],y=goY-h,{A,B}=leg
    const k=Math.acos(clamp((x*x+y*y-A*A-B*B)/(2*A*B),-1,1))
    const a=atan2(-x,y)-atan2(B*sin(k),A+B*cos(k))
    const u=a-leg.a,v=k-leg.b+leg.a,z=g-leg.theta-u-v
    const angle=[u,v,z],limited=angle.map((s,i)=>clamp(s,lo[i],hi[i]))
    let score=(g-theta)**2*3+u*u+.7*v*v+.6*z*z+400*Math.max(0,g-radius.limit)**2
    for(let i=0;i<3;i++)score+=360*(angle[i]-limited[i])**2
    const now=project(leg,...limited,radius)
    score+=880*((goY-now.Y)**2+(goZ-now.Z)**2)
    return {score,limited,g}
  }
  let best=test(theta)
  for(let i=Math.min(0,Math.floor(theta/d)-70);i<=173;i+=3){
    const attempt=test(i*d)
    if(attempt.score<best.score)best=attempt
  }
  for(let i=0;i<6;i++)for(let s of [-1,1]){
    const a=test(best.g+s*1.5*d/2**i)
    if(a.score<best.score)best=a
  }
  // Project the residual tangential and normal constraints with damped
  // least squares. Clamp active joints and redistribute to the free ones.
  const q=best.limited
  const lambda=.00021
  const mass=[1,1,3]
  for(let i=0;i<10;i++){
    const {Y,Z,J,K}=project(leg,...q,radius)
    let a=goY-Y,b=goZ-Z
    const delta=[0,0,0],free=[true,true,true]
    for(let round=0;round<3;round++){
      let m=lambda,n=0,u=lambda
      for(let j=0;j<3;j++)if(free[j]){
        m+=J[j]*J[j]*mass[j]
        n+=J[j]*K[j]*mass[j]
        u+=K[j]*K[j]*mass[j]
      }
      const e=m*u-n*n
      const x=(u*a-n*b)/e,y=(m*b-n*a)/e
      let limited=false
      for(let j=0;j<3;j++)if(free[j]){
        const step=mass[j]*(x*J[j]+y*K[j])
        delta[j]=clamp(q[j]+step,lo[j],hi[j])-q[j]
        if(Math.abs(delta[j]-step)>1e-8){
          free[j]=false
          limited=true
          a-=J[j]*delta[j]
          b-=K[j]*delta[j]
        }
      }
      if(!limited)break
    }
    for(let j=0;j<3;j++)q[j]+=clamp(delta[j],-.25,.25)*.74
  }
  return q
}
// While a shin carries weight, swivelling about the shoe alone drags
// the kneecap across the ground. Use the remaining degree of freedom
// around the hip-to-ankle line. Let go progressively as the knee lifts.
function shinFriction(w,pose,side,ref,weight){
  if(weight<=1e-6)return
  const [hip,knee,ankle]=w.limb(pose,side)
  const axis=unit(sub(ankle.p,hip.p))
  const v=sub(knee.p,hip.p),error=sub(ref,knee.p)
  const lever=cross(axis,v)
  const a=(lever[0]*error[0]+lever[2]*error[2])/(lever[0]**2+lever[2]**2+.001)
  const turn=around(axis,weight*clamp(a,-.46,.46)/d)
  const u=side+'UpperLeg',f=side+'Foot'
  pose.bones[u]=mul(undo(pose.bones.hips||I),mul(turn,hip.q))
  pose.bones[f]=mul(undo(mul(turn,knee.q)),ankle.q)
  for(const k of [u,f])w.joints.write(pose,k,w.joints.read(pose,k).map((v,j)=>clamp(v,...w.ends[k][j])))
}
export function transferLoad(w,transfer,pose,progress){
  const {rev,lead,low,high,track,foldedEnd}=transfer
  const t=rev?1-progress:progress,radius=soleCache.get(w.rig.json.shoes)
  if(!radius||t<=0||t>=1)return pose
  const legs=sides.map(s=>limb(w,pose,s))
  const info=legs.map(l=>project(l,0,0,0,radius))
  // The free shoe comes down before the loaded one leaves the floor.
  // The pelvis follows the changing support and the trunk balances it.
  const A=.47
  const swivel=Math.max(...transfer.swivel)
  const first=smooth(t,.112,foldedEnd ? .39 : A-.085*swivel),second=smooth(t,A+.038*swivel,.89)
  const weight=smooth(t,0,.132)*smooth(t,.97,.825)
  const y0=project(low[0],0,0,0,radius).Y,y1=project(high[lead],0,0,0,radius).Y
  const kneel=smooth(y0,.21,.369)
  const H=foldedEnd
    ?lerp(lerp(Math.max(y0,.231),.550,smooth(t,0,.40)),y1,smooth(t,.65,1))
    :lerp(lerp(Math.max(y0,.231),y1,smooth(t,.014,.89)),lerp(.407,y1,smooth(t,.35,.947)),kneel)
  const shift=-.034*4*first*(1-first)-.022*4*second*(1-second)-.037*4*t*(1-t)-kneel*.03*4*first*(1-first)
  const lean=smooth(t,0,.40)*smooth(t,.9,.52)
  const lateral=(.019*4*first*(1-first)-.022*4*second*(1-second))*(lead?1:-1)
  const next={...pose,bones:{...pose.bones},hips:add(pose.hips||[0,0,0],[lateral*weight,(H-legs[lead].hip[1])*weight,shift*weight])}
  const travel=pose.floorTrack||0
  const limit=atan2(high[lead].z+.143-legs[lead].hip[2]-shift-travel,.57)/d
  const pitch=clamp(limit,7,16)
  const spine=['spine','chest','upperChest']
  const present=spine.reduce((q,n)=>q+w.joints.read(pose,n)[0],0)
  const flex=Math.max(0,pitch-present)*lean*weight
  for(const [key,amt] of [['spine',.48],['chest',.32],['upperChest',.20],['neck',-.33],['head',-.20]]){
    const q=w.joints.read(pose,key)
    q[0]=clamp(q[0]+flex*amt,...w.rig.json.limits[key].x)
    w.joints.write(next,key,q)
  }
  // A relaxed arm hangs under the shoulder when the trunk pitches.
  // Split its counter-rotation between shoulder and elbow, with the
  // elbow taking up more on transfer. A reaching arm is actively held.
  if(flex>0)for(const side of sides){
    const a=side+'UpperArm',b=side+'LowerArm'
    const u=w.joints.read(pose,a),l=w.joints.read(pose,b)
    const free=smooth(hypot(...u),36,9)*smooth(hypot(...l),32,7)
    if(!free)continue
    const moment=free*flex
    w.joints.write(next,a,[u[0]-.63*moment,u[1],u[2]],u)
    w.joints.write(next,b,[l[0]-(.38+.25*lean)*moment,l[1],l[2]])
  }
  next.swingFoot=[]
  next.rollingStance=weight
  for(let j=0;j<2;j++){
    const main=j===lead,leg=legs[j],ori=info[j]
    const roll=o=>o.z-radius(Math.min(o.theta,radius.limit))[2]
    const swingAngle=Math.max(0,low[j].theta-high[j].theta)
    const air=main?0:smooth(swingAngle,2.42,3.40)
    const follow=lerp(second,smooth(t,A,.982),air)
    const z=lerp(roll(low[j])+track,main||foldedEnd?roll(high[j])+transfer.endTrack:ori.Z+travel,main?first:follow)-shift-travel
    const swing=main?smooth(t,.08,A-.033):second
    const clearance=(main ? .034 : .052)*4*swing*(1-swing)
    next.swingFoot[j]=smooth(clearance,0,.009)*weight
    const y=H-(main||foldedEnd?0:Math.max(0,H-ori.Y)*follow)-clearance
    const theta=main?lerp(low[j].theta,high[j].theta+.27*smooth(t,.8,A),first):lerp(low[j].theta,leg.theta,lerp(smooth(t,.23+.18*kneel,.83),follow,air))
    const keys=['UpperLeg','LowerLeg','Foot'].map(n=>sides[j]+n)
    const cur=keys.map(k=>w.joints.read(pose,k))
    const lo=keys.map((k,i)=>(w.ends[k][0][0]-cur[i][0])*d)
    const hi=keys.map((k,i)=>(w.ends[k][0][1]-cur[i][0])*d)
    const q=solve(leg,lo,hi,y,z,radius,theta)
    q[2]=Math.max(lo[2],q[2]-Math.max(0,leg.theta+q[0]+q[1]+q[2]-radius.limit))
    const load=lerp(weight,smooth(t,0,.132)*smooth(t,1,.90),air)
    for(let i=0;i<3;i++){
      const a=cur[i].slice()
      a[0]+=q[i]/d*load
      w.joints.write(next,keys[i],a)
    }
    // Preserve the lateral contact point as weight shifts from one foot
    // to the other. Rotate the leg around the hip and keep the shoe pitch.
    const [h,k,p]=w.limb(next,sides[j])
    const v=sub(p.p,h.p),l=hypot(...v)
    const anchor=(main?high[j]:low[j]).x
    const gain=(main?first:1-second)*weight
    const tilt=gain*clamp(Math.asin(clamp((anchor-h.p[0])/l,-.95,.95))-Math.asin(clamp(v[0]/l,-.95,.95)),-.112,.112)
    const twist=around(unit(cross(v,[1,0,0])),tilt/d)
    next.bones[keys[0]]=mul(undo(next.bones.hips||[0,0,0,1]),mul(twist,h.q))
    next.bones[keys[2]]=mul(undo(mul(twist,k.q)),p.q)
    if(foldedEnd){
      const hold=smooth(t,.27,.405)*smooth(t,1,.94)
      const release=smooth(t,0,.12)*smooth(t,.64,.47)
      stanceFoot(w,next,j,main?high[j].ankle:low[j].ankle,!main,travel,main?hold:release)
    }else if(transfer.swivel[j]){
      const rolled=leg.theta+q[0]+q[1]+q[2]
      toeRoll(w,next,j,low[j],high[j],track,travel,main?first:second,weight*transfer.swivel[j],rolled,y)
    }
    if(!main&&!foldedEnd&&kneel){
      const planted=add(low[j].knee.p,[0,0,track-travel])
      shinFriction(w,next,sides[j],planted,kneel*smooth(t,.701,.407)*smooth(t,0,.063))
    }
  }
  return next
}
