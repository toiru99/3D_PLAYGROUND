// Hand scale props. The visible switch cap and both handles share the
// anchors from space.mjs. Nothing is detached on a failed touch.
import * as T from 'three'
import {addTea} from './tea-view.mjs'
import {lining,porcelain,handle,handleRadius} from './vessel.mjs'
import {furnishings as E} from './space.mjs'
import {smooth,rad} from './motor.mjs'
const pi=Math.PI,tau=2*pi,H=[pi/2,0,0],cream=0xffedc9,brass=0xcc8c42,ink=0x68432d,celadon=0x76b4a9
const curve=ps=>new T.CatmullRomCurve3(ps.map(v=>new T.Vector3(...v)))
export function propsForStudy({put,box,cyl,ring,ball,bar,room,batch,textures}){
  const movable=(name,at)=>{
    const mesh=batch(name,null)
    mesh.userData.movable=true
    if(at){
      mesh.geometry.translate(...at.map(x=>-x))
      mesh.position.fromArray(at)
    }
    return mesh
  }
  // Switched anglepoise lamp, brass shade vents, cloth wire, power key.
  const [lx,ly,lz]=E.lamp.use.handle
  const wire=[[lx-.052,.821,lz],[lx-.091,.799,lz-.059],[lx-.094,.798,lz-.232],[-1.727,.818,-2.268]]
  put(new T.TubeGeometry(curve(wire),30,.003,7,false),0x704e3f,[0,0,0])
  box(lx,.811,lz,.114,.033,.089,0x486b65,.015)
  box(lx,.826,lz,.107,.009,.078,brass,.004)
  cyl(lx,.832,lz,.028,.009,ink)
  for(const sign of [-1,1]){
    box(lx+.039*sign,.831,lz,.007,.002,.026,cream,.001)
    cyl(-1.884,1.124,-2.26+.026*sign,.014,.025,brass,.014,H)
  }
  cyl(-1.649,1.356,-2.267,.039,.034,brass)
  cyl(-1.649,1.38,-2.267,.021,.019,0x4d766d)
  for(let j=0;j<18;j++){
    const t=tau*j/18
    ball(-1.649+.064*Math.sin(t),1.326,-2.267+.064*Math.cos(t),.005,.004,.005,0x3f534a)
  }
  ring(-1.782,.823,-2.273,.1,.003,brass,H)
  // Two hand-finished coasters. Seat height determines the cup centre.
  const [mx,my,mz]=E.mat.at,[tx,ty,tz]=E.tray.at
  cyl(mx,my-.0035,mz,.098,.007,0xae7041,.1)
  for(const r of [.082,.088,.096])ring(mx,my,mz,r,.0017,cream,H)
  batch('tea-settings',null)
  box(tx+.047,.786,tz,.305,.026,.301,0x8e5b3d,.013)
  box(tx+.047,.798,tz,.278,.006,.28,0xf0c990,.003)
  for(const sign of [-1,1]){
    box(tx+.047+sign*.145,.812,tz,.009,.032,.293,0xbd774a,.004)
    box(tx+.047,.811,tz+sign*.145,.29,.03,.009,0xbd774a,.004)
  }
  ring(tx,ty,tz,.091,.0022,ink,H)
  ring(tx,ty,tz,.085,.0013,brass,H)
  batch('side-tray',null)
  cyl(lx,ly-.005,lz,.023,.011,0xf2b569)
  ring(lx,ly,lz,.014,.0012,cream,H)
  const switchTop=movable('switch-cap')
  // Celadon tea bowl, open lip, water surface, foot and handles.
  const pos=E.mug.at,[x,y,z]=pos
  const profile=[[0,-.05],[.024,-.050],[.025,-.053],...porcelain,...lining.slice().reverse(),[0,-.042]]
  put(new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),40),celadon,pos)
  ring(x,y+.048,z,.046,.0018,cream,H)
  for(const h of [.029,.025,-.034])ring(x,y+h,z,h<0?.0376:.0435,.0012,brass,H)
  for(const s of [-1,1]){
    put(new T.TubeGeometry(curve(handle.map(([i,j,k])=>[s*i,j,k])),46,handleRadius,12,false),celadon,pos)
    ball(x+s*.044,y+.039,z,.006,.008,.007,brass)
  }
  for(let i=0;i<9;i++){
    const a=tau*i/9
    for(let j=0;j<5;j++){
      const t=tau*j/5,v=a+.112*Math.cos(t)
      ball(x+.0436*Math.sin(v),y-.004+.005*Math.sin(t),z+.0436*Math.cos(v),.0026,.003,.0026,cream)
    }
    ball(x+.044*Math.sin(a),y-.004,z+.044*Math.cos(a),.0023,.0023,.0023,brass)
  }
  const mug=movable('celadon',pos),updateTea=addTea(mug)
  const up=new T.Vector3(0,1,0),orient=new T.Quaternion(),flip=new T.Quaternion().setFromAxisAngle(up,Math.PI)
  updateTea({facts:E.mug.use})
  const book=journal({room,box,bar,ball,put,batch,movable,textures})
  return (world,on)=>{
    if(!world?.entities)return
    const data=world.entities.mug
    mug.visible=!!data
    if(data){
      mug.position.fromArray(data.at)
      if(data.facts?.gripTurn){
        mug.quaternion.setFromAxisAngle(up,((data.yaw??0)+180)*rad)
          .multiply(orient.fromArray(data.facts.gripTurn)).multiply(flip)
      }else mug.rotation.set(0,(data.yaw??0)*rad,0,'YXZ')
      updateTea(data)
    }
    switchTop.position.y=on?-.005:0
    book(world.facts.page)
  }
}
function journal({room,box,bar,ball,put,batch,movable,textures}){
  const [x,,z]=E.journal.at
  const cover=0xa5573d,paper=0xfff3d7,edge=0xe4be99
  box(x+.108,.802,z,.218,.012,.307,cover,.005)
  box(x+.104,.814,z,.203,.016,.289,edge,.005)
  for(let i=0;i<4;i++)box(x+.104,.812+i*.003,z,.204,.0017,.29,paper)
  box(x+.104,.824,z,.205,.004,.291,paper,.002)
  box(x+.042,.828,z+.089,.009,.002,.19,cover)
  bar([x-.234,.805,z-.073],[x-.303,.805,z+.114],.006,0x397888)
  bar([x-.303,.805,z+.114],[x-.305,.805,z+.12],.006,brass)
  bar([x-.305,.805,z+.12],[x-.308,.805,z+.13],.006,0xf0a7a2)
  bar([x-.234,.805,z-.073],[x-.229,.805,z-.089],.004,0xd6ac78)
  bar([x-.229,.805,z-.089],[x-.227,.805,z-.095],.0018,ink)
  batch('journal-and-pencil',null)
  box(x-.108,.802,z,.218,.012,.307,cover,.005)
  box(x-.104,.814,z,.203,.016,.289,edge,.005)
  box(x-.104,.824,z,.205,.004,.291,paper,.002)
  for(let j=0;j<4;j++)box(x-.104,.812+j*.003,z,.204,.0016,.29,paper)
  // A page of lines, clipped stamps and a small pressed sprig.
  for(let i=0;i<13;i++)box(x-.106,.8264,z-.11+.018*i,.162,.0004,.001,0xe7d6c3)
  for(let i=0;i<9;i++){
    let left=x-.171
    for(let j=0;j<3;j++){
      const w=.019+.019*Math.sin(i+j*2.1)**2
      box(left+w*.5,.8268,z-.095+.018*i,w,.0004,.0018,0x947765,0,[0,.026*Math.sin(j+i),0])
      left+=w+.008
    }
  }
  bar([x-.113,.827,z+.118],[x-.053,.827,z+.059],.0009,0x598061)
  for(let i=0;i<5;i++)ball(x-.092+.009*i,.828,z+.095-.009*i,.006,.0014,.012,0x78955c,[0,i%2?.44:1.56,0])
  const left=movable('diary-notes')
  box(x+.102,.836,z,.213,.012,.302,cover,.005)
  box(x+.105,.842,z,.188,.002,.277,brass)
  box(x+.105,.843,z,.184,.002,.273,cover)
  box(x+.106,.844,z-.023,.117,.002,.078,cream,.001)
  const closed=movable('diary-cover')
  for(const s of [-1,1]){
    box(x+.105+s*.072,.829,z-.091,.049,.001,.012,0xcead7e,0,[0,s*.26,0])
  }
  const tape=movable('tape')
  const map=textures.prints,mat=new T.MeshBasicMaterial({map,side:T.DoubleSide,color:0xfff7ed})
  const picture=new T.Mesh(new T.PlaneGeometry(.161,.163),mat)
  picture.position.set(x+.108,.827,z-.021);picture.rotation.x=-pi/2;picture.rotation.z=-.04
  picture.name='diary-print';picture.userData.movable=true;room.add(picture)
  const flip=new T.Mesh(new T.PlaneGeometry(.2,.287,10,1),new T.MeshBasicMaterial({color:paper,side:T.DoubleSide}))
  flip.userData.movable=true;flip.name='diary-paper';room.add(flip)
  let prev=-1,start=0
  const orig=flip.geometry.attributes.position.clone()
  return n=>{
    const page=Number.isInteger(n)&&n>=0&&n<=4?n:1
    if(page!==prev){
      const tile=[0,3,1,4,2][page],uv=picture.geometry.attributes.uv
      for(let i=0;i<4;i++)uv.setXY(i,((tile%3)+.015+.97*(i%2))/3,(1-Math.floor(tile/3)+.015+.97*(i<2?1:0))/2)
      uv.needsUpdate=true
      left.visible=picture.visible=tape.visible=page!==0
      closed.visible=page===0
      if(prev>=0)start=performance.now()
      prev=page
    }
    const t=(performance.now()-start)/530
    flip.visible=start>0&&t<1
    if(flip.visible){
      const k=page?smooth(t):1-smooth(t)
      const p=flip.geometry.attributes.position
      for(let i=0;i<p.count;i++){
        const s=orig.getX(i)+.1,ang=(k+.126*Math.sin(pi*k)*s/.2)*pi
        p.setXYZ(i,x+s*Math.cos(ang),.83+s*Math.sin(ang),z+orig.getY(i))
      }
      p.needsUpdate=true;flip.frustumCulled=false
    }
  }
}
