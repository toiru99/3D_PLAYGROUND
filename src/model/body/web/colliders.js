// Capsules in world metres. The endpoints on the pattern below are in mm,
// measured on character 01 in its drawing pose. Rebuild only world positions
// each frame. Preserve ordering so callers can store rest clearances by index.
import { rotate } from './rules.js'

const cache = new WeakMap()
function pattern(rig) {
  const definitions = []
  const local = (bone, p) => p.map((v, i) => v * .001 - rig.at[bone].pos[i])
  const add = (bone, kind, a, b, radius) => {
    if (!rig.at[bone]) return
    definitions.push({ bone, kind, a: local(bone, a), b: local(bone, b), r: radius * .001 })
  }
  add('head', 'head', [0,1490,19], [0,1530,19], 110)
  add('head', 'head', [0,1414,62], [0,1477,59], 61)
  add('neck', 'neck', [0,1320,-12], [0,1390,3], 37)
  add('upperChest', 'chest', [-32,1260,3], [32,1260,3], 68)
  add('upperChest', 'chest', [-16,1186,30], [16,1186,30], 81)
  add('upperChest', 'chest', [0,1170,87], [0,1238,83], 43)
  add('chest', 'chest', [-24,1091,38], [24,1091,38], 81)
  add('spine', 'chest', [-28,1003,36], [28,1003,36], 67)
  add('hips', 'hip', [-66,869,14], [66,869,14], 86)
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const flip = ([x,y,z]) => [sign*x,y,z]
    const pair = (n, kind, a, b, r) => add(side+n, kind, flip(a), flip(b), r)
    pair('Shoulder','arm',[71,1263,-11],[123,1264,-14],42)
    pair('UpperArm','arm',[140,1260,-11],[147,1203,-11],45)
    pair('UpperArm','arm',[147,1203,-12],[165,1044,-9],42)
    pair('LowerArm','arm',[164,1042,-6],[182,939,3],45)
    pair('LowerArm','arm',[184,939,4],[206,868,16],39)
    pair('Hand','hand',[207,847,22],[228,784,23],24)
    pair('MiddleProximal','hand',[228,784,25],[215,750,26],19)
    pair('UpperLeg','thigh',[76,850,15],[71,689,21],70)
    pair('UpperLeg','thigh',[71,689,21],[59,539,23],55)
    pair('LowerLeg','calf',[57,489,20],[67,341,-6],43)
    pair('LowerLeg','calf',[67,344,-7],[61,247,-9],36)
    pair('LowerLeg','calf',[61,247,-9],[50,131,-1],28)
    // The 25-degree shoe pitch is already in Rig.place. Coordinates here are
    // unpitched so the sole clears Y=0 after the transform, including the heel.
    pair('Foot','foot',[51,85,-12],[48,59,41],34)
    pair('Foot','foot',[50,28,0],[50,74,-12],27)
    pair('Toes','foot',[48,69,67],[46,69,111],34)
  }
  cache.set(rig, definitions)
  return definitions
}
export function colliders(rig, placed) {
  const caps = []
  for (const {bone, kind, a, b, r} of cache.get(rig) || pattern(rig)) {
    const frame = placed[bone]
    if (!frame) continue
    const world = offset => {
      const v = rotate(frame.q, offset)
      return [v[0]+frame.p[0], v[1]+frame.p[1], v[2]+frame.p[2]]
    }
    caps.push({bone, kind, a: world(a), b: world(b), r})
  }
  return caps
}
