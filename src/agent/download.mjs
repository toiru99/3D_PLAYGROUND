import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {rearrange} from '../model/binary.mjs'

async function payload(id){
  const url='./data/'+id+'.bin?v='+window.__bundleId
  const r=await fetch(url)
  if(!r.ok)throw Error('Asset '+id)
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip')))
}
export async function download(progress,art,color){
  const loader=new GLTFLoader(),files={}
  let fraction=.045
  const tick=weight=>progress(fraction+=weight)
  const load=async(name,weight)=>{
    const response=await payload(name)
    const raw=await response.arrayBuffer()
    const bytes=files[name]=rearrange(new Uint8Array(raw),true).buffer
    tick(weight*.73)
    const gltf=await loader.parseAsync(bytes,'')
    tick(weight*.27)
    return gltf
  }
  const [body,outfit,hair,config,textures]=await Promise.all([
    load('body',.147),load('clothes',.257),load('hair',.139),
    payload('rig').then(r=>r.json()).then(r=>{tick(.066);return r}),
    art.then(a=>{tick(.049);return a}),color.then(()=>tick(.077))
  ])
  return {body,outfit,hair,...config,textures,files}
}
