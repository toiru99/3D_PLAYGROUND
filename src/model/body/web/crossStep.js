import {profile} from './soleProfile.js'
import {rotate,mul,sub,add,around,undo,cross,dot,unit,slerp} from './rules.js'
const shoes=new WeakMap(),names=['left','right'],I=[0,0,0,1]
const min=Math.min,clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),norm=x=>Math.hypot(...x)
const smooth=(x,a,b)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
const mix=(x,y,t)=>x.map((v,j)=>v+(y[j]-v)*t)
// A crossed stance rolls on the sides of the shoes. Both pitch and
// yaw matter, so use the complete outsole rather than its sagittal slice.
export function bindSoles(figure,m){
  const p=m.geometry.attributes.position
  const data=names.map((s,j)=>{
    const o=figure.rig.at[s+'Foot'].pos,pts=[]
    for(let i=0;i<p.count;i++)if(+(p.getX(i)<0)===j)pts.push(p.getX(i)-o[0],p.getY(i)-o[1],p.getZ(i)-o[2])
    return {pts,offset:figure.rig.json.shoes[s+'Foot'].turn}
  })
  shoes.set(figure.rig.json.shoes,data)
}
// Transfer to or from an airborne sample. The supporting leg can take
// the initial compression, and the forefoot rolls before the free swing.
// The airborne pose itself, including its authored height, is unchanged.
export function planFlight(w,s,a,b,z0,z1){
  const sole=shoes.get(w.rig.json.shoes)
  if(!sole||!(a.clothContact||b.clothContact)||s.support[0]===s.support[1])return
  const back=!s.support[0],ground=back?b:a,air=back?a:b
  if(w.limb(ground,'left')[0].p[1]<.60||names.some(n=>w.kind(air)[n]))return
  const z=back?z1:z0
  const feet=names.map((n,j)=>{
    const a=w.limb(ground,n)[2],p=add(a.p,[0,0,z])
    const y=p[1]+support(sole[j],mul(a.q,sole[j].offset)).h
    return {p,q:a.q,y,standing:w.kind(ground)[n]===2}
  })
  if(!feet.some(x=>x.standing))return
  s.flight={sole,feet,back}
  s.T=Math.max(s.T,720)
}
export function takeOff(w,state,pose,phase){
  const {sole,feet,back}=state,t=back?1-phase:phase
  if(t<=0)return pose
  if(t>=.75)return {...pose,floorWeight:0}
  const push=smooth(t,0,.154)*smooth(t,.313,.154)
  const hold=smooth(t,.53,.225)
  const next={...pose,bones:{...pose.bones},hips:add(pose.hips||[0,0,0],[0,-.018*push*push,0])}
  const level=min(...feet.map(f=>f.y))
  const footY=(a,j)=>a.p[1]+support(sole[j],mul(a.q,sole[j].offset)).h
  for(let j=0;j<2;j++){
    if(!feet[j].standing||!hold)continue
    const s=names[j],ref=feet[j],base=w.limb(pose,s)[2]
    const q=slerp(ref.q,base.q,smooth(t,.099,.324))
    const goal=planted(sole[j],ref,q)
    goal[2]-=pose.floorTrack||0
    goal[1]=ref.y-footY({p:[0,0,0],q},j)
    const driven={...next,bones:{...next.bones}}
    w.reach(driven,s,goal,q)
    for(const suffix of ['UpperLeg','LowerLeg','Foot']){
      const k=s+suffix
      const v=w.joints.read(driven,k).map((r,d)=>clamp(r,...w.ends[k][d]))
      w.joints.write(driven,k,v)
      next.bones[k]=slerp(pose.bones?.[k]||I,driven.bones[k]||I,hold)
    }
  }
  const low=min(...names.map((s,j)=>footY(w.limb(next,s)[2],j)))
  const release=smooth(t,.185,.278)
  next.floorWeight=1-release
  const flight=smooth(t,.215,.464)*smooth(t,.75,.464)
  next.hips[1]+=(level-low)*hold+.096*flight
  return next
}
// When a straight leg is swept outwards the sole rotates about its
// ankle. The edge can be lower than the stance foot for the first part
// of the lift. Give the moving knee room to flex before the step.
export function planLift(w,s,a,b){
  const sole=shoes.get(w.rig.json.shoes)
  if(!sole||s.transfer||s.crossing||!(a.clothContact||b.clothContact))return
  const both=p=>names.every(k=>w.kind(p)[k]===2)
  if(both(a)===both(b))return
  const back=both(b),source=back?b:a,dest=back?a:b
  const swing=names.findIndex(k=>w.kind(dest)[k]===0)
  if(swing<0||w.kind(dest)[names[1-swing]]!==2)return
  const c=names[swing]
  const travel=norm(sub(w.limb(source,c)[2].p,w.limb(dest,c)[2].p))
  s.lifting={back,swing,sole}
  s.T=Math.max(s.T,410+680*travel)
}
export function liftSole(w,state,p,phase){
  const {back,swing,sole}=state
  const t=back?1-phase:phase
  if(t<=0||t>=.615)return p
  const side=names[swing],other=names[1-swing]
  const foot=w.limb(p,side)[2],stance=w.limb(p,other)[2]
  const floor=(l,j)=>l.p[1]+support(sole[j],mul(l.q,sole[j].offset)).h
  const gap=floor(foot,swing)-floor(stance,1-swing)
  const u=smooth(t,0,.615),gain=smooth(t,0,.15)*smooth(t,.615,.35)
  const extra=gain*(.014*4*u*(1-u)*smooth(gap,.12,.004)+Math.max(0,-gap))
  if(extra<1e-8)return p
  const out={...p,bones:{...p.bones}}
  w.reach(out,side,add(foot.p,[0,extra,0]),foot.q)
  for(const n of ['UpperLeg','LowerLeg','Foot']){
    const k=side+n
    const a=w.joints.read(out,k),v=a.map((r,i)=>clamp(r,...w.ends[k][i]))
    if(a.some((r,i)=>r!==v[i]))w.joints.write(out,k,v)
  }
  return out
}
// Double stance to double stance: the contact point can travel along
// a rolling shoe without sliding on the floor. Find the two endpoints
// in that rolling frame and only carry the difference through the air.
export function planSteps(w,s,a,b,z0,z1){
  const sole=shoes.get(w.rig.json.shoes)
  if(!sole||s.heelPivot||s.transfer||s.crossing||s.lifting||!(a.clothContact||b.clothContact))return
  if(!names.every(k=>w.kind(a)[k]===2&&w.kind(b)[k]===2))return
  const ends=(p,z)=>names.map((k,j)=>{
    const e=w.limb(p,k)[2]
    return {p:add(e.p,[0,0,z]),q:e.q}
  })
  const src=ends(a,z0),dst=ends(b,z1)
  const yaw=l=>{const [x,,z]=rotate(l.q,[0,0,1]);return Math.atan2(x,z)}
  const turn=src.map((v,j)=>Math.abs(yaw(v)-yaw(dst[j])))
  const travel=src.map((l,j)=>{
    const [x,,z]=sub(planted(sole[j],l,dst[j].q),dst[j].p)
    return Math.max(Math.hypot(x,z),.14*turn[j])
  })
  if(Math.max(...travel)<.056)return
  const first=travel[1]>travel[0]?1:0
  s.stepping={src,dst,travel,first,sole,turn,a,b}
  s.T=Math.max(s.T,630*Math.max(...turn))
}
export function takeSteps(w,state,p,t){
  const {sole,src,dst,travel,first}=state
  const feet=names.map(k=>w.limb(p,k)[2])
  const h=(l,j)=>support(sole[j],mul(l.q,sole[j].offset)).h
  const plane=min(...feet.map((v,j)=>v.p[1]+h(v,j)))
  const k=smooth(t,0,.095)*smooth(t,1,.905)
  const out={...p,bones:{...p.bones},rollingStance:k}
  for(let j=0;j<2;j++){
    const start=j===first?.045:.52,end=j===first?.48:.955
    const u=smooth(t,start,end)
    const rise=min(.036,.23*travel[j])*4*u*(1-u)
    const base=feet[j]
    const orient=smooth(state.turn[j],.12,.43)*k
    if(orient){
      // Change heading while the shoe is unloaded. Turning both
      // thighs at once forces the bearing sole to skid in yaw.
      for(const part of ['UpperLeg','LowerLeg','Foot']){
        const n=names[j]+part
        const q=slerp(state.a.bones?.[n]||I,state.b.bones?.[n]||I,u)
        out.bones[n]=slerp(out.bones[n]||I,q,orient)
      }
    }
    let foot={...base,q:slerp(base.q,slerp(src[j].q,dst[j].q,u),orient)}
    for(let i=0;i<2;i++){
      const a=planted(sole[j],src[j],foot.q)
      const b=planted(sole[j],dst[j],foot.q)
      const goal=mix(a,b,u)
      goal[1]=plane-h(foot,j)+rise
      goal[2]-=p.floorTrack||0
      fit(w,out,j,mix(base.p,goal,k),foot.q,.22)
      foot=w.limb(out,names[j])[2]
    }
  }
  separate(w,out,k)
  return out
}
function support(sole,q){
  const p=sole.pts
  const [x,y,z]=rotate(undo(q),[0,1,0])
  let h=1,idx=0
  for(let i=0;i<p.length;i+=3){
    const a=x*p[i]+y*p[i+1]+z*p[i+2]
    if(a<h){h=a;idx=i}
  }
  return {h,at:[p[idx],p[idx+1],p[idx+2]]}
}
// Integrate the velocity of the lowest material point along the
// orientation arc. This keeps a rolling contact independent of frame rate.
function planted(sole,ref,q){
  const origin=mul(ref.q,sole.offset)
  const rotation=mul(q,sole.offset)
  let prev=origin,out=ref.p
  const m=10
  for(let i=0;i<m;i++){
    const next=slerp(origin,rotation,(i+1)/m)
    const {at}=support(sole,slerp(prev,next,.5))
    out=add(out,sub(rotate(prev,at),rotate(next,at)))
    prev=next
  }
  return out
}
export function planCrossStep(w,s,a,b){
  const sole=shoes.get(w.rig.json.shoes)
  if(!sole||s.transfer||!(a.clothContact||b.clothContact))return
  const A=w.kind(a),B=w.kind(b)
  if(!(A.left||A.right)||!(B.left||B.right))return
  const leg=p=>names.map(side=>w.limb(p,side))
  const isFold=v=>v[0][2].p[0]<v[1][2].p[0]-.07&&v.every(l=>l[0].p[1]<.32)
  const src=leg(a),dst=leg(b),direct=isFold(src),back=isFold(dst)
  if(direct===back)return
  const x=direct?src:dst,y=direct?dst:src
  const low=x.map(t=>t[2]),high=y.map(t=>t[2])
  const order=direct?B:A
  // The shoe behind the crossed shins must clear first.
  const lead=low[1].p[2]<low[0].p[2]?1:0
  if(!y.every(l=>l[0].p[1]>.26)||order[names[lead]]!==2||high[1-lead].p[1]>.32)return
  // On a long stride the rear ankle must not cross under a low hip.
  // Land it close to the pelvis, free the front shoe, then transfer
  // support again to finish the step without passing through the thigh.
  // A target already occupied by the other shoe needs the same extra
  // support. Place the first step behind it until the shins have parted.
  const rear=low[1-lead].p[2],step=high[lead].p
  const occupied=smooth(step[2]-rear,-.241,-.116)*smooth(Math.abs(step[0]-low[1-lead].p[0]),.18,.077)
  const distant=Math.max(occupied,smooth(y[lead][0].p[2]-step[2],.071,.236))
  s.crossing={distant,occupied,lead,low,high,back,sole,l:x[0][0].p,h:y[0][0].p}
  s.T=Math.max(s.T,1120+400*distant)
}
// Relative to the anchor implied by the lowest piece of either shoe.
// The finite interval rolls between successive solved orientations.
function bearing(sole,a,b){
  const o=mul(a.q,sole.offset),q=mul(b.q,sole.offset)
  const {at}=support(sole,slerp(o,q,.5))
  const [x,,z]=sub(add(b.p,rotate(q,at)),add(a.p,rotate(o,at)))
  return [x,0,z]
}
export function stancePatches(w,points){
  const sole=shoes.get(w.rig.json.shoes)
  if(!sole)return
  return points.map((p,i)=>{
    const patches=names.map((s,j)=>{
      const a=w.limb(p,s)[2],shape=sole[j]
      const foot={p:add(a.p,[0,0,p.floorTrack||0]),q:a.q}
      const y=a.p[1]+support(shape,mul(a.q,shape.offset)).h
      return {foot,y}
    })
    for(let j=0;j<2;j++)patches[j].gap=patches[j].y-patches[1-j].y
    return patches
  }).map((r,i,list)=>r.map(({foot,y,gap},j)=>{
    const slide=i?bearing(sole[j],list[i-1][j].foot,foot):[0,0,0]
    return {foot,y,gap,slide,speed:norm(slide)}
  }))
}
// If a limit changes the actual angle of the ankle, the toe can touch
// down before it finishes swinging. Reserve clearance for that tangential
// travel until the sole has braked. Use the other shoe as the contact
// plane, never raise both shoes at once or move a loaded ankle sideways.
export function brakeStep(w,points){
  const sole=shoes.get(w.rig.json.shoes)
  if(!sole)return
  passShoe(w,points,sole)
  const set=stancePatches(w,points),n=points.length-1
  const amount=set.map((row,i)=>{
    if(!i||i===n)return [0,0]
    const speed=row.map((q,j)=>Math.max(q.speed,set[i+1][j].speed))
    const j=+(speed[1]>speed[0]),v=speed[j]-speed[1-j]
    if(v<.001)return [0,0]
    const active=w.limb(points[i],names[j])[1].p[1]
    const gain=smooth(v,.001,.006)*smooth(active,.061,.132)*smooth(i,0,3)*smooth(n-i,0,3)
    const need=clamp(min(.026,.84*v)-row[j].gap,0,.048)
    return j?[0,gain*need]:[gain*need,0]
  })
  for(let i=1;i<n;i++)for(let j=0;j<2;j++){
    const lift=amount[i][j]*.5+.25*(amount[i-1][j]+amount[i+1][j])
    if(lift<.0001)continue
    const s=names[j],p=points[i],base=w.limb(p,s)[2]
    const y=set[i][j].y+lift
    for(let l=0;l<3;l++){
      const a=w.limb(p,s)[2]
      const off=support(sole[j],mul(a.q,sole[j].offset)).h
      if(y-off<a.p[1]+.0001)break
      fit(w,p,j,[base.p[0],y-off,base.p[2]],base.q,.15)
    }
  }
}
// A swinging heel can brush the stationary toe as two ankles uncross.
// Distribute this clearance over the approach of the unloaded shoe.
// The final fitted meshes still supply any remaining contact impulse.
function passShoe(w,points,sole){
  const n=points.length-1
  const limits=points.map((p,i)=>{
    const free=[0,0]
    if(!i||i===n)return free
    const P={},y=names.map((s,j)=>{
      const [,k,f]=w.limb(p,s)
      P[s+'LowerLeg']=k
      P[s+'Foot']={p:f.p,q:mul(f.q,sole[j].offset)}
      return f.p[1]+support(sole[j],P[s+'Foot'].q).h
    })
    const [x,,z]=sub(P.leftFoot.p,P.rightFoot.p),j=+(y[0]<y[1])
    const weight=smooth(x,.018,.061)*smooth(Math.abs(y[0]-y[1]),.002,.022)*smooth(i,0,3)*smooth(n-i,0,3)
    if(!weight||x>.18||Math.abs(z)>.29)return free
    const a=profile(P,'left',0),b=profile(P,'right',1)
    let need=0
    for(const l of a)for(const r of b){
      const radius=l[3]+r[3]+.018,dx=l[0]-r[0]
      if(dx>radius)continue
      const d=radius*radius-(l[1]-r[1])**2-(l[2]-r[2])**2
      if(d>0)need=Math.max(need,Math.sqrt(d)-dx)
    }
    free[j]=weight*min(.045,need)
    return free
  })
  for(let i=1;i<n;i++)for(let j=0;j<2;j++){
    const shift=.5*limits[i][j]+.25*(limits[i-1][j]+limits[i+1][j])
    if(shift<.0001)continue
    const p=points[i],foot=w.limb(p,names[j])[2]
    fit(w,p,j,add(foot.p,[(1-2*j)*shift,0,0]),foot.q,.17)
  }
}
const deg=Math.PI/180
// Damped position solve in three hip coordinates and the knee hinge.
// Hold joint limits active, relaxing the ankle target in the swing phase.
function fit(w,p,j,goal,desiredQ,g){
  const s=names[j]
  const u=s+'UpperLeg',k=s+'LowerLeg',f=s+'Foot'
  const A=w.joints.read(p,u),B=w.joints.read(p,k)
  const orig=[...A,B[0]],x=orig.slice(),q=p.bones[k]||I
  const limits=[...w.ends[u],w.ends[k][0]]
  const sample=()=>{
    w.joints.write(p,u,x)
    p.bones[k]=mul(around(w.hinge[s],x[3]-orig[3]),q)
    const links=w.limb(p,s)
    return links[2].p
  }
  for(let iter=0;iter<8;iter++){
    const P=sample(),r=sub(goal,P)
    const cols=x.map((v,i)=>{
      x[i]=v+.015;const d=sub(sample(),P)
      x[i]=v;return d.map(t=>t/(.015*deg))
    })
    const delta=[0,0,0,0]
    for(let count=0;count<5;count++)
      for(let i of [3,1,2,0,2,1,3]){
        const c=cols[i],loss=(i===1?.0017:.0009)*g
        const d=(dot(c,r)-loss*deg*(x[i]+delta[i]-orig[i]))/(dot(c,c)+loss)/deg
        const v=clamp(clamp(x[i]+delta[i]+d,...limits[i])-x[i],-8,8)
        for(let l=0;l<3;l++)r[l]-=c[l]*(v-delta[i])*deg
        delta[i]=v
      }
    for(let h=0;h<4;h++)x[h]+=delta[h]*.83
  }
  sample()
  p.bones[f]=mul(undo(w.limb(p,s)[1].q),desiredQ)
  w.joints.write(p,f,w.joints.read(p,f).map((v,i)=>clamp(v,...w.ends[f][i])))
}
// During a transfer into a low stance the two ankle centres can spread
// far apart even while the shoes are planted. Refine the sagittal solve
// in the other two axes about the *rolling* contact, not the shoe centre.
export function stanceFoot(w,p,j,ref,lateral,travel,weight){
  const sole=shoes.get(w.rig.json.shoes)?.[j]
  if(!sole||weight<1e-6)return
  const a=w.limb(p,names[j])[2]
  const fixed=planted(sole,ref,a.q)
  const goal=[fixed[0],a.p[1],lateral?a.p[2]:fixed[2]-travel]
  fit(w,p,j,mix(a.p,goal,weight),a.q,.28)
}
// A leg changes support before the pelvis has lost its momentum. The
// support windows meet at a load-bearing posture, not a rest position.
// Interpolate a short arc for the pelvis and upper body, then refit both
// legs to the original rolling contacts. Include ground and shin offsets
// in the arc so the vertical lift is not applied twice.
export function carryAcross(w,state,p,u){
  const sole=shoes.get(w.rig.json.shoes)
  if(!sole||u<=0||u>=1)return p
  const leg=x=>names.map(s=>w.limb(x,s)[2])
  const origin=(x,links)=>{
    const y=min(...links.map((a,j)=>a.p[1]+support(sole[j],mul(a.q,sole[j].offset)).h))
    return add(x.hips||[0,0,0],[0,-y,x.floorTrack||0])
  }
  const links=leg(p)
  const at=origin(p,links)
  const [a,b,c]=state
  const [start,mid,end]=state.roots??=state.map(x=>origin(x,leg(x)))
  const gain=smooth(u,0,.35)*smooth(u,1,.65)
  const arc=mix(mix(start,mid,u),mix(mid,end,u),u)
  const delta=sub(arc,at).map(v=>gain*clamp(v,-.026,.026))
  const out={...p,bones:{...p.bones},hips:add(p.hips||[0,0,0],delta)}
  for(const key of ['spine','chest','upperChest','neck','head','leftShoulder','rightShoulder','leftUpperArm','rightUpperArm','leftLowerArm','rightLowerArm']){
    const A=a.bones?.[key]||I,B=b.bones?.[key]||I,C=c.bones?.[key]||I
    const q=slerp(slerp(A,B,u),slerp(B,C,u),u)
    out.bones[key]=slerp(p.bones?.[key]||I,q,gain)
  }
  for(let j=0;j<2;j++)fit(w,out,j,links[j].p,links[j].q,.18)
  return out
}
// Hip swivel changes the lateral reach of a flexed knee. Preserve the
// rolling contact as the leg turns, including travel across the toe pad.
export function toeRoll(w,p,j,low,high,track,travel,r,weight,pitch,y){
  const sole=shoes.get(w.rig.json.shoes)?.[j]
  if(!sole||weight<1e-6)return
  const a=w.limb(p,names[j])[2]
  const heading=leg=>mul(around([1,0,0],(pitch-leg.theta)/deg),leg.ankle.q)
  let q=slerp(a.q,slerp(heading(low),heading(high),r),weight*.85)
  for(let k=0;k<2;k++){
    const src=planted(sole,low.ankle,q),dest=planted(sole,high.ankle,q)
    src[2]+=track
    const goal=mix(src,dest,r)
    goal[1]=w.limb(p,names[j])[0].p[1]-y-support(sole,mul(q,sole.offset)).h
    goal[2]-=travel
    fit(w,p,j,mix(a.p,goal,weight),q,.29)
    q=w.limb(p,names[j])[2].q
  }
}
// The two feet can already have cleared one another when a knee is
// still in the path of the passing shin. Turn the plane of knee flexion
// about the line from hip to ankle. The stance point does not move.
function separate(w,p,gain){
  const addScaled=(a,b,u)=>a.map((x,i)=>x+u*b[i])
  for(let pass=0;pass<3;pass++){
    const legs=names.map(s=>{
      const [a,b,c]=w.limb(p,s)
      const v=sub(c.p,b.p),axis=unit(sub(c.p,a.p))
      const speed=cross(axis,sub(b.p,a.p))
      return {a,b,c,v,axis,speed}
    })
    let best=0,twist
    for(const j of [0,1])for(const f of [0,.08,.16]){
      const l=legs[j],r=legs[1-j]
      const centre=addScaled(l.b.p,l.v,f)
      const t=clamp(dot(sub(centre,r.b.p),r.v)/dot(r.v,r.v),0,.78)
      const n=sub(centre,addScaled(r.b.p,r.v,t))
      const d=norm(n),gap=.097-.022*(f*f+t*t)-d
      const over=gap<-.025?0:gap>.025?gap:(gap+.025)**2/.100
      if(over<=best||d<1e-8)continue
      const L=dot(n,l.speed)*(1-f)/d,R=-dot(n,r.speed)*(1-t)/d
      const angle=over/(L*L+R*R+.006)
      best=over;twist=j?[R*angle,L*angle]:[L*angle,R*angle]
    }
    if(!twist)break
    for(let i=0;i<2;i++){
      const {a,b,c,axis}=legs[i],side=names[i]
      const turn=around(axis,clamp(twist[i],-.12,.12)*gain/deg)
      const u=side+'UpperLeg',f=side+'Foot'
      p.bones[u]=mul(undo(p.bones.hips||I),mul(turn,a.q))
      p.bones[f]=mul(undo(mul(turn,b.q)),c.q)
      for(const key of [u,f])w.joints.write(p,key,w.joints.read(p,key).map((v,j)=>clamp(v,...w.ends[key][j])))
    }
  }
}

export function crossStep(w,state,pose,phase){
  const {distant,occupied,lead,low,high,back,sole}=state,t=back?1-phase:phase
  // Settle the first shoe before unloading the second, including the
  // shorter placement needed when the other foot occupies the target.
  const first=smooth(t,.096,.420),last=smooth(t,.456,.900-.157*distant)
  const a=names.map(s=>w.limb(pose,s)[2])
  const levels=[]
  const supportY=a.map((p,j)=>support(sole[j],mul(p.q,sole[j].offset)).h)
  const floor=min(...a.map((p,j)=>p.p[1]+supportY[j]))
  const next={...pose,bones:{...pose.bones}}
  const gain=smooth(t,0,.14)*smooth(t,1,.84+.087*distant)
  next.rollingStance=gain
  const base=w.limb(pose,names[0])[0].p
  const h=mix(state.l,state.h,smooth(t,.064,.88))
  const lean=smooth(t,.01,.29)*smooth(t,.73,.29),s=lead?-1:1
  const lift=smooth(t,.15,.56)*smooth(t,.9,.56)
  const shift=[s*(.044*lean-.022*lift),gain*.36*(h[1]-base[1]),gain*.73*(h[2]-base[2])+.043*lean]
  // To free an ankle below the opposite thigh, the pelvis must rise
  // relative to the planted shoe even when both endpoints are seated.
  const reachBack=smooth(state.h[2]-high[lead].p[2],.04,.18)
  const clearance=Math.max(0,.49-state.h[1])*smooth(t,.015,.35)*smooth(t,.95,.56)
    +.053*reachBack*smooth(t,.041,.20)*smooth(t,.451,.26)
  shift[1]+=clearance
  next.hips=add(pose.hips||[0,0,0],shift)
  const present=['spine','chest','upperChest'].reduce((v,n)=>v+w.joints.read(pose,n)[0],0)
  const flex=Math.max(0,30-present)*lean
  for(const [key,amt] of [['spine',.48],['chest',.32],['upperChest',.20],['neck',-.28],['head',-.15]]){
    const q=w.joints.read(pose,key)
    q[0]=clamp(q[0]+flex*amt,...w.rig.json.limits[key].x)
    w.joints.write(next,key,q)
  }
  for(let j=0;j<2;j++){
    const r=j===lead?first:last
    const q=slerp(a[j].q,slerp(low[j].q,high[j].q,r),gain*.50)
    const b=planted(sole[j],low[j],q),c=planted(sole[j],high[j],q)
    const goal=mix(b,c,r)
    const swing=smooth(t,.798,.984)
    if(j===lead){
      const mid=(1-occupied)*(h[2]+.044)+occupied*(low[1-lead].p[2]-.281)
      goal[2]+=distant*r*(1-swing)*(mid-high[j].p[2])
    }
    const air=4*r*(1-r)
    const reach=smooth(high[j].p[1],.126,.246)
    const bias=(1-r)*2*air
    if(j!==lead)goal[0]+=(1-2*j)*(.077+.132*reach)*bias
    const u=j===lead?smooth(t,.06,.452):smooth(t,.446,.9-.157*distant)
    const rise=(.018+.054*(j===lead?smooth(t,.235,.37):1))*4*u*(1-u)
    const endGap=high[j].p[1]+support(sole[j],mul(high[j].q,sole[j].offset)).h
    goal[1]=floor-support(sole[j],mul(q,sole[j].offset)).h+rise+shift[1]-clearance+(j===lead ? .030*distant*4*swing*(1-swing):0)+endGap*r
    levels[j]=goal[1]+support(sole[j],mul(q,sole[j].offset)).h
    fit(w,next,j,mix(add(a[j].p,shift),goal,gain*(1-.19*air)),q,1+air*3)
  }
  separate(w,next,gain)
  // An ankle at its limit rotates away from the requested sole angle.
  // Re-evaluate the rolling constraint with that actual orientation;
  // otherwise the heel sweeps the floor as the knee extends.
  for(let j=0;j<2;j++){
    const r=j===lead?first:last
    const swing=smooth(t,.798,.984)
    const plant=gain*(1-4*r*(1-r))*(j===lead?1-distant*4*swing*(1-swing):1)
    if(gain<.01)continue
    for(let k=0;k<2;k++){
      const p=w.limb(next,names[j])[2]
      const l=planted(sole[j],low[j],p.q),e=planted(sole[j],high[j],p.q)
      const goal=mix(l,e,r)
      if(j===lead){
        const mid=(1-occupied)*(h[2]+.044)+occupied*(low[1-lead].p[2]-.281)
        goal[2]+=distant*r*(1-swing)*(mid-high[j].p[2])
      }
      const at=mix(p.p,goal,plant)
      const y=levels[j]-support(sole[j],mul(p.q,sole[j].offset)).h
      at[1]+=gain*(y-p.p[1])
      fit(w,next,j,at,p.q,.32)
    }
  }
  separate(w,next,gain)
  return next
}
