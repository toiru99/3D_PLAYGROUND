import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import {rearrange} from '../src/model/binary.mjs'
import {catalog} from './fixtures.mjs'

for(const item of ['body','hair','clothes'])test(item+' reconstructs byte-for-byte and needs no external buffers or textures',async()=>{
  const original=await readFile(new URL('../public/data/'+item+'.glb',import.meta.url))
  const header=JSON.parse(original.subarray(20,20+original.readUInt32LE(12)))
  for(const v of [...header.buffers,...(header.images??[])])assert.equal(v.uri,undefined)
  const packed=gzipSync(rearrange(original))
  const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
  assert.ok(original.equals(rearrange(bytes,true)))
  assert.ok(packed.length<original.length)
})
test('motion catalog provides the expected public controls',()=>{
  for(const k of ['walk_normal','wave_right','sit_down','stand_up','clap'])assert.ok(catalog.clips[k],k)
  for(const k of ['hands_heart','finger_heart'])assert.ok(catalog.poses[k],k)
})
