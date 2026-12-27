import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Figure} from '../model/body/web/figure.js'
import {Motion} from '../model/body/web/motion.js'
import {Tailoring} from '../model/body/web/tailoring.js'
import {groomRoll} from '../model/body/web/groomRoll.js'
import {installSoles} from './socks.mjs'
import {senseDrink} from './sip.mjs'
import {sense} from './sense.mjs'
import {layout,pack} from './packet.mjs'
let f,b
async function init({files,rig,suit}){
  const loader=new GLTFLoader()
  const glb=n=>loader.parseAsync(files[n],'')
  const [body,outfit,hair]=await Promise.all([glb('body'),glb('clothes'),glb('hair')])
  f=new Figure(body,rig)
  outfit.scene.traverse(o=>{
    if(o.isMesh&&o.name==='skirt_mesh'){
      const g=o.geometry
      g.setAttribute('clothLoad',new T.BufferAttribute(new Float32Array(g.attributes.position.count),1))
    }
  })
  f.wear(outfit,suit);installSoles(f);f.motion=new Motion()
  f.tailor=new Tailoring(f,T)
  f.hair=hair.scene;groomRoll(f.hair)
  f.nodes.head.add(f.hair)
  f.hair.position.fromArray(f.rig.at.head.pos).negate()
  f.pose({bones:{},hips:[0,0,0],clothContact:true,senseGround:true},0)
  b=layout(f)
  self.postMessage({type:'ready',signature:b.signature,count:b.count})
}
self.onmessage=async({data:d})=>{
  try{
    if(d.type==='init'){await init(d.source);return}
    if(d.type!=='pose')return
    const begin=performance.now()
    const m=f.motion
    m.fiber=d.fiber;m.hair=d.fiber.hair;m.skirt=d.fiber.skirt
    f.inSocks=d.pose.socks
    f.pose(d.pose,d.dt)
    const frame=pack(f,b,d.buffer)
    frame.sensors=sense({f},false)
    if(d.sip)frame.drink=senseDrink(f.placed,d.sip.side)
    self.postMessage({type:'frame',index:d.index,frame,ms:performance.now()-begin},[frame.q.buffer,frame.geo.buffer,frame.mix.buffer])
  }catch(err){self.postMessage({type:'error',message:String(err?.message??err),stack:err?.stack?.slice(0,640)})}
}
