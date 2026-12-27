import {readFileSync} from 'node:fs'
import {makeContract,clipNames} from '../src/agent/contract.mjs'
const read=p=>JSON.parse(readFileSync(new URL('../public/'+p+'.json',import.meta.url),'utf8'))
const clips=Object.fromEntries(Object.keys(clipNames).map(k=>[k,read('motions/'+k)]))
export const {catalog}=makeContract(read('data/rig'),clips)
export const frame=()=>({
  protocol:'moka-observe-3',user:'안녕',history:[],notes:[],turn:{step:1,left:5,prior:[]},feedback:null,
  self:{root:[0,0],posture:'standing'},world:{entities:{listener:['대화 상대',[0,148,223],0,223]},remembered:{},contacts:{},sites:{}}
})
// Only markers and dimensions matter to the request validator. No personal
// photos or captures are included in the provider fixtures.
const marker=Buffer.from([255,216,255,192,0,11,8,0,8,0,8,1,1,17,0,...Array(41).fill(1),255,217])
export const jpg='data:image/jpeg;base64,'+marker.toString('base64')
export const vision={eyes:jpg,self:jpg}
export const answer={mode:'reply',goal:'그리운 인사',actions:[],check:[],face:'smile',strength:35,gaze:'keep',
  mood:'soft',delivery:'plain',accent:'nod',ja:'おかえり。',ko:'어서 와.',kana:'おかえり',remember:'',end:true}
export const signal=()=>new AbortController().signal
export const row={id:'greet',group:'몸과 시선',label:'손 흔들기',actions:[{do:'wave_right',part:'body',to:'none',args:[]}],check:[]}
export const context=()=>({snapshot:frame(),vision,catalog,menu:[row],signal:signal()})
