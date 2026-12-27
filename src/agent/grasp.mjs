// Camera-independent minimum-error arm chain. Work in the rig's anatomical
// coordinates (including clavicle coupling) to stay on the same wrist branch
// when the desired palm passes near the opposite pole of a quaternion.
import {add,sub,mul,undo,toTurn,rotate,unit,cross,mirror,collar} from '../model/body/web/rules.js'
import {I,clamp} from './motor.mjs'
const scaled=(a,x)=>a.map(v=>x*v)
const bound=(x,limits)=>x.map((v,i)=>clamp(v,...limits[i]))
// Positive definite normal equations (small Levenberg term included).
function solve(d,r,compliance){
  const n=d.length
  const a=d.map((u,i)=>{
    const v=new Float64Array(n+1)
    for(let j=0;j<=i;j++){
      for(let k=0;k<u.length;k++)v[j]+=u[k]*d[j][k]
    }
    v[i]+=compliance
    for(let k=0;k<u.length;k++)v[n]-=u[k]*r[k]
    return v
  })
  for(let i=0;i<n;i++){
    for(let j=0;j<=i;j++){
      for(let k=0;k<j;k++)a[i][j]-=a[i][k]*a[j][k]
      if(i===j)a[i][i]=Math.sqrt(Math.max(1e-20,a[i][i]))
      else a[i][j]/=a[j][j]
    }
    for(let k=0;k<i;k++)a[i][n]-=a[i][k]*a[k][n]
    a[i][n]/=a[i][i]
  }
  const x=new Float64Array(n)
  for(let i=n-1;i>=0;i--){
    let b=a[i][n]
    for(let j=n-1;j>i;j--)b-=x[j]*a[j][i]
    x[i]=b/a[i][i]
  }
  return x
}
export function armGrip(j,p,side,basis,target,forward,palm,history){
  const prefix=side==='left'?1:-1
  const names=['UpperArm','LowerArm','Hand'].map(n=>side+n)
  const shoulder=side+'Shoulder'
  const {rig}=j
  const frames=names.map(n=>j.frame(n))
  const old=names.map(n=>j.read(p,n))
  const standard=q=>prefix>0?collar(q,rig.arm):mirror(collar(mirror(q),rig.arm))
  const rest=rig.rest
  const was=standard(toTurn(old[0],frames[0]))
  const other=mul(undo(was),p.bones[shoulder]??was)
  const parent=basis[rig.at[shoulder].parent].q
  const limits=names.flatMap(n=>['x','y','z'].map(k=>rig.json.limits[n][k]))
  const offset=scaled(rest[side+'MiddleProximal'],.68)
  const axis=unit(offset)
  const normal=scaled(unit(cross(offset,sub(rest[side+'IndexProximal'],rest[side+'LittleProximal']))),prefix)
  const fw=unit(forward),pa=unit(cross(cross(fw,palm),fw))
  const reference=bound(history?.angles??old.flat(),limits)
  const chest=basis.upperChest,invChest=undo(chest.q)
  const goalElbow=add(basis[shoulder].p,[prefix*.203,-.181,.133])
  function error(x,detail){
    const u=toTurn(x.slice(0,3),frames[0]),v=toTurn(x.slice(3,6),frames[1]),w=toTurn(x.slice(6,9),frames[2])
    const c=mul(standard(u),other)
    const q=mul(parent,u),l=mul(q,v),hand=mul(l,w)
    const root=add(basis[shoulder].p,rotate(mul(parent,c),rest[names[0]]))
    const elbow=add(root,rotate(q,rest[names[1]]))
    const wrist=add(elbow,rotate(l,rest[names[2]]))
    const point=add(wrist,rotate(hand,offset))
    // Reserve the dressed chest and sleeve radius inside the solve. A
    // straight line to the hand alone allows the elbow to cut through the
    // ribs; cloth contact would then displace the wrist after IK.
    const [ex,,ez]=rotate(invChest,sub(elbow,chest.p))
    const room=Math.max(0,.187-Math.hypot(ex,.93*ez))
    return [...sub(point,target),...scaled(sub(rotate(hand,axis),fw),.173*detail),
      ...scaled(sub(rotate(hand,normal),pa),.144*detail),.83*room,...scaled(sub(elbow,goalElbow),.027*detail),
      ...x.map((v,i)=>(v-reference[i])*(i<6?.000081:.000058)*detail)]
  }
  function refine(seed,count){
    let x=bound(seed,limits)
    for(let pass=0;pass<count;pass++){
      const detail=pass<count-2?1:.23
      const f=error(x,detail)
      if(pass>=count-2&&Math.hypot(f[0],f[1],f[2])<.00037)break
      const d=x.map((z,j)=>{
        const next=x.slice()
        next[j]+=.135
        return error(next,detail).map((v,i)=>(v-f[i])/.135)
      })
      const fixed=[]
      let delta=solve(d,f,pass>=count-2?2.7e-7:2.1e-7)
      // Remove only blocked degrees of freedom, solve the remaining columns.
      for(let k=0;k<3;k++){
        let hit=false
        for(let i=0;i<9;i++){
          if(fixed[i]||x[i]+delta[i]>=limits[i][0]&&x[i]+delta[i]<=limits[i][1])continue
          const step=clamp(x[i]+delta[i],...limits[i])-x[i]
          fixed[i]=true
          for(let j=0;j<f.length;j++)f[j]+=d[i][j]*step
          d[i].fill(0)
          x[i]+=step
          hit=true
        }
        if(!hit)break
        delta=solve(d,f,2.3e-7)
      }
      const max=Math.max(...delta.map(Math.abs))
      const step=Math.min(1,14/(max||1))
      x=bound(x.map((v,i)=>v+step*delta[i]),limits)
      if(max<.023&&pass<count-2)pass=count-3
    }
    const r=error(x,1)
    const displacement=Math.hypot(...r.slice(0,3))
    // Compare like for like after the same final projection. Avoid a
    // branch change for an elbow preference or imperceptible hand drift.
    return {x,displacement,loss:Math.hypot(...r.slice(0,10))+.55*displacement}
  }
  let best=refine(reference,history?.angles?9:14)
  if(best.displacement>.0025||best.loss>.022){
    // At the wrist swing limit an initially extended arm may not have a
    // descent direction. Retry from a flexed elbow, preserving the original
    // velocity prior, anatomical limits and the solved clavicle.
    const bent=refine([-25,-prefix*6,prefix*19,-88,prefix*17,-prefix*8,15,0,prefix*10],16)
    if(bent.loss+.002<best.loss)best=bent
  }
  const x=best.x
  if(history)history.angles=x.slice()
  for(const [i,k] of names.entries())j.write(p,k,x.slice(i*3,i*3+3),old[i])
  return x
}
