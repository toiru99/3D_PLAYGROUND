// Exercise real skinning on the release assets without a WebGL context.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Figure} from '../src/model/body/web/figure.js'
import {Motion} from '../src/model/body/web/motion.js'
import {Tailoring} from '../src/model/body/web/tailoring.js'
import {add,sub,rotate,undo} from '../src/model/body/web/rules.js'
import {Actor} from '../src/agent/actor.mjs'
import {Director} from '../src/agent/world.mjs'
import {makeContract} from '../src/agent/contract.mjs'
import {recognizeHands} from '../src/agent/sign-observation.mjs'

const file=name=>readFile(new URL('../public/data/'+name,import.meta.url))
async function loadFigure(){
  globalThis.self??=globalThis
  const model=async name=>{
    const bytes=await file(name+'.glb')
    // Node has no image decoder. Materials are irrelevant to the CPU
    // vertex positions. Keep the original buffer views and bone weights.
    const loader=new GLTFLoader().register(()=>({
      name:'MokaGeometryTest',loadTexture:async()=>new T.Texture()
    }))
    return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
  }
  const [body,clothes,hair,rig,suit]=await Promise.all([
    model('body'),model('clothes'),model('hair'),file('rig.json'),file('clothes.json')
  ])
  const f=new Figure(body,JSON.parse(rig))
  f.wear(clothes,JSON.parse(suit))
  f.motion=new Motion()
  f.tailor=new Tailoring(f,T)
  f.hair=hair.scene
  f.nodes.head.add(f.hair)
  f.hair.position.fromArray(f.rig.at.head.pos).negate()
  return f
}
const figure=await loadFigure()
function start(step){
  figure.motion=new Motion()
  const a=new Actor(figure,{}),d=new Director(makeContract(figure.rig.json,{}),a)
  figure.pose(a.base,0)
  figure.face({})
  const r=d.submit({version:1,id:'gesture',steps:[step]})
  assert.ok(r.ok,r.message)
  return {a,d}
}
function play(d,observe){
  let count=0
  while(d.busy){
    d.advance(1/20)
    observe?.()
    assert.ok(++count<160,'clip did not finish')
  }
}
test('a quiet gesture reaches the lips in head space and keeps the finger upright',()=>{
  const {a,d}=start({pose:'hush'})
  play(d)
  const f=a.f,w=f.placed
  const bind=p=>add(f.rig.at.head.pos,rotate(undo(w.head.q),sub(p,w.head.p))).map(x=>x*1000)
  const tip=bind(f.rig.tip('rightIndexDistal',w))
  const base=bind(w.rightIndexProximal.p)
  assert.ok(Math.abs(tip[0])<10&&tip[1]>=1407&&tip[1]<1424,'index position '+tip)
  assert.ok(tip[2]>126&&tip[2]<150,'index depth '+tip[2])
  assert.ok(Math.abs(tip[0]-base[0])<27,'finger tilts across the face')
  assert.equal(recognizeHands(a).right?.id,'hush')
})
test('the offered hand is visible from the front and readable by proprioception',()=>{
  const {a,d}=start({pose:'invite'})
  play(d)
  const w=a.f.placed
  const fore=rotate(undo(w.upperChest.q),sub(a.f.rig.tip('rightIndexDistal',w),w.rightHand.p))
  assert.ok(fore[0]<-.06&&fore[2]>.06,'hand foreshortened '+fore)
  assert.equal(recognizeHands(a).right?.id,'invite')
})
test('applause closes at the finger bases three times, reopening between beats',()=>{
  const {a,d}=start({clip:'clap'})
  const m=a.f.meshes.find(x=>x.isSkinnedMesh&&/^skin(_mesh)?$/.test(x.name))
  const {skinWeight,skinIndex}=m.geometry.attributes
  const R=[],L=[]
  for(let i=0;i<skinWeight.count;i++){
    let j=i*4
    for(let k=j+1;k<i*4+4;k++)if(skinWeight.array[k]>skinWeight.array[j])j=k
    const key=m.skeleton.bones[skinIndex.array[j]].name.replace(/50$/,'')
    if(key==='rightIndexProximal')R.push(i)
    if(key==='leftRingProximal')L.push(i)
  }
  assert.ok(L.length&&R.length)
  const point=i=>m.getVertexPosition(i,new T.Vector3()).applyMatrix4(m.matrixWorld)
  let closed=false,claps=0
  play(d,()=>{
    const {leftHand:left,rightHand:right}=a.f.placed
    if(Math.hypot(...sub(left.p,right.p))>.15){closed=false;return}
    const q=L.map(point)
    let gap=Infinity
    for(const p of R.map(point))for(const v of q)gap=Math.min(gap,p.distanceToSquared(v))
    if(gap<.002**2&&!closed){claps++;closed=true}
  })
  assert.equal(claps,3)
  assert.ok(!closed)
})
