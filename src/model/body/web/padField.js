// A finite, oriented horizontal contact patch in the current solver frame.
// Depth tapers near the rolled edge and at the edge of a soft support.
const ramp=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}
const clamp=v=>Math.max(0,Math.min(1,v))
// X along the bed, Z across. Sewn perimeter drops to a rolled welt,
// with the crown still flat enough to accommodate a rotating skull.
export const welt=(x,z)=>.024-.024*x+.0016*Math.sin(48*x+13*z)*Math.cos(28*z)
export function pillowRise(x,z){
  const u=clamp((Math.abs(x)-.115)/.108),v=clamp((Math.abs(z)-.205)/.173)
  const k=Math.max(u,v)
  const fold=.0021*(Math.sin(64*z+11*x)*u+Math.sin(108*x-24*z)*v)
  const rho=(x/.223)**8+(z/.378)**8
  const f=(1-u*u)*(1-v*v)*clamp((1-rho)*2.65)
  return welt(x,z)+(.093-.078*x-welt(x,z))*f**.76+fold*(1-k)*3*clamp((1-rho)*4)
}

export function supportHeight(pad,p,hip) {
  if(!pad)return -Infinity
  const x=p[0]-pad.at[0],z=p[2]-pad.at[2]
  const u=x*pad.cos+z*pad.sin,v=z*pad.cos-x*pad.sin
  const border=Math.min(pad.w-Math.abs(u),pad.d-Math.abs(v))
  if(border<0)return -Infinity
  const y=pad.at[1],edge=Math.max(0,.04-border)
  const dy=Math.min(.04,edge*edge*24)
  const contact=Math.max(0,Math.min(pad.sink,y+.119-hip[1]))
  const r=Math.hypot((p[0]-hip[0])/.193,(p[2]-hip[2]-.018)/.202)
  if(pad.cushion&&pad.pillow){
    const along=.768-u*pad.pillow
    if(Math.abs(along)<.239&&Math.abs(v)<.394){
      const rho=((along/.223)**8+(v/.378)**8)**.125
      const dist=(rho-1)*Math.hypot(along,v)/Math.max(.08,rho)
      if(dist>.016)return y-dy
      const edge=welt(along,v)+.005
      const h=dist>0?edge*(1-ramp(.004,.016,dist)):Math.max(pillowRise(along,v),edge)
      let sink=0
      for(const l of pad.cushion){
        const q=((p[0]-l.x)/l.w)**2+((p[2]-l.z)/l.d)**2
        if(q<2.62)sink=Math.max(sink,l.depth*(1-ramp(.08,2.62,q)))
      }
      // The two rows of raised stitching and the embroidered medallions
      // are real relief, not a flat print on the fabric.
      const edgeV=Math.abs(v)
      const stripe=Math.min(Math.abs(edgeV-.249),Math.abs(edgeV-.261))
      let detail=.0032*(1-ramp(.0015,.0055,stripe))*(1-ramp(.195,.2,Math.abs(along)))
      if(Math.abs(edgeV-.3)<.033)for(let k=-1;k<=1;k++){
        const r=Math.hypot(along-k*.044,edgeV-.295-.007*k*k)
        detail=Math.max(detail,.0054*(1-ramp(.012,.023,r)))
      }
      return y-dy+h+detail-Math.min(sink,h-.001)
    }
    return y-dy-contact*(1-ramp(.68,1.76,r))
  }
  const pillow=pad.pillow?.067*ramp(.505,.61,u*pad.pillow)*(1-ramp(.291,.378,Math.abs(v))):0
  return y-dy-contact*(1-ramp(.68,1.76,r))+pillow
}
export function supportCurve(pad,x,hip){
  if(!pad)return
  for(let i=0;i<x.length;i+=4){
    for(let k=i+1;k<i+4;k++){
      const p=x[k],a=x[k-1],top=supportHeight(pad,p,hip)+.006
      if(p[1]>=top)continue
      // When the fabric first bears on the pad, redirect the remaining
      // length tangentially instead of flattening it to a zero-length fold.
      const dx=p[0]-a[0],dz=p[2]-a[2],dy=p[1]-a[1]
      const horizontal=Math.hypot(dx,dz),l=Math.hypot(horizontal,dy)
      p[1]=Math.min(a[1]+.65*l,top)
      const slack=Math.sqrt(Math.max(0,l*l-(p[1]-a[1])**2))-horizontal
      if(slack>0&&horizontal>.001){
        p[0]+=slack*dx/horizontal
        p[2]+=slack*dz/horizontal
      }
    }
  }
}
