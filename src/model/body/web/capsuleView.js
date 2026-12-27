import {BufferGeometry,BufferAttribute,LineSegments,LineBasicMaterial,Vector3,Color} from 'three'

// Two profile curves and two end rings per capsule in a single draw call.
export class CapsuleView {
  constructor(scene) {
    this.on=false
    const geom=new BufferGeometry(),material=new LineBasicMaterial({
      vertexColors:true,depthTest:false,depthWrite:false,transparent:true,opacity:.59
    })
    this.lines=new LineSegments(geom,material)
    this.lines.visible=false
    this.lines.frustumCulled=false
    this.lines.renderOrder=1200
    scene.add(this.lines)
  }
  show(list) {
    const lines=this.lines
    if(!(lines.visible=!!(this.on && list?.length))) return
    if(this.previous===list) return
    this.previous=list
    const geo=lines.geometry, length=6*list.length*(2*16+4*9)
    if(geo.attributes.position?.array.length!==length) {
      geo.setAttribute('position',new BufferAttribute(new Float32Array(length),3))
      geo.setAttribute('color',new BufferAttribute(new Float32Array(length),3))
    }
    const P=geo.attributes.position,C=geo.attributes.color
    let n=0
    const a=new Vector3(),b=new Vector3(),dir=new Vector3(),x=new Vector3(),z=new Vector3()
    const from=new Vector3(),to=new Vector3(),tint=new Color()
    function line(p,q){
      p.toArray(P.array,n); tint.toArray(C.array,n); n+=3
      q.toArray(P.array,n); tint.toArray(C.array,n); n+=3
    }
    for(const c of list){
      tint.set(['hand','arm'].includes(c.kind)?0xbb4d19:['thigh','calf','foot'].includes(c.kind)?0x007968:0x206ab9)
      a.fromArray(c.a);b.fromArray(c.b);dir.subVectors(b,a)
      if(dir.lengthSq()<1e-12) dir.set(0,1,0)
      dir.normalize()
      x.set(0,0,1); if(Math.abs(dir.z)>.98) x.set(1,0,0)
      x.cross(dir).normalize(); z.crossVectors(x,dir)
      for (const end of [a,b]) {
        from.copy(end).addScaledVector(x,c.r)
        for(let j=1;j<=16;j++) {
          const angle=j*Math.PI/8
          to.copy(end).addScaledVector(x,Math.cos(angle)*c.r).addScaledVector(z,Math.sin(angle)*c.r)
          line(from,to); from.copy(to)
        }
        for(const axis of [x,z]) {
          from.copy(end).addScaledVector(axis,c.r)
          line(to.copy(a).addScaledVector(axis,end===a?c.r:-c.r),
            from.copy(b).addScaledVector(axis,end===a?c.r:-c.r))
          from.copy(end).addScaledVector(axis,c.r)
          for(let j=1;j<=8;j++){
            const angle=j*Math.PI/8
            to.copy(end).addScaledVector(axis,Math.cos(angle)*c.r).addScaledVector(dir,Math.sin(angle)*c.r*(end===a?-1:1))
            line(from,to);from.copy(to)
          }
        }
      }
    }
    P.needsUpdate=C.needsUpdate=true
  }
}
