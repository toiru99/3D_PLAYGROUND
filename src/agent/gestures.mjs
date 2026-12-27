import {toTurn,mirror} from '../model/body/web/rules.js'
import {angles,bones} from './gesture-data.mjs'
export const signs={
  hands_heart:['두 손으로 하트','arms'],
  finger_heart:['엄지와 검지로 손가락 하트','rightArm'],
  overhead_heart:['머리 위로 큰 하트','arms'],
  cheer:['두 주먹 들고 응원하기','arms'],
  good_luck:['가슴 앞에서 작게 파이팅','rightArm'],
  open_arms:['안아주듯 양팔 내밀기','arms'],
  please:['두 손 모아 부탁하기','arms'],
  listening:['귀에 손 모아 듣기','rightArm'],
  salute:['손을 이마에 대고 경례','rightArm'],
  hand_mouth:['입 가리고 웃기','rightArm'],
  hush:['입가에 검지 대고 쉿','rightArm'],
  one:['검지로 하나 표시','rightArm'],
  pinky_promise:['새끼손가락 펴서 약속','rightArm'],
  fist_bump:['주먹 인사 내밀기','rightArm'],
  invite:['손바닥 위로 손 내밀기','rightArm']
}
export const signLabels=Object.fromEntries(Object.entries(signs).map(([id,[label]])=>[id,label]))
export function makeSign(joints,id,both=signs[id]?.[1]==='arms'){
  const pose={label:signLabels[id]??id,bones:{}}
  for(let i=0;i<bones.length;i++){
    const name=bones[i],right='right'+name
    const q=toTurn(angles[id][i],joints.frame(right))
    pose.bones[right]=q
    if(both)pose.bones['left'+name]=mirror(q)
  }
  return pose
}
export function extendPoses(joints){
  const poses={...joints.rig.json.poses}
  for(const id of Object.keys(signs))poses[id]=makeSign(joints,id)
  return poses
}
