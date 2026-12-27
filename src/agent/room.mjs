import {roseColor} from './rose.mjs'
import {atelier} from './ornaments.mjs'
import {sheers} from './sheer.mjs'
import {padding} from './padding.mjs'
import {stitch} from './mat.mjs'
import {wallClock} from './clock.mjs'
import {joinery} from './joinery.mjs'
import {library} from './library-art.mjs'
import {spectator} from './spectator.mjs'
import {ambient} from './ambient.mjs'
import {propsForStudy} from './objects.mjs'
import {furnish,materialKind} from './sunroom.mjs'
import {softGoods} from './linen.mjs'
import {botanical} from './plants.mjs'
import {gallery} from './gallery.mjs'
import {bed} from './bedroom.mjs'
import {pad,springSurface} from './upholstery.mjs'
import {furnishings} from './space.mjs'
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
const tau=Math.PI*2,pi=Math.PI
const oak=0xb7784b,maple=0xd49b68,birch=0xe8b788,edge=0x926347,ink=0x664639,linen=0xfff2dc
const moss=0x91a493,teal=0x668980,clay=0xc27659,navy=0x61768c,brass=0xe0af60
export function study(textures,renderer,elapsed=()=>0){
  const room=new T.Group(),groups=[],staticMat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  room.name='sunroom'
  const pile=padding()
  let parts=[],seed=5731
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  // Bake the palette and diffuse shading into vertex colours. Batch static
  // geometry by wall so each wall can be culled without hiding other objects.
  function put(src,color,pos,rot=null,lit=1){
    const printed=src.userData.print
    const geom=src.index?src.toNonIndexed():src
    if(src!==geom)src.dispose()
    if(rot)geom.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)))
    geom.translate(...pos)
    const {position:p,normal:n}=geom.attributes,c=new T.Color(roseColor(color)),v=new Float32Array(p.count*3)
    const paper=new Float32Array(4*p.count),finish=src.userData.leaf?6:materialKind(color)
    for(let i=0;i<p.count;i++){
      const nx=n.getX(i),ny=n.getY(i),nz=n.getZ(i)
      paper[4*i]=nx;paper[4*i+1]=ny;paper[4*i+2]=nz;paper[4*i+3]=finish
      const h=p.getY(i),x=p.getX(i),z=p.getZ(i)
      const sun=Math.max(0,-.39*nx+.81*ny-.34*nz)
      const shade=(geom.attributes.intensity?.getX(i)??1)*lit*(.815+.255*sun+.07*Math.max(-1,Math.min(1,h-1.12))+.054*nz+.034*nx)
      const t=1-.05*Math.min(1,Math.abs(x)/3)+.035*Math.cos(z*1.8+x)
      v[i*3]=c.r*shade*t*1.064;v[i*3+1]=c.g*shade*t*1.045;v[i*3+2]=c.b*shade*1.06+.004
    }
    geom.deleteAttribute('intensity');geom.deleteAttribute('normal');if(!printed)geom.deleteAttribute('uv')
    geom.setAttribute('color',new T.BufferAttribute(v,3))
    geom.setAttribute('fabric',new T.BufferAttribute(paper,4))
    pile.tag(geom)
    parts.push(geom)
  }
  const batch=(name,limit)=>{
    if(!parts.length)return
    const decorated=parts.some(g=>g.attributes.uv)
    if(decorated)for(const p of parts)if(!p.attributes.uv){
      // All non-printed surfaces in this draw call use a reserved white
      // texel. Other batches retain the smaller vertex format.
      const uv=new Float32Array(2*p.attributes.position.count)
      for(let i=0;i<uv.length;i+=2){uv[i]=.97;uv[i+1]=.033}
      p.setAttribute('uv',new T.BufferAttribute(uv,2))
    }
    const g=mergeGeometries(parts)
    pile.bind(g,parts)
    // Keep the solid pieces for camera queries. Combining a pot, book and
    // table into a single broad-phase box invents a wall over the tabletop.
    if(!limit&&['plant','shelf','bookcase','sideboard','desk','reading-lamp','center','sofaFrame','seatPads'].includes(name)){
      const v=new T.Vector3()
      g.userData.solids=[]
      for(const p of parts){
        if(!p.boundingBox)p.computeBoundingBox()
        p.boundingBox.getSize(v)
        if(Math.min(v.x,v.y,v.z)>.012&&v.length()>.094)g.userData.solids.push(p.boundingBox.clone())
      }
    }
    for(const p of parts)p.dispose()
    parts=[]
    const m=new T.Mesh(g,decorated?libraryMat:staticMat)
    m.name=name;m.userData.limit=limit;m.renderOrder=-5;groups.push(m);room.add(m)
    return m
  }
  const box=(x,y,z,w,h,d,c,r=0,rot=null,lit=1)=>put(r?new RoundedBoxGeometry(w,h,d,1,Math.min(r,w/2,h/2,d/2)):new T.BoxGeometry(w,h,d),c,[x,y,z],rot,lit)
  const ball=(x,y,z,a,b,d,c,rot)=>put(new T.SphereGeometry(1,13,9).scale(a,b,d),c,[x,y,z],rot)
  const cyl=(x,y,z,r,h,c,b=r,rot=null,sides=24,lit=1)=>put(new T.CylinderGeometry(r,b,h,sides),c,[x,y,z],rot,lit)
  const ring=(x,y,z,r,w,c,rot=[0,0,0])=>put(new T.TorusGeometry(r,w,6,30),c,[x,y,z],rot)
  function bar(a,b,r,c){
    const u=new T.Vector3(...a),v=new T.Vector3(...b),q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.clone().sub(u).normalize())
    const g=new T.CylinderGeometry(r,r,u.distanceTo(v),9)
    g.applyQuaternion(q);put(g,c,u.lerp(v,.5).toArray())
  }
  const foot=(x,z,h=.7,w=.045)=>cyl(x,h/2,z,w,h,maple,w*.74,null,10)
  const {cushion,throwOver,armrest,tube}=softGoods({put,box,bar,ball,ring,rnd})
  const plant=botanical({put,bar,ball,cyl,ring,rnd})
  const {drawer,fileBox,entry,base}=joinery({put})
  const {book,stack,bind,material:libraryMat}=library({put,rnd})
  const {windowBay,picture}=gallery({room,groups,put,box,bar,cyl,ring,ball},textures)
  const decor=atelier({put,box,bar,ball,ring,cyl})
  function hangingLight(x,z){
    bar([x,3.18,z],[x,2.53,z],.012,ink)
    cyl(x,2.57,z,.047,.105,brass)
    cyl(x,2.47,z,.115,.17,0x8c9980,.26)
    cyl(x,2.38,z,.263,.018,linen,.262,null,32,1.6)
    ball(x,2.36,z,.052,.052,.052,0xffebb3)
    decor.fringe(x,2.377,z,.264,19)
  }

  const walls={back:[0,0,-1],front:[0,0,1],left:[-1,0,0],right:[1,0,0]},wallColor=0xf5e6d1,panels=0xd9c6af
  const tile=document.createElement('canvas');tile.width=1536;tile.height=1344
  const g=tile.getContext('2d')
  g.scale(240,240);g.translate(3.2,2.8)
  g.fillStyle='#c6958b';g.fillRect(-3.2,-2.8,6.4,5.6)
  for(let k=0;k<27;k++){
    const z=-2.8+k*.21
    let x=-3.2-rnd()*1.52
    while(x<3.2){
      const w=1.45+rnd()*.63
      g.fillStyle='hsl('+(17+5*rnd())+',57%,'+(81+rnd()*5)+'%)'
      g.fillRect(x+.001,z+.001,w-.003,.206)
      g.lineWidth=.003
      for(let i=0;i<28;i++){
        const h=z+.196*rnd()+.006
        g.strokeStyle=i%2?'#ae736619':'#fff6df42'
        const t=x+rnd()*.92
        g.beginPath();g.moveTo(t,h);g.quadraticCurveTo(t+.18,h-.015+rnd()*.03,Math.min(t+.35+rnd()*.84,x+w),h);g.stroke()
      }
      x+=w
    }
  }
  function patch(x,z,w,h,c,k=.61){
    g.save();g.translate(x,z);g.scale(w,h)
    const grad=g.createRadialGradient(0,0,0,0,0,1)
    grad.addColorStop(0,c);grad.addColorStop(k,c);grad.addColorStop(1,'#60483500')
    g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore()
  }
  for(const {floor:p} of Object.values(furnishings)){
    if(p)patch(p[0],p[1]+.033,p[2]*.83,p[3], '#65391e52',.32)
  }
  for(const x of [-3.2,3.2])patch(x,0,.52,6.4,'#79412a35',.08)
  for(const z of [-2.8,2.8])patch(0,z,7,.37,'#793f2732',.08)
  patch(0,.16,1.89,1.5,'#874a535a',.86)
  function ellipse(rx,rz,c){
    g.fillStyle=c;g.beginPath();g.ellipse(0,.12,rx,rz,0,0,tau);g.fill()
  }
  for(const [t,c] of [[0,'#c27480'],[.015,'#ffecdf'],[.09,'#e495a3'],[.112,'#fff7ed'],[.136,'#f8b2be'],[.147,'#ffebeb']])ellipse(1.75-t,1.37-t,c)
  stitch(g)
  for(let i=0;i<17000;i++){
    const a=tau*rnd(),r=Math.sqrt(rnd())
    g.fillStyle=i%2?'#92624716':'#fffce553';g.fillRect(Math.sin(a)*r*1.73,.12+Math.cos(a)*r*1.35,.009,.005)
  }
  const oakTexture=new T.CanvasTexture(tile);oakTexture.colorSpace=T.SRGBColorSpace;oakTexture.anisotropy=4
  // An orbit cutaway can put the lens just outside a removed wall. Continue
  // the outer rows of boards behind that wall without stretching the rug,
  // baking another texture or adding a second coplanar floor.
  const floorGeo=new T.PlaneGeometry(1,1,5,5)
  for(let k=0;k<36;k++){
    const i=k%6,j=Math.floor(k/6)
    floorGeo.attributes.position.setXY(k,[-5.515,-4.36,-3.205,3.205,4.36,5.515][i],[4.935,3.87,2.805,-2.805,-3.87,-4.935][j])
    floorGeo.attributes.uv.setXY(k,[0,.18,0,1,.82,1][i],[1,.81,1,0,.19,0][j])
  }
  const floor=new T.Mesh(floorGeo,new T.MeshBasicMaterial({map:oakTexture}))
  floor.rotation.x=-pi/2;floor.position.y=-.00036;floor.name='floor';floor.renderOrder=-7;room.add(floor)
  hangingLight(2.264,-.896);batch('center')
  // Carry decorative planes across an adjacent cutaway. With both walls
  // present the inner corner still occludes each continuation. The room's
  // dimensions, navigation and first-person observation remain unchanged.
  const wx=11.03,wz=9.87
  box(0,2.32,-2.851,wx,4.70,.109,wallColor)
  box(0,.35,-2.78,wx,.702,.061,panels)
  for(const y of [.067,.71,3.071])box(0,y,-2.73,wx,y===.71?.068:.119,.069,birch,.01)
  decor.moulding()
  batch('wallsRear',walls.back)
  windowBay()
  decor.valance()
  plant(-.429,1.006,-2.368,.46,clay,'flowers')
  batch('window',walls.back)
  const shade=sheers({room,groups,box,ring,cyl,bar,batch,limit:walls.back})
  const [dx,dz,dw,dd]=furnishings.desk.floor
  for(const x of [dx-dw*.451,dx+dw*.451])for(const z of [-2.434,-1.875])foot(x,z,.74,.039)
  box(dx,.754,dz,dw,.081,dd,birch,.019)
  box(dx,.689,dz,dw-.119,.087,dd-.114,maple,.009)
  box(-1.736,.414,-2.163,.454,.604,.59,maple,.014)
  for(let i=0;i<3;i++){
    drawer(-1.736,.225+i*.186,-1.84,.425,.169)
  }
  stack(-1.791,.7945,-1.949,2)
  batch('desk',null).userData.entityId='desk'
  cyl(-1.782,.811,-2.273,.129,.032,teal)
  bar([-1.782,.817,-2.273],[-1.884,1.124,-2.26],.014,brass)
  bar([-1.884,1.124,-2.26],[-1.66,1.348,-2.26],.013,brass)
  ball(-1.884,1.124,-2.26,.031,.031,.031,teal)
  cyl(-1.649,1.266,-2.267,.051,.156,teal,.15)
  ring(-1.649,1.193,-2.267,.146,.006,brass,[pi/2,0,0])
  decor.fringe(-1.649,1.19,-2.267,.148,13)
  decor.bow(-1.647,1.286,-2.164,.104,-.09)
  batch('reading-lamp',null).userData.entityId='lamp'
  const updateProps=propsForStudy({put,box,cyl,ring,ball,bar,room,batch,textures})
  const bulb=new T.Mesh(new T.SphereGeometry(.056,16,10),new T.MeshBasicMaterial({color:0xffedb3}))
  bulb.name='lampLight'
  bulb.position.set(-1.649,1.176,-2.267);room.add(bulb)
  // Bookcase with upright volumes, plants, boxes and bookends.
  box(-2.64,1.071,-2.615,.819,2.14,.133,edge)
  for(const x of [-3.025,-2.255])box(x,1.07,-2.48,.055,2.14,.425,maple,.008)
  for(let j=0;j<=5;j++){
    const y=.13+j*.4
    box(-2.64,y,-2.478,.838,.043,.452,maple,.009)
    if(j===5)break
    if(j===0){
      for(const x of [-2.83,-2.47]){
        fileBox(x,y+.148,-2.313,0,.311,.335,0xc9b493)
      }
      continue
    }
    let x=-2.978
    for(let i=0;i<(j%2?9:5);i++)x+=book(x,y+.0215,-2.43,rnd(),i+(j-1)*9)
    if(!(j%2))stack(-2.442,y+.0215,-2.441,j===2?4:3)
  }
  batch('bookcase',null)
  // Right-hand sofa with piping, a throw and asymmetrically placed cushions.
  for(const x of [.63,2.25])for(const z of [-2.43,-1.88])foot(x,z,.185,.045)
  box(1.44,.232,-2.16,1.92,.256,.813,teal,.077)
  batch('sofaBase',null)
  box(1.44,.57,-2.47,1.922,.757,.226,moss,.102,[-.128,0,0])
  for(const x of [1.038,1.844]){
    pile.part(x<1.44?1:2,()=>cushion(x,.671,-2.321,.873,.655,.238,0,0xa4b9a7,0x8ca08b,false))
    box(x,.366,-1.737,.699,.009,.012,0xd1d6be,.004)
  }
  for(const x of [.574,2.31])pile.part(x<1?6:7,()=>armrest(x,-2.123))
  pile.part(4,()=>cushion(.844,.619,-2.076,.401,.407,.247,.211,0xe3b080,0xffe1a2))
  pile.part(5,()=>cushion(2.005,.619,-2.073,.403,.412,.264,-.236,0xf4dcc0,0xb57354))
  batch('sofaFrame',null)
  const top=furnishings.sofa.top
  for(const x of [1.038,1.844])pile.part(x<1.44?8:9,()=>put(pad(.79,.167,top.size[1],.081),0xb5c4ae,[x,top.at[1]-.0835,top.at[2]]))
  for(const x of [1.038,1.844]){
    const path=Array.from({length:23},(_,i)=>{
      const t=i/11-1
      return [x+t*.368,.361,-1.731-.026*Math.abs(t)**12]
    })
    tube(path,.0041,0xdde4c7,29)
  }
  pile.part(10,()=>throwOver(1.74))
  const seatMesh=batch('seatPads',null)
  pile.finish(top.at[1])
  const seatSpring=springSurface(seatMesh,top.at[1],.289)
  picture(.828,1.827,-2.733,.551,.655)
  decor.bow(.828,2.161,-2.649,.218,.034)
  decor.garland()
  batch('portraits',walls.back)
  // Wall clock and display rail.
  const tickClock=wallClock({room,groups,put,ball,cyl,ring,batch,limit:walls.back})
  box(1.76,1.392,-2.633,1.02,.047,.26,maple,.012)
  stack(1.785,1.4155,-2.625,2)
  decor.rabbit(1.438,1.416,-2.594,.333)
  plant(2.076,1.4155,-2.63,.34,0x5a857d,'fern')
  batch('sofa',walls.back)
  plant(2.734,.003,-1.36,1.257,0xb87351,'tree')
  batch('plant',null)
  // Side walls. Separate batches let the orbit camera remove only the wall
  // between the lens and the actor. Eye observations always include all walls.
  for(const s of [-1,1]){
    const x=3.21*s
    box(x,2.32,0,.053,4.70,wz,wallColor)
    box(x-s*.045,.348,0,.06,.696,wz,panels)
    for(const [y,h] of [[.066,.134],[.71,.066],[3.067,.117]])box(x-s*.083,y,0,.061,h,wz,birch,.01)
    if(s===1){
      batch('east',walls.right)
      box(2.93,.383,.35,.464,.645,1.28,maple,.014)
      base()
      for(let i=0;i<3;i++)for(const z of [.052,.651]){
        drawer(2.674,.1765+i*.208,z,.576,.193,-pi/2)
      }
      stack(2.909,.773,.057,3,-pi/2)
      plant(2.874,.781,.719,.61,navy,'flowers')
      batch('sideboard',null)
      picture(3.119,1.632,.369,1.038,.89,-pi/2,3)
      batch('east',walls.right)
    }else{
      box(-3.128,1.071,1.18,.124,2.158,1.071,oak,.014)
      box(-3.057,1.043,1.18,.044,2.076,.914,maple,.014)
      entry()
      batch('west',walls.left)
      for(const z of [-1.276,-.024])box(-2.97,.606,z,.362,1.218,.053,maple,.007)
      for(const y of [.125,.478,.844,1.215])box(-2.95,y,-.64,.387,.04,1.477,birch,.012)
      for(const z of [-1.003,-.584,-.223]){
        fileBox(-2.80,.2715,z,pi/2,.346,.32,teal)
        stack(-2.947,.498,z,4,pi/2)
      }
      plant(-2.93,1.238,-1.06,.664,linen,'fern')
      plant(-2.932,1.238,-.205,.476,navy,'flowers')
      for(let i=0;i<13;i++){
        const h=.209+rnd()*.084
        bind(-2.938,.864+h/2,-1.197+i*.091,.074+(.006*Math.sin(i*3)),h,.226-.015*Math.cos(i*7),9+11*i,pi/2)
      }
      batch('shelf',null)
      picture(-3.144,1.964,-.467,.71,.731,pi/2,5)
      batch('west',walls.left)
    }
  }
  const mattress=bed({put,box,bar,ball,cyl,ring,batch})
  box(0,2.32,2.836,wx,4.70,.074,0xf4e5d3)
  box(0,.35,2.78,wx,.698,.06,panels)
  box(0,.72,2.73,wx,.047,.06,birch)
  box(0,.074,2.725,wx,.147,.064,oak)
  picture(1.52,1.55,2.735,1.02,.916,pi,1)
  picture(.296,1.967,2.735,.752,.817,pi,4)
  picture(-1.633,1.76,2.735,.866,.98,pi,2)
  decor.nightWall()
  box(-.644,1.346,2.634,.701,.047,.26,maple,.012)
  stack(-.728,1.37,2.637,2,pi)
  plant(-.423,1.37,2.631,.487,moss,'vine')
  batch('front',walls.front)
  box(0,3.204,0,wx,.06,wz,0xf6e5c8)
  batch('ceiling',[0,1,0])
  room.traverse(o=>{if(o.isMesh){o.frustumCulled=true;o.castShadow=o.receiveShadow=false}})
  const contact=ambient()
  const illuminate=furnish(renderer,room,[[staticMat,false],[libraryMat,false],[floor.material,true]],contact)
  const observer=spectator(room)
  let dial
  function update(p,world,eyes=false){
    observer.restore()
    dial=tickClock()
    for(const o of groups){
      const n=o.userData.limit
      if(!n)continue
      const t=n[0]*p[0]+n[1]*p[1]+n[2]*p[2]
      o.visible=eyes||t<(n[0]?3.015:n[1]?3.14:2.61)
    }
    const on=world?.facts?.lampOn!==false
    const opening=shade(world?.facts?.curtainsOpen!==false,elapsed())
    illuminate(on,opening)
    bulb.visible=on
    updateProps(world,on)
  }
  return {room,update,bulb,contact,observer,get dial(){return dial},load:(seat,hip,bedding)=>{
    seatSpring(seat?.object==='sofa'?seat:null,hip)
    mattress.update(seat,hip,bedding)
  }}
}
