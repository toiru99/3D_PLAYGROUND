// A small world-space contact bake for the sofa's soft parts. Each
// surface is identified during assembly. The projection below uses the
// lower envelope of the real turned cushions and the folded throw.
// The hip solver then compresses the already loaded pad on each frame.
const clamp=x=>Math.max(0,Math.min(x,1))
const ease=t=>{const f=clamp(t);return f*f*(3-2*f)}
export function padding(){
  let mark=0
  const pieces=[]
  function part(id,fn){
    const was=mark;mark=id
    try{return fn()}finally{mark=was}
  }
  const tag=g=>{if(mark)g.userData.pile=mark}
  function bind(geo,parts){
    if(!parts.some(g=>g.userData.pile))return
    let base=0
    for(const p of parts){
      const n=p.attributes.position.count
      const id=p.userData.pile
      if(id){
        const prior=pieces.at(-1)
        if(prior?.geo===geo&&prior.id===id&&prior.to===base)prior.to+=n
        else pieces.push({geo,id,from:base,to:base+n})
      }
      base+=n
    }
  }
  function finish(top){
    const run=fn=>{
      for(const {geo,id,from,to} of pieces){
        const {position:p,color:c}=geo.attributes
        for(let i=from;i<to;i++)fn(id,p.getX(i),p.getY(i),p.getZ(i),p,c,i)
      }
    }
    const bin=1/.014
    const grid=new Float32Array(160*90)
    const col=x=>Math.round((x-.34)*bin),row=z=>Math.round((z+2.71)*bin)
    // Rest load of loose cushions. Spread the load only as far as the
    // edge of the local foam pocket. Keep the front piping on its rail.
    const used=new Set()
    run((id,x,y,z)=>{
      if(id!==4&&id!==5||y>top+.018)return
      const a=col(x),b=row(z),v=clamp((top+.016-y)/.026)
      const key=(b*160+a)*16+Math.round(15*v)
      if(used.has(key))return
      used.add(key)
      for(let j=-5;j<=5;j++)for(let k=-5;k<=5;k++){
        const i=(b+j)*160+a+k
        grid[i]=Math.max(grid[i],v*(1-ease((k*k+j*j-1)/26)))
      }
    })
    run((id,x,y,z,p,c,i)=>{
      if(id!==8&&id!==9&&id!==10||y<top-.078)return
      const w=(grid[row(z)*160+col(x)]??0)*ease((y-top+.078)/.071)
      p.setY(i,y-.010*w)
    })
    // Compact surface voxels; no screen-aligned blobs. Each point is
    // shaded only by a *different* textile in its immediate vicinity.
    const cloud=new Map()
    const cell=(x,y,z)=>x+512*y+65536*z
    const pitch=.032
    run((id,x,y,z)=>{
      const ix=Math.round(x/pitch),iy=Math.round(y/pitch),iz=Math.round(z/pitch)
      const k=cell(ix,iy,iz)
      cloud.set(k,(cloud.get(k)??0)|(1<<id))
    })
    const offsets=[]
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++){
      const d=i*i+j*j+k*k
      if(d<=6)offsets.push([cell(i,j,k),d])
    }
    offsets.sort((p,q)=>p[1]-q[1])
    const cache=new Map()
    run((id,x,y,z,p,c,i)=>{
      const key=cell(Math.round(x/pitch),Math.round(y/pitch),Math.round(z/pitch))
      const bank=key*16+id
      let weight=cache.get(bank)
      if(weight===undefined){
        weight=0
        for(const [offset,d] of offsets)if((cloud.get(key+offset)??0)&~(1<<id)){
          weight=1-ease(d/4.9);break
        }
        cache.set(bank,weight)
      }
      const t=(id===10?.13:id===8||id===9?.365:.226)*weight
      if(t)c.setXYZ(i,c.getX(i)*(1-.86*t),c.getY(i)*(1-.92*t),c.getZ(i)*(1-.99*t))
    })
    pieces.length=0
  }
  return {part,tag,bind,finish}
}
