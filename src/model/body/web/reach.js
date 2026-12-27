// The pelvis, knees and clothing receive contact only after skinning.
// Never steer a free arm around an estimated lap or waist volume.
import {upperReach} from './upperReach.js'
export function reach(rig,pose,turn,placed){
  const arms=upperReach(rig,turn,placed)
  return arms?{...pose,bones:{...pose.bones,...arms}}:pose
}
