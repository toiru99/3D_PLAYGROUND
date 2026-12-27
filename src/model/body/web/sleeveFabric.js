// Cloth folds in millimetres. The broad changes affect the mesh itself.
// The narrower valleys are a differential bump field, so long triangles
// at the upper arm do not stretch a row of tiny ridges into spikes.
import { rotate, sub } from './rules.js'
const cache=new WeakMap()
function smooth(t){return t<=0?0:t>=1?1:t*t*(3-2*t)}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=v=>{const n=Math.hypot(...v)||1; return v.map(x=>x/n)}
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
function frame(P,side,front,up){
  const shoulder=P[side+'UpperArm'].p,elbow=P[side+'LowerArm'].p
  const d=unit(sub(elbow,shoulder)), fore=unit(sub(P[side+'Hand'].p,elbow))
  const out=cross(d,front), r=unit(out), z=cross(r,d)
  const lift=smooth((dot(d,up)+.56)/1.38)
  const bend=smooth((1-dot(d,fore))/.9)
  return {elbow,matrix:[r[0],d[0],z[0],r[1],d[1],z[1],r[2],d[2],z[2]],lift,bend,visible:smooth(Math.hypot(...out)/.48)}
}
const varying=`
varying vec3 vCloth;
varying vec3 vSleeve;
varying vec3 vPressure;
varying vec2 vClothPlane;
`
const declarations=varying+`
attribute vec3 clothPoint;
uniform vec3 elbowL, elbowR, pressureL, pressureR;
uniform mat3 frameL, frameR;
`
const vertex=`
  vCloth=clothPoint;
  bool leftCloth=clothPoint.x>0.0;
  vec3 fromElbow=(modelMatrix*vec4(transformed,1.0)).xyz-(leftCloth?elbowL:elbowR);
  vSleeve=(leftCloth?frameL:frameR)*fromElbow*1000.0;
  vSleeve.x*=leftCloth ? 1.0 : -1.0;
  vPressure=leftCloth ? pressureL : pressureR;
  vClothPlane=vec2(dot(mvPosition.xyz,vNormal),projectionMatrix[3][2]);
`
const functions=varying+`
float puff(float t){return exp(-t*t);}
float pleat(float t){return puff(t)-0.68*puff((t+1.34)*1.08);}
float panelHeight(){
  vec3 p=vCloth;
  float x=abs(p.x), y=p.y, z=p.z;
  float pull=vPressure.x, flexion=vPressure.y;
    // Front darts spread out from the two fastening points. Keep the
    // fastening strip, pocket mouths and sailor collar free of ripples.
    float u=abs(p.x-3.0);
    float a=y-1144.0+u*(.36+.08*pull)-.085*p.x;
    float b=y-1122.0+u*.27+.14*p.x;
    float dart=pleat(a/9.8)*1.82+pleat(b/7.8)*.48;
    float front=dart*puff((u-31.0)/32.0)*smoothstep(2.,18.,u)*smoothstep(80.,103.,z);
    // A shallow U under the yoke, stronger when the shoulders lift.
    float arc=y-1114.0-.0038*x*x;
    float rear=(2.4*pleat(arc/13.0)+.34*pleat((arc+25.)/9.0))*
       (1.-smoothstep(74.,111.,x))*(1.-smoothstep(-32.,1.,z));
    return (front+rear)*(.47+.53*pull);
}
float armHeight(){
  float x=abs(vCloth.x), y=vCloth.y, z=vCloth.z;
  float pull=vPressure.x, flexion=vPressure.y;
  // Shoulder fan follows the upper arm in the chest frame. A smooth
  // envelope prevents a crease from continuing through the shoulder seam.
  float r=vSleeve.x,s=vSleeve.y+234.,f=vSleeve.z;
  float face=smoothstep(4.,33.,f), back=smoothstep(0.,32.,-f);
  float fan=4.1*pleat((r+.57*(s-86.)-.00095*(s-86.)*(s-86.))/10.4)*puff((s-80.)/74.)
           +3.1*pleat((r+.48*(s-163.)+5.+.001*(s-130.)*(s-130.))/9.8)*puff((s-133.)/63.)
           +1.3*pleat((r+.69*(s-31.)-4.)/8.2)*puff((s-48.)/41.);
  fan*=pull*face*smoothstep(8.,54.,s)*(1.-smoothstep(1195.,1250.,y));
  float e=s-231.;
  float joint=2.35*pleat((e+.34*r+5.)/7.5)*puff((r+15.)/25.)
             +1.7*pleat((e-.39*r-13.)/6.8)*puff((r+14.)/20.);
  joint*=(.28*face+back+.42*puff((r+32.)/13.))*(.56+.53*pull+.41*flexion);
  float raisedFold=1.8*pleat((s-100.+r*.33)/8.3)*puff((r+10.)/28.)*face*flexion*(1.-pull);
  // Curved gathers at the end of the sleeve use rest coordinates so the
  // folds travel with the wrist even as the hand turns through the elbow.
  float angle=atan(z-14.+.15*(y-900.),x-1200.+.224*(y-880.));
  float wave=angle*11.+.65*sin(angle*4.+.4)+.7*sin(angle*2.+(y-880.)*.048);
  float gathers=-1.7*pow(.5+.5*cos(wave),2.)*puff((y-890.)/37.)*smoothstep(871.,888.,y);
  return (fan+joint+raisedFold)*vPressure.z*smoothstep(940.,995.,y)+gathers;
}
`
const shade=`
  // Project the point onto the interpolated vertex tangent planes.
  // This gives contact shading a continuous curved depth between the
  // sparse sleeve rings instead of visible diagonal triangle boundaries.
  float tilt=smoothstep(.18,.48,abs(vNormal.z));
  float dh=(vClothPlane.x+dot(vViewPosition,vNormal))*sign(vNormal.z)/max(.35,abs(vNormal.z));
  float cap=abs(vCloth.x)>500.0 ? .0013 : .00045;
  float falloff=tilt*(abs(vCloth.x)>500.0 ? .45 : .26);
  float dz=clamp(dh*falloff,-cap,cap);
  gl_FragDepth=gl_FragCoord.z+.5*vClothPlane.y*dz/(vViewPosition.z*vViewPosition.z);
  float relief=.001*(abs(vCloth.x)<500.0 ? panelHeight() : armHeight());
  vec3 du=dFdx(-vViewPosition), dv=dFdy(-vViewPosition);
  vec3 r1=cross(dv,normal),r2=cross(normal,du);
  float det=dot(du,r1);
  vec3 gradient=sign(det)*(dFdx(relief)*r1+dFdy(relief)*r2);
  // Cap gradients at seams and at grazing angles.
  normal=normalize(normal-gradient/max(max(abs(det),1.e-12),length(gradient)*1.28));
  diffuseColor.rgb*=1.0+clamp(relief*20.,-.048,.018);
`

function clothMaterial(m,first,uniforms){
  const g=m.geometry, point=g.attributes.position.clone()
  for(let i=0;i<point.count*3;i++)point.array[i]*=1000
  for(let i=first*3;i<point.array.length;i+=3)point.array[i]+=Math.sign(point.array[i])*1000
  g.setAttribute('clothPoint',point)
  const mat=m.material.clone()
  mat.normalScale?.set(.32,.32)
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader=declarations+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n'+vertex)
    shader.fragmentShader=functions+shader.fragmentShader.replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+shade)
  }
  mat.customProgramCacheKey=()=>'jacket-cloth-relief-v1'
  return mat
}
// Weld only the UV copies in the smoothing graph. All indices and all
// original skin weights stay intact, including the stitched armhole.
function sleeveGraph(m,first) {
  const g=m.geometry,p=g.attributes.position,faces=g.index.array
  const seen=new Map(),nodes=[],ids=[]
  for(let i=first;i<p.count;i++) {
    const key=[p.getX(i),p.getY(i),p.getZ(i)].join(',')
    if(!seen.has(key)){
      const node={i,neighbors:new Set(),copies:[],v:m.position.clone()}
      seen.set(key,node);nodes.push(node)
    }
    ids[i]=seen.get(key)
    ids[i].copies.push(i)
  }
  for(let i=0;i<faces.length;i+=3){
    if(faces[i]<first)continue
    const a=ids[faces[i]],b=ids[faces[i+1]],c=ids[faces[i+2]]
    a.neighbors.add(b).add(c); b.neighbors.add(a).add(c); c.neighbors.add(a).add(b)
  }
  for(const node of nodes){
    const y=p.getY(node.i)
    node.weight=node.neighbors.size<5?0:smooth((y-1.069)/.054)*smooth((1.283-y)/.04)
  }
  return nodes
}
function relax(piece,L,R) {
  if(!L.lift&&!R.lift)return
  const {m,graph,p}=piece
  const {skinIndex,skinWeight}=m.geometry.attributes
  const M=m.skeleton.boneMatrices
  m.skeleton.update()
  for(const {i,v} of graph)m.getVertexPosition(i,v)
  for(const {i,v,copies,neighbors,weight} of graph) {
    if(!weight)continue
    const pull=(p.getX(i)>0?L:R).lift*weight
    if(!pull)continue
    let x=0,y=0,z=0,w=0
    for(const adj of neighbors){
      const dx=adj.v.x-v.x,dy=adj.v.y-v.y,dz=adj.v.z-v.z
      const f=1/Math.sqrt(dx*dx+dy*dy+dz*dz+.000004)
      x+=dx*f;y+=dy*f;z+=dz*f;w+=f
    }
    // Map the bounded smoothing correction back through the transpose
    // of the skin rotation. Near the shoulder blend it naturally weakens.
    const t=pull*Math.min(.66/w,.0038/(Math.sqrt(x*x+y*y+z*z)+1e-8))
    let X=0,Y=0,Z=0
    for(let j=4*i;j<4*i+4;j++){
      const q=skinWeight.array[j]*t,k=16*skinIndex.array[j]
      X+=q*(M[k]*x+M[k+1]*y+M[k+2]*z)
      Y+=q*(M[k+4]*x+M[k+5]*y+M[k+6]*z)
      Z+=q*(M[k+8]*x+M[k+9]*y+M[k+10]*z)
    }
    for(const id of copies){
      p.array[id*3]+=X;p.array[id*3+1]+=Y;p.array[id*3+2]+=Z
    }
  }
}
// Recompute only the change of direction, preserving the sculpted normals,
// the normal map and the active arm-lift normal morphs. Average changes at
// duplicate UV vertices so the sleeve has no bright seam down the side.
function updateNormals({m,n,normals,neutral,twins,rib}) {
  m.geometry.computeVertexNormals()
  const a=n.array, amount=rib ? .89 : .39
  for(let i=0;i<a.length;i++)a[i]=(a[i]-neutral[i])*amount
  for(const [i,j] of twins)for(let k=0;k<3;k++){
    a[i+k]=a[j+k]=(a[i+k]+a[j+k])*.5
  }
  for(let i=0;i<a.length;i+=3){
    const x=normals[i]+a[i],y=normals[i+1]+a[i+1],z=normals[i+2]+a[i+2]
    const t=1/Math.max(1.e-6,Math.sqrt(x*x+y*y+z*z))
    a[i]=x*t;a[i+1]=y*t;a[i+2]=z*t
  }
}
function prepare(figure){
  const entries=[],uniforms={}
  for(const suffix of ['L','R'])for(const key of ['frame','elbow','pressure'])uniforms[key+suffix]={value:null}
  figure.outfit.scene.traverse(m=>{
    if(!m.isSkinnedMesh)return
    const name=m.name.replace(/_mesh$/,'')
    if(name!=='jacket'&&name!=='sleeve_ends')return
    const g=m.geometry,p=g.attributes.position,n=g.attributes.normal
    const rib=name==='sleeve_ends'
    let second=p.count
    while(second && p.getX(second-1)<0)second--
    const first=2*second-p.count
    const base=p.array.slice(), normals=n.array.slice(),offsets=[]
    for(let k=0;k<p.count;k++){
      const i=k*3,sign=Math.sign(base[i]),x=Math.abs(base[i])*1000,y=base[i+1]*1000,z=base[i+2]*1000
      if(rib) {
        const a=Math.atan2(z-25,x-211)
        const end=smooth((842-y+.21*(x-211)+.15*(z-25))/23)
        const wave=Math.cos(8*a+.42*Math.sin(3*a)+.2*sign)
        const r=end*(2.05*wave+.55*Math.sin(5*a))
        offsets.push([i,sign,sign*r*Math.cos(a),end*(2.65*wave-1.25),r*Math.sin(a)])
      } else if(k<first) {
        // Ease the flare below the side seam. Do not displace the
        // overlapping fronts or change either armhole boundary.
        const hem=smooth((x-76)/35)*smooth((1092-y)/38)
        if(hem)offsets.push([i,sign,-sign*hem*3.8,hem*1.25,0])
      } else {
        const a=Math.atan2(z-14+.15*(y-900),x-200+.224*(y-880))
        const w=smooth((y-874)/16)*smooth((950-y)/46)
        const gather=.98*w*Math.cos(8*a+.57*Math.sin(3*a))
        const elbow=-1.85*Math.exp(-(((y-1043+.23*(x-163))/12)**2))*smooth((169-x)/25)
        if(w||elbow<-.002)offsets.push([i,sign,sign*Math.cos(a)*gather+normals[i]*elbow,normals[i+1]*elbow,Math.sin(a)*gather+normals[i+2]*elbow])
      }
    }
    const original=m.material
    const cloth=!rib&&original.isMeshLambertMaterial?clothMaterial(m,first,uniforms):null
    const graph=rib?null:sleeveGraph(m,first)
    const twins=[],seen=new Map()
    for(let i=first*3;i<base.length;i+=3){
      const key=[base[i],base[i+1],base[i+2]].join(',')
      if(seen.has(key))twins.push([seen.get(key),i])
      else seen.set(key,i)
    }
    g.computeVertexNormals()
    const neutral=n.array.slice()
    n.array.set(normals)
    entries.push({m,p,n,base,normals,neutral,twins,rib,offsets,original,cloth,graph})
  })
  return {entries,uniforms}
}
export function sleeveFabric(figure,enabled){
  if(!figure.outfit?.scene.visible)return
  let state=cache.get(figure)
  if(!state&&!enabled)return
  if(!state){state=prepare(figure);cache.set(figure,state)}
  const {entries,uniforms}=state,P=figure.placed
  const up=rotate(P.upperChest.q,[0,1,0]),front=rotate(P.upperChest.q,[0,0,1])
  const L=frame(P,'left',front,up),R=frame(P,'right',front,up)
  for(const [suffix,arm] of [['L',L],['R',R]]){
    uniforms['frame'+suffix].value=arm.matrix
    uniforms['elbow'+suffix].value=arm.elbow
    uniforms['pressure'+suffix].value=[arm.lift,arm.bend,arm.visible]
  }
  for(const part of entries){
    const {m,p,n,base,normals,rib,offsets,original,cloth}=part
    if(cloth)m.material=enabled?cloth:original
    // The wrist frills are already restored by garmentClearance before
    // this pass. Retain that offset instead of resetting their X positions.
    if(!rib)p.array.set(base)
    n.array.set(normals)
    if(enabled){
      for(const [i,sign,dx,dy,dz] of offsets){
        const arm=sign>0?L:R
        const w=rib ? .001 : .001*(.35+.65*arm.lift)
        p.array[i]+=dx*w;p.array[i+1]+=dy*w;p.array[i+2]+=dz*w
      }
      if(!rib)relax(part,L,R)
      updateNormals(part)
    }
    p.needsUpdate=n.needsUpdate=true
  }
}
