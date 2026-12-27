// The published studio gallery, imported once by work/waist/studioInputs.mjs.
// Each record contains [unmodified rig key, approved studio key]. A new or
// edited rig takes precedence. No contact setting, hairstyle or visibility
// switch selects or changes a pose.
const gallery={
  armsup:{
    leftShoulder:[[0,0,0.406737,0.913545],[0.013003,-0.202544,0.380398,0.902277]],
    leftUpperArm:[[-0.586382,0.252509,0.658015,0.399263],[-0.712114,0.24042,0.507325,0.42156]],
    leftLowerArm:[[-0.050661,-0.007275,-0.010938,0.99863],[-0.057982,-0.008326,-0.012519,0.998204]],
    leftHand:[[-0.047661,0.208468,-0.0334,0.976296],[-0.067493,0.286222,0.079715,0.952453]],
    rightShoulder:[[0,0,-0.406737,0.913545],[0.013003,0.202544,-0.380398,0.902277]],
    rightUpperArm:[[-0.586382,-0.252509,-0.658015,0.399263],[-0.712114,-0.24042,-0.507325,0.42156]],
    rightLowerArm:[[-0.050661,0.007275,0.010938,0.99863],[-0.057982,0.008326,0.012519,0.998204]],
    rightHand:[[-0.047661,-0.208468,0.0334,0.976296],[-0.067493,-0.286222,-0.079715,0.952453]]
  },
  wave:{
    leftIndexProximal:[[-0.0612,0.030037,0.185007,0.98037],[-0.108496,0.042124,0.208593,0.971053]],
    leftMiddleProximal:[[0.021828,0.018383,0.285957,0.957817],[0.009176,0.025537,0.304864,0.952009]],
    leftRingProximal:[[0.089499,0.015112,0.296436,0.95073],[0.108198,0.009599,0.309951,0.944527]],
    leftLittleProximal:[[0.138108,-0.022292,0.28924,0.946979],[0.186779,-0.042474,0.297182,0.93541]],
    leftThumbProximal:[[0.033105,0.001864,0.010888,0.999391],[-0.049645,-0.002795,-0.016328,0.99863]]
  },
  behindhead:{
    leftShoulder:[[-0.023251,-0.078039,0.284589,0.955185],[-0.061702,-0.064922,0.314428,0.945047]],
    leftUpperArm:[[-0.76553,0.389091,0.305438,0.411436],[-0.711497282389187,0.5876935500259513,0.2995087114231234,0.24224772288272017]],
    leftLowerArm:[[-0.906039,-0.130103,-0.195622,0.351993],[-0.800393,-0.114933,-0.172812,0.562403]],
    leftHand:[[0.318803,-0.103502,0.066337,0.939814],[-0.112248,-0.041026,-0.106889,0.987062]],
    rightShoulder:[[-0.023251,0.078039,-0.284589,0.955185],[-0.061702,0.064922,-0.314428,0.945047]],
    rightUpperArm:[[-0.76553,-0.389091,-0.305438,0.411436],[-0.711497282389187,-0.5876935500259513,-0.2995087114231234,0.24224772288272017]],
    rightLowerArm:[[-0.906039,0.130103,0.195622,0.351993],[-0.800393,0.114933,0.172812,0.562403]],
    rightHand:[[0.318803,0.103502,-0.066337,0.939814],[-0.112248,0.041026,0.106889,0.987062]]
  }
}
export function studioPoses(json){
  if(!json.poses)return json
  const poses={...json.poses}
  for(const [id,channels] of Object.entries(gallery)){
    const p=poses[id]
    if(!p?.bones)continue
    const entries=Object.entries(channels)
    if(!entries.every(([key,[source]])=>source===null?!p.bones[key]:
      source.length===p.bones[key]?.length&&source.every((v,i)=>v===p.bones[key][i])))continue
    const bones={...p.bones}
    for(const [key,[,target]] of entries)bones[key]=target.slice()
    poses[id]={...p,bones}
  }
  return {...json,poses}
}
