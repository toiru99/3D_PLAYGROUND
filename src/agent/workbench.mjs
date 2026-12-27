// Operator tools and model tools deliberately use the same action compiler.
// UI inspection does not seed the agent's memory with a privileged map.
import {acts} from './tracks.mjs'
import {signs} from './gestures.mjs'
import {choices} from './interaction.mjs'
import {actionLabels,compilePolicy} from './policy.mjs'
import {Perception,verifyAction} from './perception.mjs'

const step=(action,to='none',args=[],part='body')=>({do:action,to,part,args})
const code=()=>crypto.randomUUID().slice(0,12)
export function workbench({state,control,complete,catalog,capture,chat}){
  // Explicit operator requests can use the authored world. A language
  // model always receives its own observations, never these manual rows.
  function manual(s){
    const camera={...s.eyes,inFrame:Object.keys(s.world.entities)}
    const observer=new Perception()
    const local={...s,eyes:camera}
    return observer.see(local,camera).snapshot(local,[],'',{line:1,limit:8})
  }
  function choose(s,snap){
    const rows=[]
    const site=s.contact.seat
    const add=(id,label,actions,check=[],group='몸과 시선')=>rows.push({id,label,group,actions,check})
    const check=(read,value=1)=>[{read,op:'eq',value}]
    const b=s.body,down=!!s.contact.bed
    const stand=[...(down?[step('sit_up')]:[]),...(site?[step('stand')]:[])]
    const hand=Object.keys(s.holding)[0]
    if(!hand){
      if(site){
        if(down)add('rise','상체 일으키기',[step('sit_up')],check('seated'))
        else if(snap.world.sites[site.site]?.long)add('lie','등을 대고 눕기',[step('lie')],check('lying'))
        add('stand','자리에서 일어나기',stand,check('standing'))
        if(!down&&Object.values(b.feet).every(foot=>foot.shoe==='worn'||foot.origin===site.site)){
          const on=Object.values(b.feet).every(foot=>foot.shoe==='worn')
          const act=on?'shoes_off':'shoes_on'
          add(act,actionLabels[act],[step(act)],check('shoesOn',on?0:2))
        }
      }
      const parked=[...new Set(Object.values(b.feet).map(foot=>foot.origin).filter(Boolean))]
      if(parked.length===1&&(down||parked[0]!==site?.site)){
        const target=snap.world.sites[parked[0]]
        if(target){
          const reach=parked[0]===site?.site?[step('sit_up')]:[...stand,step('walk_to',parked[0],[target.yaw]),step('sit',parked[0])]
          add('visit-shoes','구두 둔 자리에서 다시 신기',[...reach,step('shoes_on')],check('shoesOn',2))
        }
      }
      if(!down){
        add('greet','손 흔들기',[step('wave_right','none',[],site?'arms':'body')])
        add('relax','힘 빼기',[step('release')])
        for(const [name,[label,region]] of Object.entries(acts))if(Object.hasOwn(catalog.clips,name)){
          add(name,label,[step(name,'none',[],site?region:'body')],[],'리액션')
        }
        for(const [name,[label,region]] of Object.entries(signs))if(Object.hasOwn(catalog.poses,name)){
          add(name,label,[step(name)],[],'손짓과 마음')
        }
      }
    }
    {
      if(hand&&site&&!down)add('stand','자리에서 일어나기',stand,check('standing'))
      const seats=new Set()
      for(const [key,place] of Object.entries(snap.world.sites)){
        if(seats.has(place.on)||site?.object===place.on)continue
        const name=s.world.entities[place.on]?.name
        if(!name)continue
        seats.add(place.on)
        const sit=[...stand,step('walk_to',key,[place.yaw]),step('sit',key)]
        add('sit-'+place.on,name+'에 앉기',sit,check('seated'),'쉴 자리')
        if(place.long&&!hand)add('rest-'+place.on,name+'에 눕기',[...sit,step('lie')],check('lying'),'쉴 자리')
      }
    }
    if(!site)add('survey','한 바퀴 둘러보기',[step('survey')])
    if(!site)add('turn','뒤돌아보기',[step('turn','none',[180])])
    add('look','주변 내려다보기',[step('scan','none',[0,28])])
    for(const [id,v] of Object.entries(snap.world.contacts)){
      const name=s.world.entities[id]?.name
      if(!name)continue
      for(const act of v.use){
        const part=hand?hand+'Arm':'rightArm'
        const person=s.world.entities[id].kind==='person'
        let label=actionLabels[act]
        if(act==='press')label=name+(v.status?' 끄기':' 켜기')
        else if(s.world.entities[id].facts?.interaction==='curtain')label=name+(act==='open'?' 열기':' 닫기')
        else if(!person)label=name+' · '+label
        const path=act==='sip'?[step('sip',id,[],part)]:[...stand,step('near',id,[],part),step(act,id,[],part)]
        add(act+'-'+id,label,path,[],person?'함께':'방 안의 물건')
      }
    }
    return rows
  }
  function menu(opts={}){
    const s=state()
    const snap=opts.manual?manual(s):chat.observe().snapshot
    return choose(s,snap)
  }
  function compile(s,snap,actions,opts={}){
    const policy={goal:opts.goal??'직접 조작',mode:'act',actions:actions.map(a=>({part:'body',to:'none',args:[],...a})),
      gaze:opts.gaze??'keep',face:opts.face??'smile',strength:opts.strength??37,mood:'soft',delivery:'plain',
      accent:'still',check:opts.check??[],ja:'',ko:'',kana:'',remember:'',end:false}
    return compilePolicy(policy,s,snap,opts.id??'tool-'+code(),catalog)
  }
  async function perform(input,opts={}){
    const s=state()
    if(s.status!=='rest'||s.conversation.thinking)return {ok:false,code:'busy',message:'진행 중인 동작을 정지한 뒤 다시 골라 주세요.'}
    const snap=opts.manual?manual(s):chat.observe().snapshot
    const row=typeof input==='string'?choose(s,snap).find(t=>t.id===input):null
    if(!row&&!Array.isArray(input))return {ok:false,code:'unknown',message:'현재 사용할 수 없는 동작입니다.'}
    const target=row?{...opts,goal:row.label,check:row.check}:opts
    try{
      const decision=compile(s,snap,row?.actions??input,target)
      const start=control(decision)
      if(!start.ok)return start
      const receipt=await complete(start.id,new AbortController().signal)
      if(receipt.status!=='completed')return {ok:false,code:receipt.status,receipt}
      const after=state(),camera=capture()
      if(!opts.manual)chat.seeing.see(after,camera)
      const result=verifyAction(s,after,receipt,target.check??[],camera)
      const ok=['verified','executed'].includes(result.outcome)
      return {ok,id:start.id,decision,result,receipt}
    }catch(e){
      return {ok:false,code:e.issue??e.code??'tool',detail:e.details??e.path??String(e.message),message:'현재 위치나 자세에서 실행하기 어려운 동작입니다.'}
    }
  }
  return {optionsFor:snap=>choose(state(),snap),menu,perform}
}
