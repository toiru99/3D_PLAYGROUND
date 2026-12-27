// The body's glTF skin uses identity bind matrices, metres and relative
// morph targets. An offset in world space must pass through the inverse of
// the *blended* linear map, not a blend of inverses of the individual bones.
export function moveVertex(m,i,x,y,z){
  const g=m.geometry.attributes,M=m.skeleton.boneMatrices
  const I=g.skinIndex.array,W=g.skinWeight.array,p=g.position.array
  let a=0,b=0,c=0,d=0,e=0,f=0,h=0,k=0,l=0
  for(let j=4*i;j<4*i+4;j++){
    const w=W[j],t=I[j]*16
    if(!w)continue
    a+=w*M[t];b+=w*M[t+4];c+=w*M[t+8]
    d+=w*M[t+1];e+=w*M[t+5];f+=w*M[t+9]
    h+=w*M[t+2];k+=w*M[t+6];l+=w*M[t+10]
  }
  const A=e*l-f*k,B=f*h-d*l,C=d*k-e*h,det=a*A+b*B+c*C
  if(Math.abs(det)<.08)return false
  p[3*i]+=(A*x+(c*k-b*l)*y+(b*f-c*e)*z)/det
  p[3*i+1]+=(B*x+(a*l-c*h)*y+(c*d-a*f)*z)/det
  p[3*i+2]+=(C*x+(b*h-a*k)*y+(a*e-b*d)*z)/det
  return true
}

export function readVertices(m,points){
  m.skeleton.update()
  const g=m.geometry.attributes,M=m.skeleton.boneMatrices
  const I=g.skinIndex.array,W=g.skinWeight.array,p=g.position.array
  const morphs=m.geometry.morphAttributes.position,weights=m.morphTargetInfluences
  const active=[]
  if(weights)for(let i=0;i<weights.length;i++)if(weights[i])active.push(i)
  for(let n=0;n<points.length;n++){
    const pt=points[n],i=pt.i,k=i*3
    let x=p[k],y=p[k+1],z=p[k+2],X=0,Y=0,Z=0
    for(let j=0;j<active.length;j++){
      const id=active[j],a=morphs[id].array,v=weights[id]
      x+=v*a[k];y+=v*a[k+1];z+=v*a[k+2]
    }
    for(let j=i*4;j<i*4+4;j++){
      const w=W[j],t=I[j]*16
      if(!w)continue
      X+=w*(x*M[t]+y*M[t+4]+z*M[t+8]+M[t+12])
      Y+=w*(x*M[t+1]+y*M[t+5]+z*M[t+9]+M[t+13])
      Z+=w*(x*M[t+2]+y*M[t+6]+z*M[t+10]+M[t+14])
    }
    pt.p[0]=X;pt.p[1]=Y;pt.p[2]=Z
  }
}

// Transfer just the *change* of area-weighted surface normal. This keeps
// the authored shading at UV splits and the moving patella intact.
function normals(tri,p,a){
  a.fill(0)
  for(let j=0;j<tri.length;j+=3){
    const i=tri[j]*3,u=tri[j+1]*3,v=tri[j+2]*3
    const x=p[u]-p[i],y=p[u+1]-p[i+1],z=p[u+2]-p[i+2]
    const X=p[v]-p[i],Y=p[v+1]-p[i+1],Z=p[v+2]-p[i+2]
    const h=y*Z-z*Y,k=z*X-x*Z,l=x*Y-y*X
    for(let q=j;q<j+3;q++){
      const n=tri[q]*3
      a[n]+=h;a[n+1]+=k;a[n+2]+=l
    }
  }
}
export function shade({m,normal:n,raw,base,p,prev:a,next:b,points},gain=1){
  const tri=m.geometry.index.array
  normals(tri,base,a);normals(tri,p.array,b)
  raw.set(n.array)
  for(const {i} of points){
    const j=3*i,k=j+1,l=j+2
    if(a[j]===b[j]&&a[k]===b[k]&&a[l]===b[l])continue
    const h=Math.sqrt(a[j]**2+a[k]**2+a[l]**2),t=Math.sqrt(b[j]**2+b[k]**2+b[l]**2)
    if(h<1e-10||t<1e-10)continue
    const x=raw[j]+gain*(b[j]/t-a[j]/h),y=raw[k]+gain*(b[k]/t-a[k]/h),z=raw[l]+gain*(b[l]/t-a[l]/h)
    const r=Math.sqrt(x*x+y*y+z*z)||1
    n.setXYZ(i,x/r,y/r,z/r)
  }
  n.needsUpdate=true
}
