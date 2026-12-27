// Reversible byte lanes for GLB buffers. Vertex order, sparse corrective
// deltas and all IEEE-754 bits are preserved. The header and images stay
// intact. This project emits one tightly packed accessor per buffer view.
const dims={MAT4:16,VEC4:4,VEC3:3,VEC2:2,SCALAR:1}
const bytes={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}
function ranges(data){
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
  if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||
      view.getUint32(8,true)!==data.length)throw Error('GLB header')
  const n=view.getUint32(12,true),origin=28+n
  const g=JSON.parse(new TextDecoder().decode(data.subarray(20,20+n)))
  const sections=new Map()
  function span(index,width,count){
    const v=g.bufferViews[index],start=origin+(v.byteOffset??0)
    if(!width||v.byteStride||v.buffer!==0||v.byteLength!==width*count||start+v.byteLength>data.length)throw Error('GLB layout')
    sections.set(index,{start,width,count})
  }
  for(const a of g.accessors){
    const stride=dims[a.type]*bytes[a.componentType]
    if(a.bufferView!==undefined)span(a.bufferView,stride,a.count)
    if(a.sparse){
      const s=a.sparse
      span(s.values.bufferView,stride,s.count)
      span(s.indices.bufferView,bytes[s.indices.componentType],s.count)
    }
  }
  return sections.values()
}
export function rearrange(data,unpack=false){
  const out=new Uint8Array(data)
  for(const {start,width,count} of ranges(data)){
    let src=start
    for(let lane=0;lane<width;lane++){
      let last=0
      for(let n=0,pos=start+lane;n<count;n++,pos+=width){
        if(unpack){
          last=(last+data[src++])&255
          out[pos]=last
        }else{
          out[src++]=data[pos]-last
          last=data[pos]
        }
      }
    }
  }
  return out
}
