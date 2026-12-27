import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {gzipSync,gunzipSync} from 'node:zlib'
import {rearrange} from '../src/model/binary.mjs'

export async function pack(root,out,config){
  const encode=async(name,data)=>{
    const chunk=gzipSync(data,{level:9})
    await writeFile(join(out,'data',name+'.bin'),chunk)
    return chunk
  }
  await mkdir(join(out,'data'),{recursive:true})
  const chunks=[await encode('rig',JSON.stringify(config))]
  for(const name of ['body','clothes','hair']){
    const original=await readFile(join(root,'data',name+'.glb'))
    const data=await encode(name,rearrange(original))
    if(!original.equals(rearrange(gunzipSync(data),true)))throw Error('Mesh mismatch '+name)
    chunks.push(data)
  }
  return chunks
}
