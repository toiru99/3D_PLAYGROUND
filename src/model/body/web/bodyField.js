// In the moving actor's frame, forces on free particles include apparent
// acceleration from translation, rotation and aerodynamic drag. Units: m, s.
// No lift is injected into the fixed waist or the anchored hair vertices.
export function acceleration(frame,p,v,drag) {
  const {air,linear,yawRate:w,yawAccel:a}=frame
  const x=p[0],z=p[2],u=v[0],q=v[2]
  const dx=air[0]-u-w*z,dy=air[1]-v[1],dz=air[2]-q+w*x
  const c=drag*Math.min(8,Math.hypot(dx,dy,dz))
  const out=[c*dx-linear[0]-a*z+w*w*x-2*w*q,
    c*dy-linear[1],c*dz-linear[2]+a*x+w*w*z+2*w*u]
  const scale=Math.min(1,15/Math.max(.0001,Math.hypot(...out)))
  return out.map(d=>d*scale)
}
