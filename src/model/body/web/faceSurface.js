// Values in mm, measured on the neutral skinned head. The two mirrors use
// the same local coordinates. Never sample the view, even for a profile.
function soft(lo,hi,x){
  const u=Math.max(0,Math.min(1,(x-lo)/(hi-lo)))
  return u*u*(3-2*u)
}

// The lower cheek should keep its volume between the frontal and elevated
// drawings. Round the forward plane of the jaw only, leaving the mouth,
// eyelids and the joint with the neck in their authored positions.
function jaw(x,y,z){
  const u=Math.abs(x)
  const band=soft(42,85,z)*soft(1360,1380,y)*(1-soft(1404,1444,y))
  const cheek=soft(18,50,u)*(1-soft(47,78,u))*band
  const tip=(1-soft(8,34,u))*soft(0,11,u)*band*(1-soft(1386,1400,y))
  return [x+Math.sign(x)*(2.7*cheek-.37*tip),y+.9*tip-.65*cheek,z+3.5*cheek]
}
export function fitJaw(g){
  if(g.userData.roundedJaw)return
  g.userData.roundedJaw=true
  const {position:p,normal:n}=g.attributes
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)*1000,y=p.getY(i)*1000,z=p.getZ(i)*1000
    if(y<1360||y>=1444||Math.abs(x)>=78||z<=42)continue
    const q=jaw(x,y,z)
    p.setXYZ(i,.001*q[0],.001*q[1],.001*q[2])
    // Transform existing normals at split seams by the inverse transpose
    // of the same warp, retaining the sculpted smoothing across duplicates.
    const X=jaw(x+.01,y,z),Y=jaw(x,y+.01,z),Z=jaw(x,y,z+.01)
    const N=[n.getX(i),n.getY(i),n.getZ(i)]
    const m=[0,1,2].map(j=>{
      const a=(j+1)%3,b=(j+2)%3
      const cross=(s,t)=>(s[a]-q[a])*(t[b]-q[b])-(s[b]-q[b])*(t[a]-q[a])
      return N[0]*cross(Y,Z)+N[1]*cross(Z,X)+N[2]*cross(X,Y)
    })
    const l=Math.hypot(...m)||1
    n.setXYZ(i,m[0]/l,m[1]/l,m[2]/l)
  }
  p.needsUpdate=n.needsUpdate=true
}

// eye_parts.ball supplies a relief sculpture with millimetres-deep cuts in
// both the iris and pupil. Its normals give good clay relief, but the cuts
// make the coloured iris fold over itself in profile. Refit the actual shell
// inside the moving lids, preserving bone weights and the hidden socket rim.
export function fitEye(g){
  const p=g.attributes.position
  const shell=1+20*32, plate=3*12
  if(p.count!==shell+2*plate||g.userData.cornea)return
  g.userData.cornea=true
  const old=g.attributes.normal.clone()
  for(let i=0;i<p.count;i++){
    const x=1000*Math.abs(p.getX(i))-43.8,y=1000*p.getY(i)-1464.3
    const r=Math.hypot(x/14.89,y/16.91)
    // The measured profile slope gives an iris width/height of 0.45.
    // Leave clearance under the lower lid even when the eyes fully close.
    const z=89.8-.466*x-.0072*x*x-.006*y*y
    const original=1000*p.getZ(i)
    if(i<shell){
      const blend=soft(1.03,1.56,r)
      p.setZ(i,.001*(z+blend*(original-z)))
    }else{
      // Both light inlays follow the new curvature, including their backs.
      const course=Math.floor(((i-shell)%plate)/12)
      p.setZ(i,.001*(z+[.18,.105,-.27][course]))
    }
  }
  p.needsUpdate=true
  g.computeVertexNormals()
  const n=g.attributes.normal
  for(let i=0;i<shell;i++){
    // Retain the fine engraving as a normal detail in the clay material.
    const ring=Math.ceil(i/32)
    if(ring<=7 || (ring>=11&&ring<=15)){
      const k=ring<=7 ? .97 : .85
      const x=n.getX(i)*(1-k)+old.getX(i)*k,y=n.getY(i)*(1-k)+old.getY(i)*k,z=n.getZ(i)*(1-k)+old.getZ(i)*k
      const l=Math.hypot(x,y,z)||1
      n.setXYZ(i,x/l,y/l,z/l)
    }
  }
  g.computeBoundingBox()
  g.computeBoundingSphere()
}

// Keep the lower orbital margin in front of the cornea, including the
// outer lash rail. Apply one local displacement to skin and lash roots
// in bind space so they stay sewn through every pose and blink.
function orbital(x,y){
  const u=Math.abs(x)
  return 2.89*soft(44.7,55.7,u)*(1-soft(55.7,70,u))*soft(1433,1447.5,y)*(1-soft(1451,1468.5,y))
}
export function fitLid(g){
  if(g.userData.fittedOrbit)return
  g.userData.fittedOrbit=true
  const {position:p,normal:n}=g.attributes
  for(let i=0;i<p.count;i++){
    if(p.getZ(i)<.03||p.getY(i)<1.433||p.getY(i)>1.469)continue
    const x=1000*p.getX(i),y=1000*p.getY(i)
    const lift=orbital(x,y)
    if(!lift)continue
    p.setZ(i,p.getZ(i)+.001*lift)
    if(!n)continue
    const c=n.getZ(i)
    const a=n.getX(i)-c*(orbital(x+.01,y)-orbital(x-.01,y))*50
    const b=n.getY(i)-c*(orbital(x,y+.01)-orbital(x,y-.01))*50
    const k=1/(Math.hypot(a,b,c)||1)
    n.setXYZ(i,a*k,b*k,c*k)
  }
  p.needsUpdate=true
  if(n)n.needsUpdate=true
}
