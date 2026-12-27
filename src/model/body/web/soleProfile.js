import {add,sub,rotate} from './rules.js'
const scale=(a,s)=>a.map(x=>x*s)
// The walking contact plane is sagittal. On a folded lap the feet
// pass in front of each other instead. Test the heels against the shins
// and ankle trims in that plane without opening the knees.
export function profile(P,s,j){
  const f=P[s+'Foot'],k=P[s+'LowerLeg'],shin=sub(k.p,f.p)
  const points=[]
  for(const [x,y,z,r] of [[0,-116,4,22],[0,-85,-12,25],[0,-52,-19,29],[0,-44,8,32],
    [0,-47,37,35],[-3,-57,68,39],[-5,-62,99,41],[-6,-58,124,36],[-7,-53,143,21],[0,9,-5,36]]){
    points.push([...add(f.p,rotate(f.q,[(j?-x:x)*.001,y*.001,z*.001])),r*.001])
  }
  for(const t of [.10,.18,.26,.34,.42,.50,.58])points.push([...add(f.p,scale(shin,t)),t<.19 ? .035 : .032+.018*t])
  return points
}
