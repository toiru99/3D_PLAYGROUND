// Sole support and opposite-foot clearance for the fitted shoes.
// Both the floor and the toe/heel extents are in world metres.
import {add,sub,rotate,undo,mul,between,unit,dot,around,cross} from './rules.js'
import {profile} from './soleProfile.js'
import {colliders} from './colliders.js'
import {readVertices} from './materialFrame.js'
import {sheet,append,read,tree,box,project,required,collect,copyWorld,refit} from './contactGeometry.js'
import {depth} from './layers.js'
const cache=new WeakMap()
const kneesCache=new WeakMap()
const heelsCache=new WeakMap()
const supportCache=new WeakMap()
const pairsCache=new WeakMap()
const clamp=x=>Math.min(1,Math.max(0,x))
const ramp=(x,a,b)=>{const k=clamp((x-a)/(b-a));return k*k*(3-2*k)}
const sides=['left','right']
const scale=(a,s)=>a.map(x=>x*s)
const I=[0,0,0,1]
function soles(figure){
  const pairs=[[],[]]
  figure.outfit.scene.traverse(m=>{
    if(!m.isSkinnedMesh||!/^shoes(_mesh)?$/.test(m.name))return
    const p=m.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const j=+(p.getX(i)<0),o=figure.rig.at[sides[j]+'Foot'].pos
      pairs[j].push(p.getX(i)-o[0],p.getY(i)-o[1],p.getZ(i)-o[2])
    }
  })
  cache.set(figure,pairs)
  return pairs
}
function currentSoles(figure){
  const pair=cache.get(figure)??soles(figure),off=figure.finalPose?.socks
  if(!off?.length||!figure.sockSoles)return pair
  return pair.map((sole,i)=>off.includes(sides[i])?figure.sockSoles[i]:sole)
}
function soleY(sole,{q:[x,y,z,w],p}){
  const a=2*(x*y+w*z),b=1-2*(x*x+z*z),c=2*(y*z-w*x)
  let low=Infinity
  for(let i=0;i<sole.length;i+=3)low=Math.min(low,a*sole[i]+b*sole[i+1]+c*sole[i+2])
  return p[1]+low
}
// Read the authored barefoot support from the same foot/toe balls as
// the path planner. Shoe pitch changes the support point substantially.
function supportWeight(rig,pose,P){
  if(Number.isFinite(pose.floorWeight))return pose.floorWeight
  if(!pose.senseGround)return 0
  let saved=supportCache.get(rig)
  if(!saved){
    const samples=[]
    let floor=Infinity
    for(const [name,x,y,z,r] of rig.json.balls||[]){
      if(!/^(left|right)(Foot|Toes)$/.test(name))continue
      samples.push({name,r,v:sub([x,y,z],rig.at[name].pos)})
      floor=Math.min(floor,y-r)
    }
    if(!samples.length)return 0
    saved={samples,floor};supportCache.set(rig,saved)
  }
  const frames={}
  for(const side of sides){
    const foot=side+'Foot',toes=side+'Toes',p=P[foot].p
    const q=mul(P[side+'LowerLeg'].q,pose.bones?.[foot]||I)
    frames[foot]={p,q}
    frames[toes]={p:add(p,rotate(q,rig.rest[toes])),q:mul(q,pose.bones?.[toes]||I)}
  }
  for(const {name,v,r} of saved.samples){
    const {p,q}=frames[name]
    if(p[1]+rotate(q,v)[1]-r<=saved.floor+.012)return 1
  }
  return 0
}

function crossing(P,sign){
  const left=profile(P,'left',0),right=profile(P,'right',1)
  let gap=0
  for(const a of left)for(const b of right){
    const r=a[3]+b[3]+.003
    const sq=r*r-(a[0]-b[0])**2-(a[1]-b[1])**2
    if(sq>0)gap=Math.max(gap,Math.sqrt(sq)-sign*(a[2]-b[2]))
  }
  return Math.min(.060,gap)
}
function lowerPair(figure){
  const pair=[sheet(),sheet()]
  for(const m of figure.outfit.scene.children){
    if(!m.isSkinnedMesh||!/^(stockings|leg_lace|leg_ribbons|shoes|shoe_straps|buckles)(_mesh)?$/.test(m.name))continue
    for(const [j,s] of pair.entries())append(s,m,(i,p)=>+(p.getX(i)<0)===j&&p.getY(i)<.381)
  }
  if(pair[1].faces.length)pair[1].tree=tree(pair[1].faces)
  pairsCache.set(figure,pair)
  return pair
}
function touching(left,right){
  const test=[.36,.48,.8],near=[]
  let lo=Infinity,hi=-Infinity
  for(const v of left.points)lo=Math.min(lo,v.p[0])
  for(const v of right.points)hi=Math.max(hi,v.p[0])
  if(lo>hi+.0024)return false
  copyWorld(left.points);copyWorld(right.points)
  refit(right.tree)
  for(const a of left.faces){
    box(a)
    near.length=0
    collect(a,right.tree,.0024,near)
    for(const b of near)if(depth(a,b,test,.0024)>0&&depth(b,a,test,.0024)>0)return true
  }
  return false
}
function clearance(left,right,origin,n){
  const up=[0,1,0],u=cross(up,n)
  project(left,origin,u,up,n,false)
  project(right,origin,u,up,n)
  let gap=0
  for(const face of left.faces){
    box(face)
    gap=required(face,right.tree,.0016,gap)
  }
  return gap
}
// At a change of support the heel can brush the neighbouring ankle
// even while the two shins are clear. Check the dressed surfaces with
// their actual straps and ribbons, then share the impulse between the
// two links, preferentially letting the unloaded foot give way.
export function bootContact(figure,solution){
  const {motion:{soles},rig}=figure
  if(!soles||figure.finalPose.socks?.length)return solution
  let P=figure.placed
  const [dx,dy,dz]=sub(P.leftFoot.p,P.rightFoot.p)
  // Crossed ankles can be wide apart while the shins meet halfway up.
  if(dx>.21||Math.abs(dz)>.34||Math.abs(dy)>.32)return solution
  const a=profile(P,'left',0),b=profile(P,'right',1)
  if(!a.some(p=>b.some(q=>(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2<(p[3]+q[3]+.032)**2)))return solution
  const [L,R]=pairsCache.get(figure)??lowerPair(figure)
  if(!R.tree)return solution
  const t=ramp(dx,.009,.091),z=Math.sign(dz)||1
  const n=unit([t,0,(1-t)*z])
  // A heel already resting under a thigh cannot yield to another boot.
  const share=soles.leftHeel&&!soles.rightHeel?0:soles.rightHeel&&!soles.leftHeel?1:.22+.56*ramp(dy,-.095,.095)
  let push=0
  for(let pass=0;pass<6;pass++){
    figure.skin(solution)
    read(L);read(R)
    if(!touching(L,R))break
    let gap=clearance(L,R,P.hips.p,n)
    if(gap>.095){
      // In a deep fold the contacting faces can already have passed
      // a projected edge. Choose the shortest admissible exit.
      for(const d of [[1,0,0],[0,0,z]]){
        const need=clearance(L,R,P.hips.p,d)
        if(need<gap){gap=need;n.splice(0,3,...d)}
      }
    }
    if(gap<.000025||gap>.11||push>.097)break
    const bones={...figure.finalPose.bones}
    const step=Math.min(gap,.065)
    push+=step
    for(let j=0;j<2;j++){
      const s=sides[j],k=s+'LowerLeg',f=s+'Foot'
      const limb=sub(P[f].p,P[k].p),axis=unit(limb),d=dot(axis,n)
      const slide=scale(sub(n,scale(axis,d)),step*(share-j)/Math.max(.62,1-d*d))
      const q=mul(between(limb,add(limb,slide)),P[k].q)
      bones[k]=mul(undo(P[s+'UpperLeg'].q),q)
      bones[f]=mul(mul(undo(q),P[k].q),bones[f]||I)
    }
    figure.finalPose={...figure.finalPose,bones}
    solution=rig.solve(figure.finalPose)
    P=figure.placed=rig.place(solution)
  }
  if(push){
    soles.pairMm=1000*push
    soles.low=Math.min(...cache.get(figure).map((mesh,i)=>soleY(mesh,P[sides[i]+'Foot'])))
    soles.lift=Math.max(0,-soles.low)
  }
  return solution
}
export function footContact(figure,solution){
  const {motion,rig,placed:P}=figure
  motion.soles=null
  if(!motion.enabled||motion.footContact===false||!rig.json.shoes)return solution
  const mesh=currentSoles(figure)
  const ankles=sides.map(s=>P[s+'Foot'])
  const low=mesh.map((v,j)=>soleY(v,ankles[j]))
  const [dx,dy,dz]=sub(ankles[0].p,ankles[1].p)
  const knees=sub(P.leftLowerLeg.p,P.rightLowerLeg.p)
  const folding=ramp(knees[0],.15,.22)*ramp(rig.at.hips.pos[1]-P.hips.p[1],.05,.145)
  const bent=folding*ramp(Math.abs(dz),.035,.080)*ramp(Math.abs(dz),.225,.15)
  const close=ramp(Math.abs(dz),.220,.073)*ramp(Math.abs(dy),.17,.09)
  // A rolling IK solve already separates the two knees and anchors a
  // point of the shoe. Don't move both ankles a second time based on
  // their centre distance. Exact boot contact still runs after this.
  const free=1-(figure.finalPose.rollingStance||0)
  const lateral=free*close*(1-bent)*Math.max(0,.088-dx)*ramp(dx,.018,.045)
  const collision=bent?free*bent*Math.sign(dz)*crossing(P,Math.sign(dz)):0
  const xfer=free*folding*ramp(Math.abs(dx),.213,.100)*ramp(Math.abs(dz),.008,.074)*ramp(Math.abs(dz),.220,.156)
  const acute=ramp((P.leftLowerLeg.p[2]+P.rightLowerLeg.p[2]-ankles[0].p[2]-ankles[1].p[2])*.5,.02,.095)
  const yaw=-xfer*acute*17
  const pitch=xfer*(1-acute)*18
  const fore=Math.sign(dz)*Math.max(Math.abs(collision),xfer*(.063-.015*acute))
  let pose=figure.finalPose
  const weight=ramp(low[0]-low[1],-.03,.03)
  if(Math.abs(fore)+lateral+Math.abs(yaw)+pitch>1e-5){
    const bones={...pose.bones}
    for(let j=0;j<2;j++){
      const name=sides[j],k=name+'LowerLeg',f=name+'Foot',thigh=P[name+'UpperLeg']
      const leg=sub(P[f].p,P[k].p),axis=unit(leg)
      const push=[lateral*(weight-j),0,fore*(.5-j)]
      const projected=sub(push,scale(axis,dot(push,axis)))
      const delta=between(leg,add(leg,projected))
      const next=mul(delta,P[k].q)
      bones[k]=mul(undo(thigh.q),next)
      const tip=(j===0)===(dz>0)?-pitch*.65:pitch
      const foot=mul(around([1,0,0],tip),around([0,1,0],j?-yaw:yaw))
      bones[f]=mul(mul(undo(next),mul(foot,P[k].q)),pose.bones?.[f]||I)
      low[j]=soleY(mesh[j],{p:add(P[k].p,rotate(delta,leg)),q:mul(foot,P[f].q)})
    }
    pose={...pose,bones}
  }
  // A bounded unilateral floor constraint, never pull an airborne pose
  // toward the floor. Translate the root so both legs keep their lengths.
  const lift=Math.min(.008,Math.max(0,-Math.min(...low)))
  motion.soles={lateral,fore,lift,low:Math.min(...low),support:supportWeight(rig,figure.finalPose,P)}
  if(pose===figure.finalPose)return solution
  figure.finalPose=pose
  const next=rig.solve(pose)
  figure.placed=rig.place(next)
  return next
}

// Only both low, nearly horizontal shins can take over support from the
// soles. Sample the actual deformed knee surface, including the moving
// patella, so the same constraint works through a transition or an edit.
function weightOnKnees(figure){
  const P=figure.placed
  let high=0,rise=0
  for(const s of sides){
    const k=P[s+'LowerLeg'].p,f=P[s+'Foot'].p
    high=Math.max(high,k[1])
    rise=Math.max(rise,Math.abs(k[1]-f[1]))
  }
  return ramp(high,.235,.153)*ramp(rise,.127,.032)
}
function kneeHeight(figure){
  let patch=kneesCache.get(figure)
  if(!patch){
    const m=figure.outfit.scene.children.find(m=>/^stockings(_mesh)?$/.test(m.name))
    if(!m)return Infinity
    const p=m.geometry.attributes.position,y=figure.rig.at.leftLowerLeg.pos[1],points=[]
    for(let i=0;i<p.count;i++){
      const h=p.getY(i)-y
      if(h>-.327&&h<.138)points.push({i,p:[0,0,0]})
    }
    const trims=[]
    for(const m of figure.outfit.scene.children){
      if(!m.isSkinnedMesh||!/^(stockings|leg_lace|leg_ribbons)(_mesh)?$/.test(m.name))continue
      const p=m.geometry.attributes.position,points=[]
      for(let i=0;i<p.count;i++)if(p.getY(i)<.178)points.push({i,p:[0,0,0],side:+(p.getX(i)<0)})
      if(points.length)trims.push({m,points})
    }
    patch={m,points,trims}
    kneesCache.set(figure,patch)
  }
  readVertices(patch.m,patch.points)
  let h=Infinity
  for(const {p} of patch.points)h=Math.min(h,p[1])
  return h
}
function ankles(figure){
  const patch=kneesCache.get(figure),lowest=[Infinity,Infinity]
  if(patch)for(const {m,points} of patch.trims){
    readVertices(m,points)
    for(const {p,side} of points)lowest[side]=Math.min(lowest[side],p[1])
  }
  return lowest
}

// Once weight is on both knees the free lower leg pivots about the knee
// until either the boot trim or the shoe bears weight. In the first case
// continue around the ankle pivot until the shoe also reaches the floor.
export function settleShins(figure,solution){
  const {motion,placed:P,rig}=figure,soles=motion.soles
  if(!soles)return solution
  const support=soles.kneeLoad=weightOnKnees(figure)
  if(!support)return solution
  figure.skin(solution)
  const target=kneeHeight(figure),mesh=currentSoles(figure)
  const ankle=ankles(figure)
  const low=[],pose=figure.finalPose
  let bones
  for(let j=0;j<2;j++){
    const s=sides[j],k=s+'LowerLeg',f=P[s+'Foot'],thigh=P[s+'UpperLeg']
    // Only settle the loaded shin. A shoe that is rolling off the floor
    // must be able to leave it before the opposite knee lifts.
    const w=support*(1-(pose.swingFoot?.[j]||0))
    const v=sub(f.p,P[k].p),axis=unit(cross(v,[0,-1,0]))
    const floor=(angle,toe=0)=>{
      const q=around(axis,angle)
      return soleY(mesh[j],{p:add(P[k].p,rotate(q,v)),q:mul(around(axis,angle+toe),f.q)})
    }
    low.push(floor(0))
    // The ankle trim can be lower than the kneecap before the knee
    // touches. Roll onto the toe as soon as the trim would bear load.
    // Waiting for the knee to land left the shoe in midair and turned
    // the whole ankle in the single frame of the support change.
    const bearing=Math.min(target,ankle[j]-.002)
    if(low[j]<=bearing+.00005)continue
    let a=0,b=8.5
    for(let i=0;i<13;i++){
      const c=(a+b)*.5
      if(floor(c)>target)a=c
      else b=c
    }
    const lever=Math.max(.18,Math.hypot(v[0],v[2]))
    const room=Math.max(0,ankle[j]-target-.002)
    const angle=Math.min((a+b)*.5,room/lever*180/Math.PI)
    a=0;b=8
    for(let i=0;i<11;i++){
      const c=(a+b)*.5
      if(floor(angle,c)>bearing)a=c
      else b=c
    }
    const toe=w*(a+b)*.5
    low[j]=floor(w*angle,toe)
    bones??={...pose.bones}
    bones[k]=mul(undo(thigh.q),mul(around(axis,w*angle),P[k].q))
    bones[s+'Foot']=mul(around(rotate(undo(P[k].q),axis),toe),bones[s+'Foot']||I)
  }
  if(!bones)return solution
  soles.low=Math.min(...low)
  figure.finalPose={...pose,bones}
  const next=rig.solve(figure.finalPose)
  figure.placed=rig.place(next)
  return next
}
export function supportPlane(figure){
  const {placed:P,motion:{soles}}=figure
  if(!soles)return
  const w=Math.max(soles.kneeLoad||0,soles.support)
  const close=Math.min(P.leftLowerLeg.p[1],P.rightLowerLeg.p[1])-w*Math.max(0,soles.low)<.30
  const knee=close?kneeHeight(figure):Infinity
  const h=close?Math.min(knee,soles.low,...ankles(figure)):soles.low
  // Transfer support continuously to the first loaded contact. Preserve
  // deliberate flight and the height of free, manually posed characters.
  const lift=soles.groundShift=Math.max(-h,soles.lift-w*Math.max(0,h))
  if(soles.kneeLoad){
    soles.kneeLift=lift
    soles.kneeGap=knee+lift
  }
}
function heelMeshes(figure){
  const probes=sides.map(()=>({leg:sheet(),boot:sheet()}))
  for(const m of figure.outfit.scene.children){
    if(!m.isSkinnedMesh)continue
    const key=m.name.replace(/_mesh$/,'')
    for(let j=0;j<2;j++){
      const {leg,boot}=probes[j]
      const each=(i,p)=>+(p.getX(i)<0)===j
      if(key==='skin_shapes')append(leg,m,(i,p)=>each(i,p)&&p.getY(i)>.635&&p.getY(i)<.972)
      if(['shoes','buckles','shoe_straps'].includes(key))append(boot,m,each)
    }
  }
  for(const {leg} of probes)if(leg.faces.length)leg.tree=tree(leg.faces)
  heelsCache.set(figure,probes)
  return probes
}
// A hard heel can touch the back of the thigh while the folded knee
// is still airborne. Restrict flexion at actual heel contact. The whole
// lower limb pivots and retains the rig's knee centre and ankle pose.
export function heelContact(figure,solution){
  const {motion,placed:P,rig}=figure,soles=motion.soles
  if(!soles)return solution
  let probes,bones
  const mesh=currentSoles(figure),pose=figure.finalPose
  for(let j=0;j<2;j++){
    if(pose.socks?.includes(sides[j]))continue
    const side=sides[j],k=side+'LowerLeg',ankle=P[side+'Foot'],upper=P[side+'UpperLeg']
    const K=P[k].p,up=unit(sub(upper.p,K)),down=unit(sub(ankle.p,K))
    if(dot(up,down)<.55)continue
    if(!probes){
      figure.skin(solution)
      probes=heelsCache.get(figure)??heelMeshes(figure)
    }
    const {leg,boot}=probes[j]
    if(!leg.tree||!boot.faces.length)continue
    const v=unit(add(up,down)),n=unit(sub(down,up)),h=unit(cross(v,n))
    read(leg);read(boot)
    project(leg,K,h,v,n);project(boot,K,h,v,n)
    let angle=0
    for(let pass=0;pass<7;pass++){
      const c=Math.cos(angle),s=Math.sin(angle)
      if(pass)for(const pt of boot.points){
        pt.xyz[1]=c*pt.baseV-s*pt.baseD
        pt.xyz[2]=c*pt.baseD+s*pt.baseV
      }
      let step=0
      for(const face of boot.faces){
        box(face)
        const lever=Math.max(.16,(face.v+face.V)*.5)
        const d=required(face,leg.tree,.0012,step*lever)
        step=Math.max(step,d/lever)
      }
      if(step<.000025)break
      angle=Math.min(.28,angle+step*.985)
    }
    if(!angle)continue
    const q=around(h,angle*180/Math.PI)
    bones??={...pose.bones}
    bones[k]=mul(undo(upper.q),mul(q,P[k].q))
    const low=soleY(mesh[j],{p:add(K,rotate(q,sub(ankle.p,K))),q:mul(q,ankle.q)})
    soles[side+'Heel']=angle*180/Math.PI
    soles.low=Math.min(soles.low,low)
    soles.lift=Math.max(soles.lift,-low)
  }
  if(!bones)return solution
  figure.finalPose={...pose,bones}
  const next=rig.solve(figure.finalPose)
  figure.placed=rig.place(next)
  return next
}

// Rigid floor displacement is common to every body point. Apply it after
// the leg and palm passes, before updating world-space trim and hair.
export function ground(figure,solution){
  const soles=figure.motion?.soles
  if(!soles||!figure.motion.enabled||!figure.outfit?.scene.visible)return
  const lift=soles.groundShift??soles.lift
  if(Math.abs(lift)<1e-6)return
  const d=[0,lift,0]
  const pose=figure.finalPose
  figure.finalPose={...pose,hips:add(pose.hips||[0,0,0],d)}
  solution.shift.hips=add(solution.shift.hips,d)
  figure.nodes.hips.position.fromArray(solution.shift.hips)
  figure.scene.updateMatrixWorld(true)
  figure.placed=figure.rig.place(solution)
  figure.motion.capsules=colliders(figure.rig,figure.placed)
}

// A rear hem can still rest on an upturned heel when the knees descend.
export function heelSupport(figure){
  if(!figure.motion.soles||figure.motion.footContact===false)return 0
  const P=figure.placed
  let support=0
  for(const side of sides){
    const f=P[side+'Foot']
    const up=rotate(f.q,[0,-1,0])[1]
    support=Math.max(support,ramp(up,.5,.80)*ramp(P.hips.p[1]-f.p[1],.325,.270))
  }
  return support
}
