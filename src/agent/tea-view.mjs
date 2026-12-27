import * as T from 'three'
import {sipCount,liquidLevel,surfaceLine} from './vessel.mjs'
// In the cup's own frame the tea surface is an ellipse clipped by the
// porcelain profile. Its world normal is independent of the handle and rim.
export function addTea(mug){
  const N=56,geo=new T.BufferGeometry(),vertices=new Float32Array((1+N)*3)
  const coord=new T.BufferAttribute(vertices,3)
  const uv=new T.BufferAttribute(new Float32Array(2*(N+1)),2),indices=[]
  uv.setXY(0,.5,.5)
  for(let i=0;i<N;i++){
    indices.push(0,1+(i+1)%N,1+i)
    const q=i*2*Math.PI/N
    uv.setXY(i+1,.5+.5*Math.cos(q),.5+.5*Math.sin(q))
  }
  coord.setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position',coord)
  geo.setAttribute('uv',uv)
  geo.setIndex(indices)
  const paper=document.createElement('canvas');paper.width=paper.height=256
  const g=paper.getContext('2d')
  const glaze=g.createRadialGradient(99,111,32,128,128,128)
  for(const [s,c] of [[0,'#b76b35'],[.59,'#a45629'],[.85,'#c98042'],[.962,'#e8af68'],[1,'#93512f']])glaze.addColorStop(s,c)
  g.fillStyle=glaze;g.fillRect(0,0,256,256)
  g.globalAlpha=.76;g.strokeStyle='#ffdb9b';g.lineCap='round'
  for(const [r,lo,hi,w] of [[121,-.53,.74,3],[118,2.63,3.40,2],[111,-1.64,-.97,2],[91,-1.82,-1.62,2.2]]){
    g.beginPath();g.arc(128,128,r,lo,hi);g.lineWidth=w;g.stroke()
  }
  g.globalAlpha=.42;g.fillStyle='#fcdec8'
  g.translate(128,128);g.rotate(-.37)
  for(const i of [0,1,2])g.fillRect(-61+19*i,-83,15,23-i*1.7)
  const map=new T.CanvasTexture(paper);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  const tea=new T.Mesh(geo,new T.MeshBasicMaterial({map,side:T.DoubleSide}))
  tea.name='oolong';tea.userData.movable=true
  tea.frustumCulled=false
  mug.add(tea)
  let prior=-1,last=-1
  return data=>{
    const count=sipCount(data),a=data.facts?.tilt??0
    tea.rotation.y=-(data.facts?.spin??0)*Math.PI/180
    if(prior===count&&Math.abs(last-a)<.00012)return
    prior=count;last=a;tea.visible=count>0
    if(!tea.visible)return
    const h=liquidLevel(count,a)
    let x=0,y=0,z=0
    for(let i=0;i<N;i++){
      const [u,v,w]=surfaceLine(Math.PI*2*i/N,h,a)
      coord.setXYZ(i+1,u,v,w)
      x+=u;y+=v;z+=w
    }
    coord.setXYZ(0,x/N,y/N,z/N)
    coord.needsUpdate=true
    geo.computeBoundingSphere()
  }
}
