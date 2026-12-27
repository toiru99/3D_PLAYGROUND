// Contact between the two real pleated layers and their lace. A folded
// pleat is much narrower than a simulation cell. Work on its render mesh,
// welding only copies of the same point on a UV or normal seam.
const cache=new WeakMap()
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=a=>{const inv=1/(Math.sqrt(dot(a,a))||1);return a.map(x=>x*inv)}
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
function vertices(mesh,rest,begin,end,out){
  const {position:p,skinIndex,skinWeight}=mesh.geometry.attributes
  const weld=new Map(),byIndex=[]
  for(let i=begin;i<end;i++){
    const j=i*3,x=rest[j],y=rest[j+1],z=rest[j+2]
    const key=x+','+y+','+z
    let v=weld.get(key)
    if(!v){
      const n=unit([x,.055,1.45*(z-.022)])
      v={p,i,mesh,si:skinIndex.array,sw:skinWeight.array,rest:[x,y,z],dir:n,
        xyz:[0,0,0],normal:[0,0,0],ids:[],near:[],raise:0,step:0,hold:0,moved:0}
      weld.set(key,v);out.push(v)
    }
    v.ids.push(j);byIndex[i]=v
  }
  return byIndex
}
function faces(mesh,lookup,start,end){
  const a=mesh.geometry.index.array,tri=[]
  for(let i=3*start;i<3*end;i+=3){
    const q=[lookup[a[i]],lookup[a[i+1]],lookup[a[i+2]]]
    const low=[],high=[]
    for(let k=0;k<3;k++){
      low[k]=Math.min(q[0].rest[k],q[1].rest[k],q[2].rest[k])
      high[k]=Math.max(q[0].rest[k],q[1].rest[k],q[2].rest[k])
    }
    tri.push({q,low,high})
  }
  return tri
}
// A frame's static half of a contact query. Store six bounds per face
// without rounding the skinned coordinates back to single precision.
function boxes(faces){
  return {faces,limits:new Float64Array(6*faces.length)}
}
function refit({faces,limits}){
  for(let i=0,k=0;i<faces.length;i++,k+=6){
    const t=faces[i],a=t[0].xyz,b=t[1].xyz,c=t[2].xyz
    limits[k]=Math.min(a[0],b[0],c[0]);limits[k+1]=Math.max(a[0],b[0],c[0])
    limits[k+2]=Math.min(a[1],b[1],c[1]);limits[k+3]=Math.max(a[1],b[1],c[1])
    limits[k+4]=Math.min(a[2],b[2],c[2]);limits[k+5]=Math.max(a[2],b[2],c[2])
  }
}
function prepare(figure){
  const base={},meshes={}
  figure.outfit.scene.traverse(m=>{
    if(!m.isSkinnedMesh)return
    const key=m.name.replace(/_mesh$/,'')
    if(key!=='skirt'&&key!=='skirt_lace')return
    meshes[key]=m
    base[key]=figure.clearance.parts.find(a=>a.attr===m.geometry.attributes.position).rest
  })
  const {skirt,skirt_lace:lace}=meshes
  // The topology is that of clothes/skirt.py in release clothes.glb.
  if(!skirt||!lace||skirt.geometry.index.count!==3902*3||lace.geometry.index.count!==2898*3)return null
  const top=[],low=[]
  const A=vertices(skirt,base.skirt,616,2091,top)
  const B=vertices(skirt,base.skirt,2091,3717,low)
  const C=vertices(lace,base.skirt_lace,0,1095,top)
  const D=vertices(lace,base.skirt_lace,1095,2247,low)
  // Include the underside of the turned first hem. The two long lining
  // strips inside the waistband are stitched through both layers.
  const hem=faces(skirt,A,2208,2372)
  const outer=[...faces(skirt,A,896,1880),...hem,...faces(lace,C,0,1410)]
  const under=[...faces(skirt,B,2372,3902),...faces(lace,D,1410,2898)]
  const links=[],bottom=boxes(under.map(t=>t.q))
  for(let i=0;i<under.length;i++)under[i].index=i
  for(const a of outer){
    const others=[],lo=a.low,hi=a.high
    for(const {index,low:b,high:c} of under){
      if(lo[0]>c[0]+.018||lo[1]>c[1]+.018||lo[2]>c[2]+.018||
        hi[0]<b[0]-.018||hi[1]<b[1]-.018||hi[2]<b[2]-.018)continue
      others.push(index)
    }
    if(others.length)links.push({q:a.q,others:new Uint32Array(others),lift:0})
  }
  for(const a of top)for(const b of top){
    const x=a.rest[0]-b.rest[0],y=a.rest[1]-b.rest[1],z=a.rest[2]-b.rest[2]
    const d=x*x+y*y+z*z
    if(d<.0016)a.near.push({v:b,w:smooth((.04-Math.sqrt(d))/.035)})
  }
  const lining=[],facing=[]
  for(const [v,start,n] of [[A,896,164],[B,2372,170]]){
    const inner=faces(skirt,v,start+6*n,start+8*n),shell=faces(skirt,v,start,start+6*n)
    for(const a of shell){a.index=facing.length;facing.push(a.q)}
    for(const b of inner){
      const match=[]
      for(const a of shell){
        if(a.low.some((x,i)=>x>b.high[i]+.014||a.high[i]<b.low[i]-.014))continue
        match.push(a.index)
      }
      if(match.length)lining.push({B:b.q,match:new Uint32Array(match)})
    }
  }
  const returns=new Set(hem.map(t=>t.q))
  const folded=links.filter(a=>returns.has(a.q))
  return {skirt,lace,links,folded,top,upper:A,low,lining,bottom,facing:boxes(facing)}
}

// Position plus the transform of a unit material displacement. The latter
// also gives the inverse scale for moving the bind position after solving.
function skin(v){
  const {mesh,p,i,si,sw,xyz,dir,normal}=v,M=mesh.skeleton.boneMatrices
  const x=p.array[3*i],y=p.array[3*i+1],z=p.array[3*i+2]
  let X=0,Y=0,Z=0,u=0,h=0,w=0
  for(let j=i*4;j<i*4+4;j++){
    const s=sw[j],k=16*si[j]
    if(!s)continue
    X+=s*(M[k]*x+M[k+4]*y+M[k+8]*z+M[k+12])
    Y+=s*(M[k+1]*x+M[k+5]*y+M[k+9]*z+M[k+13])
    Z+=s*(M[k+2]*x+M[k+6]*y+M[k+10]*z+M[k+14])
    u+=s*(M[k]*dir[0]+M[k+4]*dir[1]+M[k+8]*dir[2])
    h+=s*(M[k+1]*dir[0]+M[k+5]*dir[1]+M[k+9]*dir[2])
    w+=s*(M[k+2]*dir[0]+M[k+6]*dir[1]+M[k+10]*dir[2])
  }
  const inv=v.inv=1/(Math.sqrt(u*u+h*h+w*w)||1)
  xyz[0]=X;xyz[1]=Y;xyz[2]=Z
  normal[0]=u*inv;normal[1]=h*inv;normal[2]=w*inv
  v.raise=0;v.step=0
}

// Minimum signed separation over the intersection of two projected
// triangles. It occurs at a vertex in the opposing face or at one of the
// nine projected edge intersections. No need to sample a long thin fold.
const U=new Float64Array(6),V=new Float64Array(6),H=new Float64Array(6)
// In the chart used by depth(), the signed distance to a triangle
// plane is affine. If the whole other triangle clears the plane, no
// edge or vertex in its footprint can contribute a constraint.
const plane=new Float64Array(4)
export function setPlane(T,n,margin){
  const p=T[0].xyz,q=T[1].xyz,r=T[2].xyz
  const a=q[0]-p[0],b=q[1]-p[1],c=q[2]-p[2]
  const d=r[0]-p[0],e=r[1]-p[1],f=r[2]-p[2]
  const x=b*f-c*e,y=c*d-a*f,z=a*e-b*d
  const div=n[0]*x+n[1]*y+n[2]*z
  if(Math.abs(div)<1e-11)return false
  const u=plane[0]=x/div,v=plane[1]=y/div,w=plane[2]=z/div
  plane[3]=p[0]*u+p[1]*v+p[2]*w+margin
  return true
}
export function belowPlane(T){
  const u=plane[0],v=plane[1],w=plane[2],d=plane[3]
  const a=T[0].xyz,b=T[1].xyz,c=T[2].xyz
  return a[0]*u+a[1]*v+a[2]*w<d && b[0]*u+b[1]*v+b[2]*w<d && c[0]*u+c[1]*v+c[2]*w<d
}
function abovePlane(T){
  const u=plane[0],v=plane[1],w=plane[2],d=plane[3]
  const a=T[0].xyz,b=T[1].xyz,c=T[2].xyz
  return a[0]*u+a[1]*v+a[2]*w>d && b[0]*u+b[1]*v+b[2]*w>d && c[0]*u+c[1]*v+c[2]*w>d
}
export function depth(A,B,n,margin=.0014){
  let amin=1e6,bmax=-1e6
  const x=n[0],y=n[1],z=n[2]
  const a=Math.abs(y)<.86 ? z : -y,b=Math.abs(y)<.86 ? 0 : x,c=Math.abs(y)<.86 ? -x : 0
  const d=y*c-z*b,e=z*a-x*c,f=x*b-y*a
  for(let i=0;i<6;i++){
    const p=i<3?A[i].xyz:B[i-3].xyz,h=H[i]=x*p[0]+y*p[1]+z*p[2]
    if(i<3)amin=Math.min(amin,h)
    else bmax=Math.max(bmax,h)
    U[i]=a*p[0]+b*p[1]+c*p[2];V[i]=d*p[0]+e*p[1]+f*p[2]
  }
  if(bmax+margin<amin)return 0
  // Disjoint projected intervals cannot contain overlapping triangles.
  // Keep near misses for the original barycentric/edge calculation.
  if(Math.max(U[0],U[1],U[2])+1e-10<Math.min(U[3],U[4],U[5])||
     Math.max(U[3],U[4],U[5])+1e-10<Math.min(U[0],U[1],U[2])||
     Math.max(V[0],V[1],V[2])+1e-10<Math.min(V[3],V[4],V[5])||
     Math.max(V[3],V[4],V[5])+1e-10<Math.min(V[0],V[1],V[2]))return 0
  let need=0
  for(let k=0;k<=3;k+=3){
    const a=U[k+1]-U[k],b=V[k+1]-V[k],c=U[k+2]-U[k],d=V[k+2]-V[k]
    const den=a*d-b*c
    if(Math.abs(den)<1e-12)continue
    for(let i=3-k;i<6-k;i++){
      const u=U[i]-U[k],v=V[i]-V[k],s=(u*d-v*c)/den,t=(a*v-b*u)/den
      if(s<0||t<0||s+t>1)continue
      const gap=H[i]-H[k]-s*(H[k+1]-H[k])-t*(H[k+2]-H[k])
      need=Math.max(need,margin+(k?-gap:gap))
    }
  }
  for(let i=0;i<3;i++){
    const j=(i+1)%3,a=U[j]-U[i],b=V[j]-V[i]
    for(let k=3;k<6;k++){
      const l=k===5?3:k+1,c=U[l]-U[k],d=V[l]-V[k]
      const den=a*d-b*c
      if(Math.abs(den)<1e-12)continue
      const u=U[k]-U[i],v=V[k]-V[i],s=(u*d-v*c)/den,t=(u*b-v*a)/den
      if(s<0||s>1||t<0||t>1)continue
      need=Math.max(need,margin+H[k]+t*(H[l]-H[k])-H[i]-s*(H[j]-H[i]))
    }
  }
  return need
}

export function finishLining(figure,refreshed=false){
  const state=cache.get(figure)
  if(!state)return
  if(refreshed){
    // The leg and floor constraints act on the final skinned vertices.
    // Bring these positions back into the pressure solve without applying
    // any of the previous step's inertial forces again.
    for(const p of state.low)skin(p)
    for(const p of state.top){skin(p);p.moved=0}
  }
  return lineSheet(figure,state,refreshed)
}

function separate(link,{limits,faces},pass,loaded){
  const {q:A,others}=link
  // Only the top layer moves between passes. An unchanged triangle has
  // exactly the previous lift, including any unresolved residual contact.
  if(pass && A[0].moved!==pass && A[1].moved!==pass && A[2].moved!==pass){
    if(link.lift<=1e-6)return false
    for(const v of A)v.step=Math.max(v.step,Math.min(.012,link.lift))
    return true
  }
  const p=A[0].xyz,q=A[1].xyz,r=A[2].xyz
  const x=Math.min(p[0],q[0],r[0])-.003,X=Math.max(p[0],q[0],r[0])+.003
  const y=Math.min(p[1],q[1],r[1])-.003,Y=Math.max(p[1],q[1],r[1])+.003
  const z=Math.min(p[2],q[2],r[2])-.003,Z=Math.max(p[2],q[2],r[2])+.003
  let lift=0
  const planar=setPlane(A,A[0].normal,-.00140001)
  for(let j=0;j<others.length;j++){
    const i=others[j],k=i*6
    if(limits[k+1]<x||limits[k]>X||limits[k+3]<y||limits[k+2]>Y||
       limits[k+5]<z||limits[k+4]>Z)continue
    if(planar&&belowPlane(faces[i]))continue
    // A raised thigh can rotate a return completely past a neighbour's
    // local chart. On refit require overlap on both sides of the sheet.
    const t=depth(A,faces[i],A[0].normal,loaded?.00045:.0014)
    if(t>lift&&(!loaded||depth(faces[i],A,A[0].normal,.00045)>0))lift=t
  }
  link.lift=lift
  if(lift>1e-6)for(const v of A)v.step=Math.max(v.step,Math.min(.012,lift))
  return lift>1e-6
}

export function layers(figure,dt,closing=false,loaded=false){
  let sheet=cache.get(figure)
  if(sheet===undefined){sheet=prepare(figure);cache.set(figure,sheet)}
  if(!sheet)return
  const {skirt,lace,links,top,low}=sheet
  skirt.skeleton.update();lace.skeleton.update()
  for(const v of low)skin(v)
  for(const v of top){skin(v);v.moved=0}
  refit(sheet.bottom)
  const stats=closing?figure.motion.layers:{active:0,maxMm:0}
  figure.motion.layers=stats
  const fade=dt>0?Math.exp(-dt*32):0
  const changed=distribute(sheet,links,stats,fade,closing,loaded)
  if(loaded)return changed?sheet.upper:null
  // The lift need not be the same on the two lips of a knife pleat.
  // Pass the current world-space positions to the local fold solver.
  if(stats.maxMm>0)return sheet.upper
}
function distribute(sheet,links,stats,fade,hem,loaded=false){
  const {top}=sheet
  let changed=false
  for(let pass=0;pass<3;pass++){
    let active=0
    for(const link of links)if(separate(link,sheet.bottom,pass,loaded))active++
    if(!pass)stats[loaded?'refit':hem?'folded':'active']=active
    if(!active && (pass||hem))break
    for(const v of top)if(v.step>0){
      const step=v.step
      for(const {v:w,w:f} of v.near)w.raise=Math.max(w.raise,step*f)
      v.step=0
    }
    for(const v of top){
      const t=Math.min(.018-(v.total||0),pass?v.raise:Math.max(v.raise,v.hold*fade))
      v.raise=0
      if(t<.00001)continue
      v.moved=pass+1
      for(let k=0;k<3;k++)v.xyz[k]+=t*v.normal[k]
      v.total=(v.total||0)+t
    }
  }
  for(const v of top){
    const shift=v.total||0
    v.hold=hem?Math.min(.018,v.hold+shift):shift
    if(!shift)continue
    changed=true
    v.total=0
    for(const j of v.ids)for(let k=0;k<3;k++)v.p.array[j+k]+=shift*v.inv*v.dir[k]
    stats.maxMm=Math.max(stats.maxMm,shift*1000)
  }
  return changed
}

// The lining has only two strips against six on the facing. Interpolated
// motion at its corners cannot follow a dent in the outer fabric. Keep the
// lining below the facing and propagate the correction along its seam.
function lineSheet(figure,state,refreshed){
  const touched=new Set()
  refit(state.facing)
  const {faces,limits}=state.facing
  for(const {B,match} of state.lining){
    const p=B[0].xyz,q=B[1].xyz,r=B[2].xyz
    const x=Math.min(p[0],q[0],r[0])-.002,X=Math.max(p[0],q[0],r[0])+.002
    const y=Math.min(p[1],q[1],r[1])-.002,Y=Math.max(p[1],q[1],r[1])+.002
    const z=Math.min(p[2],q[2],r[2])-.002,Z=Math.max(p[2],q[2],r[2])+.002
    let sink=0
    const planar=setPlane(B,B[0].normal,.00045001)
    for(let j=0;j<match.length;j++){
      const i=match[j],k=i*6
      if(limits[k+1]<x||limits[k]>X||limits[k+3]<y||limits[k+2]>Y||
         limits[k+5]<z||limits[k+4]>Z)continue
      if(planar&&abovePlane(faces[i]))continue
      sink=Math.max(sink,depth(faces[i],B,B[0].normal,.00045))
    }
    if(sink>0)for(const v of B){
      touched.add(v);v.sink=Math.max(v.sink||0,sink)
    }
  }
  let mm=0,saturated=false
  for(const v of touched){
    // Wide triangles have different skinning frames at their corners.
    // Allow for the projected loss of travel on the steep leg folds.
    const allowance=.21*v.sink
    if(allowance>.00066)saturated=true
    const t=Math.min(.014,v.inv*(v.sink+Math.min(.00066,allowance)))
    for(const j of v.ids)for(let k=0;k<3;k++)v.p.array[j+k]-=t*v.dir[k]
    for(let k=0;k<3;k++)v.xyz[k]-=t/v.inv*v.normal[k]
    mm=Math.max(mm,1000*t);v.sink=0
  }
  figure.motion.layers[refreshed?'supportedLining':'lining']={changed:touched.size,mm,saturated}
  // The turned edge shares vertices with the lining. Closing it against
  // its own face can take up the gap to the second layer. Carry the
  // local reaction through the fold, including the decorative lace.
  if(touched.size && state.folded.some(({q})=>q.some(v=>touched.has(v)))){
    refit(state.bottom)
    distribute(state,state.folded,figure.motion.layers,0,true)
  }
  return touched.size
}
