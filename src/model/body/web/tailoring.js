// Tailored details are bound to the outer triangles of the animated cloth,
// including its lift morphs. Coordinates below are pattern millimetres.
import {add,sub,cross,unit,rotate} from './rules.js'
export const CUFF_EDGE={starts:[81,243],count:26,radius:.00092}
const times=(n,fn)=>Array.from({length:n},(_,i)=>fn(i/(n-1),i))
const offset=(p,n,x)=>[p[0]+n[0]*x,p[1]+n[1]*x,p[2]+n[2]*x]
function jacketPanels(mesh) {
  const g=mesh.geometry, p=g.attributes.position, idx=g.index.array
  let k=p.count
  while(k>0 && p.getX(k-1)<0)k--
  const end=k*2-p.count, triangles=[]
  for(let i=0;i<idx.length;i+=3) {
    const a=idx[i],b=idx[i+1],c=idx[i+2]
    if(a>=end)continue
    const x=p.getX(a),y=p.getY(a),i1=p.getX(b)-x,i2=p.getX(c)-x,j1=p.getY(b)-y,j2=p.getY(c)-y
    const det=i1*j2-i2*j1
    if(Math.abs(det)>1e-10)triangles.push({a,b,c,x,y,i1,i2,j1,j2,det})
  }
  const used=new Map(), point=id=>{
    if(!used.has(id))used.set(id,mesh.position.clone())
    return used.get(id)
  }
  function pin(X,Y,depth=0,sign=1){
    let best=-Infinity,anchor
    for(const {a,b,c,x,y,i1,i2,j1,j2,det} of triangles){
      const dx=X*.001-x,dy=Y*.001-y
      const u=(dx*j2-i2*dy)/det,v=(i1*dy-dx*j1)/det,w=1-u-v
      if(Math.min(w,u,v)<-1e-5)continue
      const z=sign*(p.getZ(a)*w+p.getZ(b)*u+p.getZ(c)*v)
      if(z>best){best=z;anchor=[a,b,c,w,u,v]}
    }
    if(!anchor)throw Error('Missing jacket panel '+X+' '+Y)
    const [a,b,c,w,u,v]=anchor,A=point(a),B=point(b),C=point(c)
    return dir=>offset([w*A.x+u*B.x+v*C.x,w*A.y+u*B.y+v*C.y,w*A.z+u*B.z+v*C.z],dir,sign*depth*.001)
  }
  return {pin,read(){for(const [i,v] of used)mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld)}}
}
export class Tailoring{
  constructor(f,T){
    this.f=f
    const meshes={}
    f.outfit.scene.traverse(o=>{if(o.isMesh)meshes[o.name.replace(/_mesh$/,'')]=o})
    const cloth=jacketPanels(meshes.jacket), {pin}=cloth
    this.cloth=cloth
    const tasks=[],faces=[],shades=[]
    const vertex=t=>{shades.push(t);return shades.length-1}
    const quad=(a,b,c,d,reverse=false)=>reverse?faces.push(a,c,b,a,d,c):faces.push(a,b,c,a,c,d)
    // Piping is an actual swept cord, not a line of fixed screen width.
    function cord(path,r,g=.36,loop=false,around=4){
      const N=path.length,base=shades.length
      for(let i=0;i<N;i++)for(let j=0;j<around;j++){
        const a=vertex(g),b=base+i*around+(j+1)%around
        if(i||loop){const k=i?around:-(N-1)*around;quad(a-k,b-k,b,a)}
      }
      tasks.push((dir,out)=>{
        const line=path.map(fn=>fn(dir))
        let prev=null
        for(let i=0;i<N;i++){
          const t=unit(sub(line[loop?(i+1)%N:Math.min(N-1,i+1)],line[loop?(i+N-1)%N:Math.max(0,i-1)]))
          const u=unit(cross(t,prev||dir)),v=cross(t,u)
          prev=v.map(x=>-x)
          for(let j=0;j<around;j++){
            const a=j*2*Math.PI/around
            out.set(offset(offset(line[i],u,.001*r*Math.cos(a)),v,.001*r*Math.sin(a)),(base+i*around+j)*3)
          }
        }
      })
    }
    for(const s of [1,-1]){
      const H=6,W=10, start=shades.length,patch=[]
      for(let i=0;i<H;i++)for(let j=0;j<W;j++){
        const t=i/(H-1),u=j/(W-1),x=61+47*u+(t===1?(j===0?3:j===W-1?-3:0):0)
        const y=1119+u*7-34*t+(i===H-1&&(j===0||j===W-1)?3:0)
        const a=vertex(.464)
        patch.push(pin(s*x,y,2.9+.92*Math.sin(Math.PI*u)*Math.sin(Math.PI*t)))
        if(i&&j)quad(a-W-1,a-W,a,a-1,s===1)
      }
      tasks.push((dir,out)=>patch.forEach((fn,i)=>out.set(fn(dir),(start+i)*3)))
      const border=[...patch.slice(0,W),...times(H-2,(_,i)=>patch[(i+2)*W-1]),...patch.slice(-W).reverse(),...times(H-2,(_,i)=>patch[(H-2-i)*W])]
      cord(border,1.26,.36,true)
      cord(times(14,t=>pin(s*(60+3*Math.sin(t*Math.PI)-3*t),1119+69*t,1)),.86,.353)
      cord(times(8,t=>pin(s*(57+48*t),1188-4*t*t,1)),.89,.375)
      cord(times(6,t=>pin(s*(63+3*t),1086-39*t,1)),.85,.356)
      cord(times(9,t=>pin(s*(58+5*t),1047+90*t,1,-1)),.77,.368)
    }
    cord(times(16,t=>pin(12+6*t,1046+110*t,1.1)),1.03,.325)
    cord(times(32,t=>pin(220*t-110,1046+1.5*Math.cos(2*Math.PI*t),1)),.83,.364)
    cord(times(25,t=>pin(212*t-106,1046,1,-1)),.83,.364)
    // The outer edge ring on each frill has one duplicate at the UV seam.
    this.panelCount=shades.length
    const frill=meshes.sleeve_ends,tmp=frill.position.clone()
    for(const base of CUFF_EDGE.starts){
      const rim=times(CUFF_EDGE.count,(_,j)=>()=>frill.getVertexPosition(base+j,tmp).applyMatrix4(frill.matrixWorld).toArray())
      cord(rim,CUFF_EDGE.radius*1000,.35,true,4)
    }
    const geom=new T.BufferGeometry()
    const attr=this.xyz=new T.BufferAttribute(new Float32Array(3*shades.length),3)
    geom.setAttribute('position',attr)
    geom.setAttribute('color',new T.Float32BufferAttribute(shades.flatMap(x=>[x,x,x*1.036]),3))
    geom.setIndex(faces)
    const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
    const trim=this.mesh=new T.Mesh(geom,mat)
    trim.name='jacket_finish'
    trim.frustumCulled=false
    trim.castShadow=trim.receiveShadow=true
    f.outfit.scene.add(trim)
    this.tasks=tasks
  }
  update(enabled){
    this.mesh.visible=enabled
    if(!enabled)return
    const dir=rotate(this.f.placed.upperChest.q,[0,0,1])
    this.cloth.read()
    for(const run of this.tasks)run(dir,this.xyz.array)
    this.xyz.needsUpdate=true
    this.mesh.geometry.computeVertexNormals()
  }
}
