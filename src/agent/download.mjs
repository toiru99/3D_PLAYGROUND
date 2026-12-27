import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {rearrange} from '../model/binary.mjs'

async function payload(id){
  const url='./data/'+id+'.bin?v='+window.__bundleId
  const r=await fetch(url)
  if(!r.ok)throw Error('Asset '+id)
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip')))
}
// Begin transfer before WebGL context creation. Authentication callbacks
// never create a scene and never fetch the character.
export function prefetch(){
  return Object.fromEntries(['body','clothes','hair','rig'].map(name=>{
    const loading=payload(name)
    loading.catch(()=>{})
    return [name,loading]
  }))
}
export async function download(progress,art,color,downloads){
  const loader=new GLTFLoader(),files={}
  let fraction=.045
  const tick=weight=>progress(fraction+=weight)
  const load=async(name,weight)=>{
    const response=await downloads[name]
    const raw=await response.arrayBuffer()
    const bytes=files[name]=rearrange(new Uint8Array(raw),true).buffer
    tick(weight*.73)
    const gltf=await loader.parseAsync(bytes,'')
    tick(weight*.27)
    return gltf
  }
  const [body,outfit,hair,config,textures]=await Promise.all([
    load('body',.147),load('clothes',.257),load('hair',.139),
    downloads.rig.then(r=>r.json()).then(r=>{tick(.066);return r}),
    art.then(a=>{tick(.049);return a}),color.then(()=>tick(.077))
  ])
  return {body,outfit,hair,...config,textures,files}
}
