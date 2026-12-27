// Only refine the two regular tubes of this garment. Append new samples
// without renumbering the existing hem, trim, or authored material bands.
export function refineStockings(mesh,knee){
  if(!/^stockings(_mesh)?$/.test(mesh.name))return
  const g=mesh.geometry,attr=g.attributes,p=attr.position,tri=g.index,step=40
  if(!tri||p.count!==3520||tri.count!==20160||g.groups.length)return
  const faces=Array.from(tri.array),samples=[]
  for(let a=0;a<tri.count;a+=6*step){
    const start=Math.min(faces[a],faces[a+5])
    if(Math.abs((p.getY(start)+p.getY(start+step))/2-knee)>.074)continue
    const off=p.count+samples.length-start
    // Two interpolating Catmull-Rom samples. Keep original cross sections
    // including the central width correction and the bent knee crease.
    for(const t of [1/3,2/3])for(let h=0;h<step;h++)
      samples.push({r:[-1,0,1,2].map(s=>start+h+s*step),
        w:[-t*(1-t)**2/2,1-2.5*t*t+1.5*t**3,t/2+2*t*t-1.5*t**3,-(1-t)*t*t/2]})
    for(let q=a;q<a+6*step;q+=6){
      const [i,j,k,l,m,n]=tri.array.subarray(q,q+6)
      if(j!==i+step||l!==i||m!==k||k!==n+step||Math.min(i,n)<start||Math.max(i,n)>=start+step)return
      // Leave all other face indices in place for trim masks registered
      // before or after wear(). Each mirrored tube keeps its own winding.
      const c=i+off,d=n+off,C=c+step,D=d+step
      faces[q+1]=c;faces[q+2]=faces[q+4]=d
      faces.push(c,C,D,c,D,d,C,j,k,C,k,D)
    }
  }
  if(samples.length!==1280)return
  const expand=(src,interp=true)=>{
    const d=src.itemSize,a=src.array,b=new a.constructor(a.length+d*samples.length)
    b.set(a)
    if(interp)for(let h=0;h<samples.length;h++){
      const {r,w}=samples[h]
      for(let j=0;j<d;j++)b[(p.count+h)*d+j]=w[0]*a[r[0]*d+j]+w[1]*a[r[1]*d+j]+w[2]*a[r[2]*d+j]+w[3]*a[r[3]*d+j]
    }
    return new src.constructor(b,d,src.normalized)
  }
  // Weight slots are sorted independently on every authoring ring. Match
  // by joint ID before blending and enforce the four influences per GLTF vertex.
  const I=expand(attr.skinIndex,false),W=expand(attr.skinWeight,false)
  for(let h=0;h<samples.length;h++){
    const {r,w}=samples[h],map=new Map()
    for(let s=0;s<4;s++)for(let c=r[s]*4;c<r[s]*4+4;c++){
      const bone=I.array[c]
      map.set(bone,(map.get(bone)||0)+W.array[c]*w[s])
    }
    const top=[...map].filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,4)
    const total=top.reduce((sum,e)=>sum+e[1],0)
    top.forEach(([bone,weight],j)=>{const k=(p.count+h)*4+j;I.array[k]=bone;W.array[k]=weight/total})
  }
  for(const [id,src] of Object.entries(attr))g.setAttribute(id,id==='skinIndex'?I:id==='skinWeight'?W:expand(src))
  for(const [id,list] of Object.entries(g.morphAttributes))g.morphAttributes[id]=list.map(x=>expand(x))
  g.setIndex(faces)
  g.boundingSphere=g.boundingBox=null
}
