// Give the cuffs room to pass when folding or unfolding the arms. The
// authored cross has the left wrist above the right. Preserve that order
// until the fingers have cleared each other, in either direction.
import {sub,rotate,undo} from './rules.js'
const cache=new WeakMap()
function overlap(way,pose){
  if(!pose.clothContact)return 0
  if(pose.fold!==undefined)return pose.fold
  if(cache.has(pose))return cache.get(pose)
  const w=way.rig.place(way.rig.solve(pose))
  const [x,y]=rotate(undo(w.upperChest.q),sub(w.leftHand.p,w.rightHand.p))
  const v=Math.max(0,Math.min(1,-x/.145))*Math.sign(y)
  cache.set(pose,v)
  return v
}
export function armRoute(way, pose, from, wish, k) {
  const a=overlap(way,from),b=overlap(way,wish)
  // Keep a partial fold when a new request interrupts a running transition.
  pose.clothContact=true
  pose.fold = a + (b - a) * k
  if(a===b)return
  const other = Math.abs(a) > Math.abs(b) ? wish : from
  const yaw = way.joints.read(other, 'rightUpperArm')[1] - way.joints.read(other, 'leftUpperArm')[1]
  // Only inward-turned arms on both sides need the extra arc. Avoid any
  // swing on a normal reach overhead or out to the side.
  const u = Math.max(0, Math.min(1, (yaw - 25) / 45))
  const w = 4 * k * (1 - k) * Math.abs(a - b) * u * u * (3 - 2 * u)
  if (!w) return
  way.aside(pose, 'left', [pose.fold>0?-12*w:0, 0, 15 * w, 0, 0])
  way.aside(pose, 'right', [pose.fold<0?-12*w:0, 0, 15 * w, 0, 0])
}
