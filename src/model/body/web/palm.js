import {add,sub,rotate,undo,mul,dot,cross,unit,between,around,slerp,size} from './rules.js'
import {cuffContact} from './cuffContact.js'
import {supportChain,stopHand,reskinArms,extendArm} from './armSupport.js'
const cuffs=new WeakMap()
// The second cuff pass starts from the same cloth geometry as the first.
// The solver never edits skin vertices or the original mesh weights.
export function saveCuffs(figure){
  if(!figure.motion?.enabled || (figure.placed.hips.p[1]>.79&&!figure.motion.palmTurns))return
  let parts=cuffs.get(figure)
  if(!parts) {
    parts=[]
    figure.outfit.scene.traverse(m=>{
      if(!m.isSkinnedMesh||!['jacket','cuffs','sleeve_ends'].includes(m.name.replace(/_mesh$/,'')))return
      const p=m.geometry.attributes.position
      parts.push([p,new Float32Array(p.array.length)])
    })
    cuffs.set(figure,parts)
  }
  for(const [p,saved] of parts)saved.set(p.array)
}

const sides=['left','right']
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const ramp=(x,a,b)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
const offset=(a,b,s)=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s]
const len=a=>Math.sqrt(dot(a,a))

// Only approach a lap if both legs are folded and the two open hands are
// already reaching over it. Leave free gestures and extended fists alone.
function approach(P,side){
  const H=P.hips,local=n=>rotate(undo(H.q),sub(P[side+n].p,H.p))
  const wrist=local('Hand'),tip=local('MiddleProximal'),knee=local('LowerLeg')
  // Unload over roughly a palm length of tangential travel. A short
  // release radius snaps the wrist from the support normal to its free
  // orientation as soon as the elbow swings outward during a rise.
  return ramp(wrist[2],.044,.125)*ramp(knee[2]-wrist[2],-.009,.115)*
    ramp(tip[2]-wrist[2],.012,.051)*ramp(wrist[1],.377,.216)*
    ramp(Math.abs(wrist[0]),.281,.159)*ramp(knee[2],.15,.255)*
    ramp(wrist[1]-knee[1],.355,.240)*
    ramp(wrist[1],-.052,.006)
}

// Read the rendered front and lace after leg / panel contact. Bilinear in
// the interior, nearest valid height on the open boundary.
export function supportHeight(h,width,u,v){
  const a=Math.floor(u),b=Math.floor(v)
  if(a<0||b<0||a>=width-1||b>=width-1)return -10
  const k=b*width+a,A=h[k],B=h[k+1],C=h[k+width],D=h[k+width+1]
  if(Math.min(A,B,C,D)<-1)return Math.max(A,B,C,D)
  const s=u-a,t=v-b
  return (1-t)*(A+(B-A)*s)+t*(C+(D-C)*s)
}
function surface(state,x0,z0,scale,width){
  return (x,z)=>supportHeight(state.height,width,(x-x0)*scale,(z-z0)*scale)
}

// The gathers can touch a high fold even when all fingers are clear.
// Use the envelope in the new wrist pose, before deforming the skirt.
// Split the compressive work between the ruffle and the skirt. Do not
// change the cuff length, or use one wrist's load on the other side.
export function loadRuffles(figure,state,width){
  if(!cuffs.has(figure))return false
  const {motion,placed}=figure
  let active=false
  for(let j=0;j<2;j++){
    const s=sides[j]
    const held=motion.palmWeights?.[j]||0
    if(held<.05)continue
    let d=0
    for(const part of state.arms){
      if(!part.m.name.startsWith('sleeve_ends'))continue
      const a=part.xyz
      for(const i of part.sides[j])
        d=Math.max(d,supportHeight(state.height,width,a[i],a[i+2])-a[i+1])
    }
    const weight=ramp(held,.05,.64)*ramp(d,0,.010)
    if(weight<.001||weight<=(motion.wristLoad?.[s]?.weight||0))continue
    const out=rotate(undo(placed[s+'Hand'].q),[0,1,0])
    motion.wristLoad[s]={...motion.wristLoad[s],out,weight,lap:d}
    active=true
  }
  if(active)refitCuffs(figure)
  return active
}
function refitCuffs(figure){
  const parts=cuffs.get(figure)
  if(!parts)return
  for(const [p,saved] of parts){p.array.set(saved);p.needsUpdate=true}
  cuffContact(figure,true)
}

// Angular damping can leave a fully loaded hand above a descending
// pleat. Use the real, uncompressed surface and the current cuff/hand
// samples to measure that lag. An unloaded hand can freely detach.
export function trackSupport(figure,solution,state,width){
  const {motion,placed}=figure
  let updated=false
  const prior=motion.supportElbows
  motion.supportElbows=sides.map(s=>solution.turn[s+'LowerArm'])
  if(!prior)return false
  for(let j=0;j<2;j++){
    const goal=motion.palmTargets?.[j],held=motion.palmWeights?.[j]||0
    if(!goal||held<.08||!(state.dt>0))continue
    const s=sides[j],lag=placed[s+'Hand'].p[1]-goal[1]
    const depth=lag
    if(Math.abs(depth)<.001)continue
    let gap=Infinity
    for(const part of state.arms){
      if(part.m.name.startsWith('jacket'))continue
      const a=part.xyz
      for(const i of part.sides[j])gap=Math.min(gap,a[i+1]-supportHeight(state.height,width,a[i],a[i+2]))
    }
    // Pressure on a supported hand can flex the elbow before a
    // lateral shoulder reaction is necessary. Work only on measured
    // penetration or an inertial lag behind a descending surface.
    let fall=0
    if(gap<-.012&&depth<0){
      const d=Math.min(-gap-.012,-depth)
      fall=-ramp(held,.09,.67)*ramp(d,0,.014)*.048*Math.tanh(d/.048)
    }else if(gap>.002&&gap<.100&&depth>0){
      const d=Math.min(gap-.0015,depth)
      fall=ramp(held,.78,.975)*ramp(d,0,.010)*.046*Math.tanh(d/.046)
    }
    if(Math.abs(fall)>.0001&&extendArm(figure,solution,s,fall,prior[j],state.dt)){
      updated=true
      motion.supportElbows[j]=solution.turn[s+'LowerArm']
    }
  }
  if(updated){
    reskinArms(figure,solution)
    refitCuffs(figure)
  }
  return updated
}

// Solve one-sided support impulses at the rendered contact patches.
// Elastic displacements are measured from the incoming hand. The origin
// of the angular part is its centre of mass in the palm. The position of
// the contact, not a pelvic waypoint, determines the change in the arm.
function contactResponse(W,E,O,front,probes,floor,previous,dt,local,weight=0){
  // A load turns the forearm about a hinge. Tangents at the wrist
  // are coupled, so a vertical load does work in the bend plane.
  const upper=unit(sub(E,O)),lower=unit(sub(W,E))
  const tangent=cross(cross(upper,lower),lower)
  const rate=.70*local*tangent[1]
  const dx=rate*tangent[0],dz=rate*tangent[2]
  const pivot=front.map(a=>a*.072)
  const sample=(x,z,h)=>{
    const k=.009
    const safe=v=>v<-.1?h:v
    const dx=(safe(floor(x-k,z))-safe(floor(x+k,z)))/(2*k)
    const dz=(safe(floor(x,z-k))-safe(floor(x,z+k)))/(2*k)
    const scale=1/Math.max(1,Math.hypot(dx,dz)/1.35)
    return [dx*scale,1,dz*scale]
  }
  // A tangential load has to overcome static friction. The wrist has
  // independent bending and axial stiffness, given by lever radii.
  const alpha=.14,flex=1/.029**2,yaw=1/.085**2
  const inv=[alpha,1,alpha,flex,yaw,flex]
  const d=new Float64Array(6)
  const restState=new Float64Array(6)
  // Gravitational preload of an unsupported relaxed forearm. Propagate
  // through the same unilateral contacts as the moving textile. No load
  // is added to a raised or deliberately reaching hand.
  restState[1]=-.036*weight
  const gravity=cross(front,[0,-1,0])
  for(let k=0;k<3;k++)restState[k+3]=gravity[k]*.245*weight
  if(previous&&dt>0){
    // Backward Euler damping in the tangential and rotational channels.
    // The normal impulse is free to follow a moving obstacle immediately.
    for(const i of [0,2,3,4,5]){
      const tau=i<3?.046:.077
      const rate=tau/(dt+tau)
      inv[i]*=1-rate
      restState[i]=rate*previous[i]+(1-rate)*restState[i]
    }
  }
  let q=I,wrist=W
  const rad=180/Math.PI
  for(let step=0;step<5;step++){
    const hits=Array(32)
    for(const [v,t,r,soft,carry,frill] of probes){
      const u=carry?offset(v,sub(wrist,W),carry-1):rotate(q,v),x=wrist[0]+u[0],z=wrist[2]+u[2]
      const h=floor(x,z)
      if(h<-.1)continue
      const compliance=soft?soft:Math.max(0,t-.065)*.12
      // Leave the initial millimetres of travel to the textile.
      const depth=h-wrist[1]-u[1]-compliance-.0047
      const group=(carry?(frill?6:7):Math.min(5,Math.max(0,Math.floor(t/.025))))*4+(r<-.019?0:r<0?1:r<.019?2:3)
      if(!hits[group]||depth>hits[group].depth)hits[group]={x,z,h,depth,u,carry}
    }
    const constraints=[]
    const centre=rotate(q,pivot)
    for(const hit of hits)if(hit){
      const {x,z,h,depth,u,carry}=hit
      const n=sample(x,z,h),ang=cross(sub(carry?[0,0,0]:u,centre),n),g=[...n,...ang]
      g[1]+=dx*n[0]+dz*n[2]
      if(carry)for(let k=0;k<6;k++)g[k]*=carry
      let rest=depth,length=0
      for(let k=0;k<6;k++){rest+=g[k]*d[k];length+=g[k]*g[k]*inv[k]}
      constraints.push({g,rest,length,force:0})
    }
    const next=restState.slice()
    for(let iteration=0;iteration<15;iteration++){
      for(const row of constraints){
        const {g,rest,length,force}=row
        let error=rest
        for(let k=0;k<6;k++)error-=g[k]*next[k]
        const impulse=Math.max(-force,(error-.002*force)/(length+.002))
        row.force+=impulse
        for(let k=0;k<6;k++)next[k]+=g[k]*inv[k]*impulse
      }
    }
    for(let k=0;k<6;k++)d[k]+=(next[k]-d[k])*(step?.56:.88)
    const rot=[d[3],d[4],d[5]],turn=len(rot)
    if(turn>.92)for(let k=3;k<6;k++)d[k]*=.92/turn
    q=turn>1e-7?around(rot,Math.min(.92,turn)*rad):I
    wrist=add(sub(add(W,pivot),rotate(q,pivot)),[d[0]+dx*d[1],d[1],d[2]+dz*d[1]])
  }
  return {q,wrist,d}
}

// A hand is not a single sphere. Collect its actual skinned envelope
// relative to the wrist along the palm and all five fingers.
function fit(figure,state,j,x0,z0,scale,floor){
  const P=figure.placed,s=sides[j]
  const W=P[s+'Hand'].p,E=P[s+'LowerArm'].p,O=P[s+'UpperArm'].p
  const front=unit(sub(P[s+'MiddleProximal'].p,W))
  const across=unit(sub(P[s+'LittleProximal'].p,P[s+'IndexProximal'].p))
  const skin=state.arms.find(q=>q.m.name.replace(/_mesh$/,'')==='skin')
  if(!skin)return null
  let press=-Infinity
  const probes=[],digits={Thumb:[],Index:[],Middle:[],Ring:[],Little:[]}
  for(const i of skin.sides[j]){
    const v=[skin.xyz[i]/scale+x0-W[0],skin.xyz[i+1]-W[1],skin.xyz[i+2]/scale+z0-W[2]]
    const along=dot(v,front)
    if(along<.014)continue
    press=Math.max(press,floor(W[0]+v[0],W[2]+v[2])-W[1]-v[1])
    const start=i/3*4
    let strongest=start
    for(let k=start+1;k<start+4;k++)if(skin.sw[k]>skin.sw[strongest])strongest=k
    const bone=skin.m.skeleton.bones[skin.si[strongest]].name
    const digit=bone.replace(s,'').replace(/Metacarpal.*|Proximal.*|Intermediate.*|Distal.*/,'')
    if(digits[digit])digits[digit].push(v)
    probes.push([v,along,dot(v,across),digit==='Thumb' ? .003 : 0])
  }
  // A supporting wrist frill can touch the skirt before the base of
  // the palm. When the hand is already within one pad of the surface,
  // carry that contact through the wrist. Do not attach a distant hand
  // or load either side before its cloth actually reaches the sleeve.
  if(press<.022&&press>-.018){
    let rim=0
    for(const part of state.arms){
      if(!/^(cuffs|sleeve_ends)/.test(part.m.name))continue
      const u=part.xyz
      for(const i of part.sides[j])
        rim=Math.max(rim,floor(u[i]/scale+x0,u[i+2]/scale+z0)-u[i+1])
    }
    press=Math.max(press,2*rim*ramp(press,-.018,-.003))
  }
  const passive=(figure.motion.fiber?.passive?.[j]||0)*ramp(press,-.055,-.026)*ramp(press,.027,.013)
  if(press<=0&&!passive)return null
  const forearm=sub(E,W),sq=dot(forearm,forearm)
  // The bend plane is a local derivative. When a moving thigh travels
  // by a large fraction of the forearm in the trial pose, its tangent
  // no longer describes the entire swing. Keep only the normal solve.
  const local=ramp(press/Math.sqrt(sq),.70,.33)
  for(const part of state.arms){
    const frill=part.m.name.startsWith('sleeve_ends')
    if(!frill&&!part.m.name.startsWith('cuffs'))continue
    const a=part.xyz
    for(const i of part.sides[j]){
      const v=[a[i]/scale+x0-W[0],a[i+1]-W[1],a[i+2]/scale+z0-W[2]]
      const carry=clamp(1-dot(v,forearm)/sq,.6,1)
      probes.push([v,-1,dot(v,across),frill?.001:.010*local-.002,carry,frill])
    }
  }
  const compliance=figure.motion.palmStrain??=[null,null]
  const prev=figure.motion.previousPalmWeights?.[j]>.001&&compliance[j]
  const {q,wrist,d}=contactResponse(W,E,O,front,probes,floor,prev,state.dt,local,passive)
  compliance[j]=d
  const preload=.0047
  const a=len(sub(E,O)),b=len(sub(W,E)),dist=len(sub(wrist,O))
  const reach=ramp(dist/(a+b),.992+.007*passive,.889+.082*passive)
  if(!reach||dist<Math.abs(a-b)+.001)return null
  // Transport the existing swivel with the contact displacement. The
  // two rigid link lengths set the elbow circle and its flexion angle.
  const axis=unit(sub(wrist,O)),along=(dist*dist+a*a-b*b)/(2*dist)
  const free=rotate(between(sub(W,O),axis),sub(E,O))
  const pole=unit(offset(free,axis,-dot(free,axis)))
  const elbow=offset(offset(O,axis,along),pole,Math.sqrt(Math.max(0,a*a-along*along)))
  const hand=mul(q,P[s+'Hand'].q)
  const turns=supportChain(figure.rig,P,s,elbow,wrist,hand)
  // Keep the authored knuckle curl. Flex each finger as a unit at its
  // base until its nearest pad rests just clear of the cloth.
  const fingers={},resting=[]
  for(const [name,points] of Object.entries(digits)){
    const thumb=name==='Thumb',n=s+name+(thumb?'Metacarpal':'Proximal')
    const pivot=rotate(q,sub(P[n].p,W))
    const tip=rotate(q,sub(figure.rig.tip(s+name+'Distal',P),P[n].p))
    const axis=unit(cross(tip,[0,-1,0]))
    const origin=add(wrist,pivot);origin[1]+=preload
    // Passive finger tension is shared by the MCP, PIP and DIP joints.
    // Shape the *trial skin* around each joint before solving contact so
    // fingertips over a hem can bend, while supported pads unload together.
    const trial=points.map(v=>sub(rotate(q,v),pivot))
    if(passive&&!thumb){
      const joints=['Distal','Intermediate']
      const tension=passive*({Index:9.5,Middle:12.8,Ring:16,Little:19.2}[name]??11)
      for(const joint of joints){
        const key=s+name+joint,parent=joint==='Distal'?'Intermediate':'Proximal'
        const p=rotate(q,sub(P[key].p,P[n].p))
        const forward=unit(rotate(q,sub(P[key].p,P[s+name+parent].p)))
        const curl=tension*(joint==='Distal'?.58:1)
        const turn=around(axis,curl)
        fingers[key]=around(rotate(undo(mul(q,P[key].q)),axis),curl)
        for(let i=0;i<trial.length;i++){
          const offset=sub(trial[i],p)
          const w=ramp(dot(offset,forward),-.005,.008)
          if(w>0)trial[i]=add(p,rotate(w===1?turn:around(axis,curl*w),offset))
        }
      }
    }
    let angle=0
    for(let k=0;k<4;k++){
      const bend=around(axis,angle)
      let delta=100
      for(const v of trial){
        const r=rotate(bend,v)
        const arm=r[2]*axis[0]-r[0]*axis[2]
        if(arm<.023)continue
        const gap=r[1]+origin[1]-floor(origin[0]+r[0],origin[2]+r[2])
        delta=Math.min(delta,(gap-.00135)/arm)
      }
      if(delta>1.4)break
      angle=clamp(angle+delta*48,thumb ? -23 : -18,thumb?3:24)
    }
    const basis=rotate(undo(hand),axis)
    if(passive&&!thumb)resting.push({n,basis,angle})
    else fingers[n]=around(basis,angle)
  }
  // Shared flexor tension limits how far a single relaxed finger can
  // drop into a gap between folds. Never force its neighbour down into fabric.
  for(let i=0;i<resting.length;i++){
    const {n,basis,angle}=resting[i]
    const bound=Math.min(...resting.map((q,k)=>q.angle+Math.abs(k-i)*8.5))
    fingers[n]=around(basis,Math.min(angle,bound*passive+angle*(1-passive)))
  }
  return {turns,fingers,wrist,reach:reach*Math.max(ramp(press,0,.022),passive)}
}

export function settlePalms(figure,solution,state,x0,z0,scale,width){
  const P=figure.placed,rig=figure.rig
  const release=()=>carry(figure,solution,null,0,state?.dt??0)
  if(!state?.loaded||x0==null)return release()
  const reach=sides.map(s=>approach(P,s))
  const sitting=ramp(rig.at.hips.pos[1]-P.hips.p[1],.16,.30)
  if(!sitting||!Math.max(...reach))return release()
  const cloth=surface(state,x0,z0,scale,width)
  const legs=surface({height:state.legs},x0,z0,scale,width)
  // Near the edge, fingertips can lie on the knee or stocking itself.
  // A rigid obstacle cannot accept the trial compression of the cloth.
  const floor=(x,z)=>Math.max(cloth(x,z),legs(x,z)+.0065)
  const goal={},weights=[]
  const {motion}=figure
  motion.palmTargets=[]
  for(let j=0;j<2;j++){
    const q=reach[j]&&fit(figure,state,j,x0,z0,scale,floor)
    const free=q?sitting*reach[j]*q.reach:0
    if(q)motion.palmTargets[j]=q.wrist
    const last=motion.previousPalmWeights?.[j]
    const weight=weights[j]=last===undefined?free:Math.min(free,last+state.dt*6.4)
    if(weight<.0001)continue
    // Apply each digit relative to its authored knuckle curl.
    for(const [n,d] of Object.entries(q.fingers))goal[n]=slerp(I,d,weight)
    const s=sides[j]
    for(const [i,key] of ['UpperArm','LowerArm','Hand'].entries()){
      const n=s+key
      goal[n]=slerp(I,mul(undo(solution.turn[n]),q.turns[i]),weight)
    }
  }
  motion.palmWeights=weights
  motion.palmLoad=Math.max(...weights)
  if(motion.palmLoad<.0001)return release()
  return carry(figure,solution,goal,motion.palmLoad,state.dt)
}
const I=[0,0,0,1]
// A supported palm is constrained by the shape of the skirt. On lift-off
// the constraint ends, but the elbow and wrist cannot shed all their
// rotation in a frame. Filter only the angular response to the load,
// measured relative to the current animation, never the animation itself.
// The non-penetration projection in supportArms remains instantaneous.
function carry(figure,solution,wish,weight,dt){
  const {rig,motion}=figure
  const last=dt>0&&motion.palmTurns
  if(!last&&!wish)return 0
  const bones={...figure.finalPose.bones},response={}
  const names=Object.keys({...last,...wish})
  let amount=1
  if(dt>0){
    let turn=0
    for(const n of names){
      const a=last?.[n]||I,b=wish?.[n]||I
      turn=Math.max(turn,size(mul(undo(a),b)))
    }
    // A forearm turn and a wrist turn can add together. Bound the
    // change seen at the palm, including all joints up to the shoulder.
    for(const side of sides){
      let a=I,b=I
      for(const k of ['UpperArm','LowerArm','Hand']){
        const n=side+k
        a=mul(mul(a,solution.turn[n]),last?.[n]||I)
        b=mul(mul(b,solution.turn[n]),wish?.[n]||I)
        turn=Math.max(turn,size(mul(undo(a),b)))
      }
    }
    if(turn>.001){
      const damp=1-Math.exp(-dt/.044)
      amount=Math.min(1,274*dt/turn,Math.max(damp,134*dt/turn))
    }
  }
  if(!wish&&amount===1){motion.palmTurns=null;return 0}
  for(const s of sides)bones[s+'Shoulder']=solution.turn[s+'Shoulder']
  for(const n of names){
    const a=last?.[n]||I,b=wish?.[n]||I
    response[n]=unit(slerp(a,b,amount))
    const wishTurn=mul(solution.turn[n],response[n])
    solution.turn[n]=bones[n]=n.endsWith('UpperArm')?wishTurn:stopHand(rig,n,wishTurn,solution.turn[n])
  }
  motion.palmTurns=response
  figure.finalPose={...figure.finalPose,bones}
  reskinArms(figure,solution)
  refitCuffs(figure)
  return Math.max(weight,1e-6)
}
