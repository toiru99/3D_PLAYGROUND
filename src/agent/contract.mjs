// The catalog and the JSON contract share the renderer's rig and facial controls.
// No code, plugins, URLs or paths are accepted in a direction from the model.
export const regions=['leftArm','rightArm','arms','leftHand','rightHand','hands','leftLeg','rightLeg','legs','head','torso','upper']
import {acts,localTracks} from './tracks.mjs'
import {signLabels} from './gestures.mjs'
import effects from './effects.json' with {type:'json'}
import {presets} from './moka-face.mjs'
import {channels, signed, phonemes} from '../model/body/web/faceShapes.js'
const entries = Object.entries, map=(o,fn)=>Object.fromEntries(entries(o).map(([k,v])=>[k,fn(v,k)]))
export const VERSION=1
export const axis=['x','y','z']
export const hands=['left','right']
export const fingers=['thumb','index','middle','ring','little']
export const clipNames={
  idle_breathe:'숨 고르기',point_right:'오른손으로 가리키기',sit_down:'앉기',stand_up:'일어서기',
  turn_left_90:'왼쪽으로 돌기',walk_normal:'걷기',wave_right:'오른손 흔들기'
}
export const motionLabels={...clipNames,...map(acts,v=>v[0]),wave_left:'왼손 흔들기',point_left:'왼손으로 가리키기'}
const reflected=new WeakMap()
// Mirror the recorded 3D joint rotations, hip track and foot strikes.
// This preserves the capture cadence and the source of the motion.
export function motionSet(files){
  if(reflected.has(files))return reflected.get(files)
  const out={...localTracks,...files}
  for(const k of ['wave','point']){
    const original=files[k+'_right']
    const dest=k+'_left'
    if(!original?.frames?.[0]?.bones||files[dest])continue
    const frames=original.frames.map(f=>{
      const bones={}
      for(const [name,[x,y,z,w]] of entries(f.bones)){
        const other=name.replace(/^(left|right)/,s=>s==='left'?'right':'left')
        bones[other]=[x,-y,-z,w]
      }
      const [x,y,z]=f.hips
      return {...f,bones,hips:[-x,y,z]}
    })
    const contacts=original.contacts?.map(([l,r])=>[r,l])
    out[dest]={...original,frames,contacts,take:dest,reflectedFrom:original.take}
  }
  reflected.set(files,out);reflected.set(out,out)
  return out
}
export const defaults={
  world:{name:'연습실',facts:{},entities:{}},
  actor:{name:'모카',goal:'',memory:{},energy:.7},
  style:{breath:.55,sway:.52,relax:.82,weightSide:0,blink:1,follow:.73,tempo:1},
  physics:{hair:1,skirt:1,gravity:1,bend:1,damping:1,friction:1,wind:[0,0,0]},
  appearance:{iris:'amber',color:true,irisDepth:1,browVeil:.56,lashVeil:.268}
}
const each=(names,v)=>Object.fromEntries(names.map(k=>[k,v]))
const object=(properties,required=[],extra={})=>({type:'object',properties,additionalProperties:false,...(required.length?{required}:{}),...extra})
const patch=(ps,req=[])=>object(ps,req,{minProperties:1})
const dict=(schema,maxProperties=64)=>({type:'object',propertyNames:key,additionalProperties:schema,maxProperties})
const num=(minimum,maximum,description)=>({type:'number',minimum,maximum,...(description?{description}:{})})
const uint=(minimum=0,maximum=2147483647)=>({type:'integer',minimum,maximum})
const flag={type:'boolean'}
const str=(maxLength=128,minLength=1)=>({type:'string',minLength,maxLength})
const pick=(...items)=>({type:'string',enum:items})
const key={...str(64),pattern:'^(?!constructor$|prototype$|__proto__$)[a-zA-Z0-9][a-zA-Z0-9_.-]*$'}
const list=(items,maxItems=64,minItems=0)=>({type:'array',items,minItems,maxItems})
const vec=(n=3,limit=50)=>list(num(-limit,limit),n,n)
const unit=num(0,1),deg=num(-180,180),nil={type:'null'}
const nullable=s=>({anyOf:[s,nil]})
const target={oneOf:[{required:['target'],not:{required:['at']}},{required:['at'],not:{required:['target']}}]}
const ref=(props={})=>object({target:key,at:vec(),...props},[],target)
const value={anyOf:[str(512,0),num(-1e9,1e9),flag,nil,list({anyOf:[str(128,0),num(-1e9,1e9),flag]},32)]}
const record=dict(value)
const prop=object({
  kind:pick('marker','person','box','ball','seat'),name:str(72),at:vec(),yaw:deg,
  size:list(num(.02,8),3,3),solid:flag,radius:num(.02,3),facts:record,color:{...str(7),pattern:'^#[0-9A-Fa-f]{6}$'}
},['at'])
const world=patch({name:str(80),facts:record,entities:dict(nullable(prop))})
const actor=patch({name:str(40),goal:str(256,0),energy:unit,memory:record})
const style=patch({
  breath:num(0,1.5,'가슴과 복부 호흡'),sway:num(0,1.5,'지지발 사이 체중 이동'),
  relax:num(0,1,'서 있을 때 골반과 팔, 손가락의 이완'),weightSide:num(-1,1,'체중을 싣는 쪽. 왼발 +1, 오른발 -1, 0이면 자연스럽게 교대'),
  blink:num(0,2,'자발적 깜빡임 빈도'),follow:unit,tempo:num(.5,1.6,'모션 재생 배속')
})
const physics=patch({
  hair:num(0,1.5),skirt:num(0,1.5),gravity:num(0,1.5,'머리카락 중력 배율'),bend:num(.5,1.35),
  damping:num(.45,1.55),friction:num(0,1.8),wind:vec(3,6)
})
const appearance=patch({iris:pick('amber','ice','simple'),color:flag,irisDepth:unit,browVeil:unit,lashVeil:unit})
const view=patch({yaw:deg,pitch:num(-65,65),height:num(.38,5),center:vec(),follow:flag})
const faceValues=patch(map(channels,(label,k)=>num(signed(k)?-1:0,1,label)))
const face=nullable(patch({preset:pick(...presets.map(p=>p[0])),strength:unit,values:faceValues}))
const gaze=nullable(ref({head:unit,torso:num(0,.6),eyes:unit}))
const move=object({to:vec(2),target:key,speed:num(.25,1.85),stopDistance:num(0,3)},[],{oneOf:[
  {required:['target'],not:{required:['to']}},{required:['to'],not:{required:['target']}}
]})
const turn=object({target:key,yaw:deg,rate:num(20,240)},[],{oneOf:[
  {required:['target'],not:{required:['yaw']}},{required:['yaw'],not:{required:['target']}}
]})
const support=nullable(object({site:{...str(80),pattern:'^s[0-3]_[0-9]+_[a-zA-Z0-9_.-]+$'}},['site']))
export const contactKinds=['pat','high_five','hold_hands','hug','press','page','open','close','take','place','offer','sip']
const interact=object({target:key,kind:pick(...contactKinds),hand:pick('left','right')},['target','kind'])
const hand=nullable(patch({grip:unit,...each(fingers,unit),reach:nullable(ref({weight:unit}))}))
export const accents=['still','nod','shake','tilt','laugh','look_away','wink','bow','listen']
export const voiceMoods=['soft','happy','shy','concern','curious','surprised']
export const deliveries=['plain','soft','whisper','emphasis','slow','fast','forceful','stress']
const speak=object({
  ja:{...str(160),pattern:'^(?!.*[가-힣ㄱ-ㅎㅏ-ㅣ])[^\\u0000-\\u001F<>]*[ぁ-ゖァ-ヺ一-龯][^\\u0000-\\u001F<>]*$'},
  ko:{...str(300),pattern:'^[^\\u0000-\\u001F]*[가-힣ㄱ-ㅎㅏ-ㅣ][^\\u0000-\\u001F]*$'},
  kana:{...str(240),pattern:'^[ぁ-ゖァ-ヺー、。！？?!…,.「」　 ]+$'},to:key,lineId:key,
  mood:pick(...voiceMoods),delivery:pick(...deliveries),
  rate:num(.5,2),pitch:num(.4,1.8),volume:unit,delay:num(0,6),duration:num(.12,60),
  visemes:list(object({t:num(0,60),v:pick(...phonemes,'rest'),weight:unit},['t','v']),256,1)
},['ja','ko'])
export function makeContract(rig,clips){
  clips=motionSet(clips)
  const poses=map(rig.poses,(x,k)=>k==='wave'?'왼손을 들어 멈춘 자세':x.label||k)
  Object.assign(poses,signLabels)
  const limits=rig.limits
  const joints=patch(map(limits,l=>nullable(patch(map(l,([lo,hi])=>num(lo,hi))))))
  const step=patch({
    duration:num(.1,60,'현재 단계 최소 유지 시간(초)'),blend:num(.08,5),pose:pick(...Object.keys(poses)),
    clip:pick(...Object.keys(clips)),move,turn,support,interact,shoes:pick('on','off'),rest:pick('lie','sit_up'),gaze,hands:patch(each(hands,hand)),
    mergeParts:flag,parts:nullable(list(object({region:pick(...regions),pose:pick(...Object.keys(poses)),weight:unit,reflect:flag},['region','pose']),6,1)),
    clipRegion:pick('arms','upper','rightArm','leftArm','hands','head'),joints:nullable(joints),pelvis:nullable(vec(3,.45)),face,speak,accent:pick(...accents),sample:flag,style,physics,appearance,view,
    release:list(pick('parts','body','hands','joints','pelvis','face','gaze','style','physics','appearance'),10,1)
  })
  step.allOf=[...['move','turn','support','pose','clip','shoes','rest','parts','hands','joints','pelvis'].map(k=>['interact',k]),['pose','clip'],['pose','move'],['clip','move'],['turn','move'],...['shoes','rest'].flatMap(x=>['support','move','turn','pose','clip','pelvis','joints','hands'].map(k=>[k,x])),['shoes','rest'],...['move','turn','pose','clip','pelvis'].map(k=>[k,'support'])].map(required=>({not:{required}}))
  const decision={
    $schema:'https://json-schema.org/draft/2020-12/schema',title:'Character decision v1',
    ...object({version:{const:VERSION},id:key,ifRevision:uint(),mode:pick('replace','enqueue','stop'),
      world,actor,steps:list(step,24,1)},['version','id']),
    oneOf:[
      {properties:{mode:{const:'stop'}},required:['mode'],not:{anyOf:[{required:['steps']},{required:['world']},{required:['actor']}]}},
      {not:{properties:{mode:{const:'stop'}},required:['mode']},anyOf:[{required:['steps']},{required:['world']},{required:['actor']}]}
    ]
  }
  const catalog={
    version:VERSION,units:{position:'m',time:'simulation s',angle:'degree',rotation:'quaternion xyzw',axes:'+Y up, +Z forward, +X actor left at yaw 0',yaw:'positive turns +Z toward +X',moveTo:'[x,z]',jointFrame:'rig local swing x,z and twist y'},
    limits,poses,effects,contactKinds,clips:map(clips,(c,k)=>({label:motionLabels[k]??k,fps:c.fps,frames:c.frames.length,loop:!!c.loop,duration:+((c.frames.length-(c.loop?0:1))/c.fps).toFixed(4)})),
    faces:Object.fromEntries(presets.map(([k,label,values])=>[k,{label,values}])),
    faceValues:map(channels,(label,k)=>({label,range:[signed(k)?-1:0,1]})),phonemes:[...phonemes,'rest'],
    speech:{voice:'ja-JP',subtitle:'ko-KR',moods:voiceMoods,accents,deliveries,reading:'kana',timing:'visemes in seconds from voice start'},
    defaults,readOnly:['revision','time','active','queue','result','speech','events','body','transcript','contact','bones','metrics'],
    limitsOfSimulation:['horizontal floor y=0','room walls and furniture use a swept body footprint; hands can reach targets but do not push rigid props','shoes restrict toes','other entities and facts are data, not scripts','uses local Moka voice, no automatic translation']
  }
  return {decision,catalog}
}

// Validator for exactly the finite schema vocabulary above. JSON text is
// bounded before parsing and every own key is inspected before patching.
export class Problem extends Error {
  constructor(code,path,message){super(message);this.code=code;this.path=path}
  json(){return {ok:false,code:this.code,path:this.path,message:this.message}}
}
export function fail(code,path,message){throw new Problem(code,path,message)}
export const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)
export const bytes=s=>new TextEncoder().encode(s).length
export function readJSON(v){
  if(typeof v==='string'){
    if(bytes(v)>65536)fail('size','$','명령은 64 KiB까지 보낼 수 있습니다.')
    try{v=JSON.parse(v)}catch{fail('json','$','JSON 구문을 확인하세요.')}
  }
  let budget=10000
  function check(x,path,d){
    if(--budget<0||d>18)fail('size',path,'값이 너무 많거나 깊습니다.')
    if(x===null||typeof x==='boolean'||typeof x==='string'||Number.isFinite(x))return
    if(!x||typeof x!=='object'||![Object.prototype,null,Array.prototype].includes(Object.getPrototypeOf(x)))fail('type',path,'유한한 JSON 값만 가능합니다.')
    if(Array.isArray(x)&&x.length>512)fail('size',path,'배열이 너무 깁니다.')
    for(const k of Object.keys(x)){
      if(['__proto__','constructor','prototype'].includes(k))fail('key',path+'.'+k,'예약된 이름입니다.')
      check(x[k],path+'.'+k,d+1)
    }
  }
  check(v,'$',0)
  const s=JSON.stringify(v)
  if(bytes(s)>65536)fail('size','$','명령은 64 KiB까지 보낼 수 있습니다.')
  return JSON.parse(s)
}
const typeOf=x=>x===null?'null':Array.isArray(x)?'array':typeof x
function matches(s,v,path){
  try{validateShape(s,v,path);return true}catch(e){if(e instanceof Problem)return false;throw e}
}
export function validateShape(s,v,path='$'){
  const err=msg=>fail('schema',path,msg)
  if(own(s,'const')&&v!==s.const)err('필요한 값은 '+s.const+'입니다.')
  if(s.enum&&!s.enum.includes(v))err('허용 목록에 없는 값입니다. '+s.enum.slice(0,12).join(', ')+(s.enum.length>12?' …':''))
  if(s.type&&(s.type==='integer'?!Number.isSafeInteger(v):typeOf(v)!==s.type))err(s.type+' 형식이 필요합니다.')
  if(typeof v==='number'&&(v<s.minimum||v>s.maximum))err('허용 범위는 '+s.minimum+' ~ '+s.maximum+'입니다.')
  if(typeof v==='string'){
    const length=[...v].length
    if(length<s.minLength||length>s.maxLength)err('문자 수 범위는 '+s.minLength+' ~ '+s.maxLength+'입니다.')
    if(s.pattern&&!new RegExp(s.pattern,'u').test(v))err('문자열 형식을 확인하세요.')
  }
  if(typeOf(v)==='object'){
    for(const k of s.required??[])if(!own(v,k))fail('schema',path+'.'+k,'필수 값이 없습니다.')
    if(Object.keys(v).length<s.minProperties||Object.keys(v).length>s.maxProperties)err('항목 개수가 허용 범위를 벗어납니다.')
    for(const k of Object.keys(v)){
      const p=path+'.'+k
      if(s.propertyNames)validateShape(s.propertyNames,k,p)
      if(s.properties&&own(s.properties,k))validateShape(s.properties[k],v[k],p)
      else if(s.additionalProperties===false)fail('schema',p,'알 수 없는 항목입니다.')
      else if(s.additionalProperties)validateShape(s.additionalProperties,v[k],p)
    }
  }
  if(Array.isArray(v)){
    if(v.length<s.minItems||v.length>s.maxItems)err('배열 길이는 '+s.minItems+' ~ '+s.maxItems+'입니다.')
    if(s.items)v.forEach((x,i)=>validateShape(s.items,x,path+'['+i+']'))
  }
  if(s.not&&matches(s.not,v,path))err('함께 쓸 수 없는 항목입니다. 자세·클립·이동 중 하나만 선택하고 이동과 회전을 나눠주세요.')
  if(s.oneOf&&s.oneOf.filter(x=>matches(x,v,path)).length!==1)err(path==='$'?'행동이나 상태가 필요합니다. 중지는 단독으로 보내세요.':'대상 ID 또는 좌표 중 하나만 선택하세요.')
  if(s.anyOf&&!s.anyOf.some(x=>matches(x,v,path))){
    if(s.anyOf.length===2&&s.anyOf[1].type==='null')validateShape(s.anyOf[0],v,path)
    else err('허용되지 않는 값 형식입니다.')
  }
  for(const x of s.allOf??[])validateShape(x,v,path)
}
