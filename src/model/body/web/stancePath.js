import {follow,mul,undo,size,sub} from './rules.js'
import {brakeStep} from './crossStep.js'
import {floorAnchor} from './soleTransfer.js'

// Support constraints are solved in space. The preferred edge of a
// rolling sole can change, and joints can reach their stops. Interpolate
// these *solutions* on a common path with bounded joint speeds, so the
// phase does not jump at either event. Source poses are never modified.
const I=[0,0,0,1]
const legs=['left','right'].flatMap(s=>['UpperLeg','LowerLeg','Foot'].map(n=>s+n))
const clamp=(v,l,h)=>Math.min(h,Math.max(l,v))
const dot=(q,r)=>q[0]*r[0]+q[1]*r[1]+q[2]*r[2]+q[3]*r[3]
const norm=v=>Math.hypot(...v)
function sum(q,weights){
  const out=[0,0,0,0]
  for(let i=0;i<q.length;i++){
    const k=dot(q[1],q[i])<0?-weights[i]:weights[i]
    for(let j=0;j<4;j++)out[j]+=k*q[i][j]
  }
  const l=norm(out)
  return out.map(x=>x/l)
}
function value(group,weights,bones){
  const p={bones:{},clothContact:true}
  const scalar=f=>weights.reduce((v,k,i)=>v+k*f(group[i]),0)
  p.hips=[0,1,2].map(k=>scalar(x=>x.hips[k]))
  for(const name of ['floorTrack','floorWeight','rollingStance','fold'])p[name]=scalar(x=>x[name]||0)
  p.swingFoot=[0,1].map(k=>scalar(x=>x.swingFoot?.[k]||0))
  for(const key of bones)p.bones[key]=sum(group.map(x=>x.bones[key]||I),weights)
  return p
}
function change(a,b){
  const q=mul(undo(a),b),v=q.slice(0,3),l=norm(v),k=l<1e-13?0:size(q)*(q[3]<0?-1:1)/l
  return v.map(x=>x*k)
}
// The angular velocity of a cubic B-spline is bounded by its adjacent
// control differences. Extend a loaded interval when a joint needs time
// to turn, then feather the neighbouring intervals in both directions.
function timing(points,duration){
  const n=points.length-1,nominal=duration/n
  const steps=[],prev={}
  for(let i=0;i<n;i++){
    let angle=0,accel=0
    for(const k of legs){
      const v=change(points[i].bones[k]||I,points[i+1].bones[k]||I)
      angle=Math.max(angle,norm(v))
      if(prev[k])accel=Math.max(accel,norm(sub(v,prev[k])))
      prev[k]=v
    }
    const dt=Math.sqrt(accel/1.9)*1000/60
    steps.push(Math.max(.82*nominal,angle*1000/323,dt))
    if(i)steps[i-1]=Math.max(steps[i-1],dt)
  }
  for(let i=1;i<n;i++)steps[i]=Math.max(steps[i],steps[i-1]*.855)
  for(let i=n-1;i>0;i--)steps[i-1]=Math.max(steps[i-1],steps[i]*.855)
  const time=[0],scale=Math.max(1,duration/steps.reduce((a,b)=>a+b,0))
  for(const step of steps)time.push(time.at(-1)+step*scale)
  return time
}
export function* makePath(way,plan){
  if(!plan.support||plan.stage||plan.via||plan.wish.keys||way.moves(plan.from,plan.t0)||
     !(plan.bridge||plan.transfer||plan.crossing||plan.lifting||plan.stepping||plan.flight))return
  const copy={...plan,plan:null,path:null},n=Math.max(12,Math.round(plan.T/34))
  const knots=[],names=new Set()
  for(let i=0;i<=n;i++){
    const raw=way.shown(copy,copy.t0+copy.T*i/n)
    const bones=follow(raw.bones||{},way.rig.arm)
    for(const k of Object.keys(bones))names.add(k)
    knots.push({...raw,bones,hips:raw.hips||[0,0,0],floorTrack:floorAnchor(way.rig,raw),floorWeight:raw.floorWeight??plan.support[i===0?0:1]})
    if(i%10===9)yield
  }
  if(!plan.flight)brakeStep(way,knots)
  const bones=[...names]
  const data=knots.map((q,i)=>i===0||i===n?q:value(knots.slice(i-1,i+2),[.25,.5,.25],bones))
  // Duplicate end controls for zero velocity at the exact source poses.
  const points=[data[0],...data,data[n]]
  const time=timing(points,plan.T)
  plan.T=time.at(-1)
  plan.path={time,points,bones,dest:plan.wish}
}
export function samplePath(path,t){
  const {points,time,bones}=path,n=time.length-1,target=t*time[n]
  let i=0
  while(i+1<n&&time[i+1]<=target)i++
  const h=time[i+1]-time[i],u=clamp((target-time[i])/h,0,1)
  const l=i===0?1:2*h/(time[i+1]-time[i-1])
  const r=i===n-1?1:2*h/(time[i+2]-time[i])
  const v=u+u*(1-u)*(l-1+(2-l-r)*u)
  const set=[points[Math.max(0,i-1)],points[i],points[i+1],points[Math.min(n,i+2)]]
  const a=(1-v)**3/6,d=v**3/6,b=(4-6*v*v+3*v**3)/6
  return value(set,[a,b,1-a-b-d,d],bones)
}
