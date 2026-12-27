import {bounds,fixed,furnishings,floorSweep} from './space.mjs'
import {defaults,readJSON,validateShape,own,fail,bytes,Problem} from './contract.mjs'
import {score,syllable} from './speech.mjs'
const clone=x=>structuredClone(x)
import {radius,sizeOf,blocking,hitBox,clearance,availableSites} from './supports.mjs'
export {radius,sizeOf,blocking} from './supports.mjs'
// Sweep an upright ground disc along a segment, including obstacles entirely
// between two frames. No per-frame overlap test is used for walking.
export function sweep(entities,from,to,layout){
  const dx=to[0]-from[0],dz=to[2]-from[2],len=Math.hypot(dx,dz)
  if(len<1e-8)return {distance:0,hit:null}
  let distance=len,hit=null
  const direction=[dx/len,0,dz/len]
  if(layout==='room'){
    for(const [k,min,max] of [[0,bounds[0]+radius,bounds[1]-radius],[2,bounds[2]+radius,bounds[3]-radius]]){
      if(Math.abs(direction[k])<1e-8)continue
      const t=((direction[k]>0?max:min)-from[k])/direction[k]
      if(t>=0&&t<distance){distance=Math.max(0,t-.002);hit='wall'}
    }
  }
  for(const [id,e] of Object.entries(entities)){
    if(!e.solid)continue
    const t=hitBox(from,direction,len,id,e)
    if(t!==null){
      if(t<distance){distance=Math.max(0,t-.002);hit=id}
      continue
    }
    const rx=e.at[0]-from[0],rz=e.at[2]-from[2],r=blocking(e)
    const front=(rx*dx+rz*dz)/len,lateral=(rx*dz-rz*dx)/len
    if(front<=0||Math.abs(lateral)>=r)continue
    const at=front-Math.sqrt(r*r-lateral*lateral)
    if(at<distance){distance=Math.max(0,at-.002);hit=id}
  }
  return {distance,hit}
}
const cleanPatch=(before,patch={})=>{
  const result={...before}
  for(const [k,v] of Object.entries(patch))if(v===null)delete result[k];else result[k]=v
  return result
}
function update(base,patch,fields,name){
  if(!patch)return base
  const out={...base,...patch}
  for(const k of fields){
    out[k]=cleanPatch(base[k],patch[k])
    if(Object.keys(out[k]).length>64)fail('capacity','$.'+name+'.'+k,'저장할 수 있는 항목은 최대 64개입니다.')
  }
  if(bytes(JSON.stringify(out))>65536)fail('capacity','$.'+name,'저장 공간 한도 64 KiB를 넘었습니다.')
  return out
}
function verifyTargets(world,step,path){
  for(const [name,id] of Object.entries({
    'turn.target':step.turn?.target,'move.target':step.move?.target,'gaze.target':step.gaze?.target,
    'hands.left.reach.target':step.hands?.left?.reach?.target,'hands.right.reach.target':step.hands?.right?.reach?.target,
    'speak.to':step.speak?.to,'interact.target':step.interact?.target
  }))if(id&&!own(world.entities,id))fail('target',path+'.'+name,'월드에 없는 대상입니다. '+id)
}
function stable(x){
  if(!x||typeof x!=='object')return x
  if(Array.isArray(x))return x.map(stable)
  return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]))
}
export const rounded=value=>JSON.parse(JSON.stringify(value,(k,v)=>typeof v==='number'?+v.toFixed(5):v))
const record=(array,item,max)=>{array.push(item);if(array.length>max)array.shift()}
export class Director {
  constructor(contract,driver){
    this.contract=contract
    this.driver=driver
    this.revision=0
    this.time=0
    this.seq=0
    this.world=clone(defaults.world)
    this.actor=clone(defaults.actor)
    this.line=null
    this.queue=[]
    this.events=[]
    this.transcript=[]
    this.history=[]
    this.accepted=new Map()
    this.receipts=new Map()
    this.active=null
    this.listeners=new Set()
    this.settle=0
    this.running=false
    this.result=null
  }
  emit(type,detail={}){
    const e=rounded({seq:++this.seq,time:this.time,type,...detail})
    record(this.events,e,96)
    // An observer cannot reenter a partially applied command.
    for(const f of this.listeners)queueMicrotask(()=>{try{f(clone(e))}catch(err){console.error(err)}})
  }
  terminal(id,status,details={}){
    const item=this.receipts.get(id)
    if(!item||item.ended!==undefined)return
    const last=item.steps.at(-1)??null
    const some=key=>item.steps.some(key)
    const outcome=status!=='completed'?status:some(x=>x.blockedBy)?'blocked':some(x=>x.reached===false)?'not_reached':'completed'
    Object.assign(item,{ended:this.time,status,outcome,...details})
    // Make completion order independent of submission order. A long command
    // remains observable even when many short fact patches finish before it.
    this.receipts.delete(id);this.receipts.set(id,item)
    this.emit(status,{id,outcome,result:last,...details})
  }
  examine(input){
    const d=readJSON(input)
    validateShape(this.contract.decision,d)
    const signature=JSON.stringify(stable(d)),seen=this.accepted.get(d.id)
    if(seen){
      if(seen.signature!==signature)fail('id_conflict','$.id','같은 ID에 다른 내용이 있습니다. 새 ID를 사용하세요.')
      return {duplicate:true,d,revision:seen.revision}
    }
    if(d.ifRevision!==undefined&&d.ifRevision!==this.revision)fail('stale','$.ifRevision','현재 revision은 '+this.revision+'입니다. 상태를 다시 확인하세요.')
    const world=update(this.world,d.world,['facts','entities'],'world')
    const actor=update(this.actor,d.actor,['memory'],'actor')
    const steps=d.steps??[],keep=d.mode==='enqueue'||(!d.steps&&d.mode!=='stop')
    if((keep?this.queue.length:0)+steps.length>48)fail('capacity','$.steps','대기열이 가득 찼습니다.')
    if(d.world?.entities){
      for(const [k,e] of Object.entries(d.world.entities)){
        if(this.driver.held?.id===k)fail('held','$.world.entities.'+k,'현재 손에 들고 있는 물건입니다.')
        if(this.driver.support?.object===k)fail('occupied','$.world.entities.'+k,'현재 지지하고 있는 물체입니다.')
        if(this.world.layout==='room'&&fixed(this.world.entities[k],k)&&k!=='listener')fail('fixed','$.world.entities.'+k,'방의 고정 가구입니다. 별도 오브젝트 ID를 지정해 주세요.')
        if(e?.facts?.roomProp)fail('fixed','$.world.entities.'+k,'roomProp은 방에서 관리합니다.')
      }
      for(const [k,e] of Object.entries(world.entities)){
        if(world.layout==='room'&&fixed(e,k)&&furnishings[k].floor)continue
        if(this.driver.support?.object===k)continue
        if(e.solid&&clearance(this.driver.position,k,e)<radius-1e-6)
          fail('overlap','$.world.entities.'+k,'현재 몸과 겹치는 장애물입니다.')
      }
      if(this.driver.support&&!availableSites(world).some(s=>s.key===this.driver.support.key))fail('occupied','$.world.entities','현재 지지 위치나 일어날 공간과 겹칩니다.')
      if(keep){
        if(this.active)verifyTargets(world,this.active.step,'$.active')
        for(const q of this.queue)verifyTargets(world,q.step,'$.queue')
      }
    }
    let seated=!!this.driver.support
    if(keep)for(const q of [this.active,...this.queue])if(q&&own(q.step,'support'))seated=!!q.step.support
    const ids=new Set()
    steps.forEach((step,i)=>{
      const path='$.steps['+i+']'
      verifyTargets(world,step,path)
      if(step.clipRegion&&(!step.clip||step.turn||['turn_left_90','sit_down','stand_up','walk_normal'].includes(step.clip)))fail('clip_region',path,'부분 동작으로 사용할 수 없는 클립입니다.')
      if(seated&&(step.interact&&step.interact.kind!=='sip'||step.pose||step.clip&&!step.clipRegion||step.parts?.some(p=>/leg/i.test(p.region))||step.move||step.turn||step.pelvis||step.release?.includes('body')||Object.keys(step.joints??{}).some(k=>/hips|Leg|Foot/.test(k))))
        fail('supported',path,'앉은 상태입니다. 먼저 support를 null로 설정해 일어나세요.')
      if(own(step,'support'))seated=!!step.support
      if(step.support?.site&&!availableSites(world).some(s=>s.key===step.support.site))fail('site_blocked',path+'.support.site','사용 가능한 지지점이 아닙니다.')
      if(step.speak&&step.interact?.kind==='sip')fail('drinking',path,'마신 뒤 다음 단계에서 말할 수 있어요.')
      if(step.speak){
        const a=step.speak
        if(a.kana&&!/[ぁ-ゖァ-ヺ]/.test(a.kana))fail('reading',path+'.speak.kana','일본어 발음을 가나로 적으세요.')
        const id=a.lineId??d.id+'.'+(i+1)
        if(ids.has(id))fail('line_id',path+'.speak.lineId','명령 안의 대사 ID가 중복됩니다.')
        ids.add(id)
        const {duration}=score(a)
        let last=-1
        for(const [j,key] of (a.visemes??[]).entries()){
          if(key.t<=last||key.t>=duration)fail('timing',path+'.speak.visemes['+j+'].t','발화 길이보다 작은 오름차순 시각이 필요합니다.')
          last=key.t
        }
      }
    })
    return {d,world,actor,steps,signature,keep}
  }
  submit(input,apply=true){
    let plan
    try{plan=this.examine(input)}catch(e){if(e instanceof Problem)return {...e.json(),revision:this.revision};throw e}
    const {d,duplicate,steps,world,actor,signature,keep}=plan
    if(duplicate)return {ok:true,id:d.id,duplicate,revision:this.revision,acceptedAt:plan.revision}
    if(!apply)return {ok:true,id:d.id,revision:this.revision,steps:steps.length}
    if(!keep)this.cancel(d.mode==='stop'?'stop':'replace')
    this.world=world
    this.actor=actor
    this.revision++
    this.accepted.set(d.id,{signature,revision:this.revision})
    this.receipts.set(d.id,{id:d.id,revision:this.revision,start:this.time,status:'accepted',steps:[]})
    if(this.accepted.size>256){
      const oldest=[...this.accepted.keys()].find(id=>this.receipts.get(id)?.ended!==undefined)
      this.accepted.delete(oldest);this.receipts.delete(oldest)
    }
    record(this.history,{time:this.time,revision:this.revision,decision:d},128)
    for(const [index,step] of steps.entries())this.queue.push({id:d.id,index,count:steps.length,step})
    this.driver.worldChanged?.(world,actor,d)
    this.emit('accepted',{id:d.id,revision:this.revision,steps:steps.length})
    if(d.mode==='stop'){
      this.running=false
      this.terminal(d.id,'stopped')
    }else if(!steps.length)this.terminal(d.id,'completed')
    this.settle=Math.max(this.settle,.4)
    return {ok:true,id:d.id,revision:this.revision,queued:this.queue.length}
  }
  cancel(reason){
    const ids=new Set(this.queue.map(q=>q.id))
    if(this.active)ids.add(this.active.id)
    if(this.line)this.endLine('interrupted')
    if(this.active||reason==='stop')this.driver.interrupt?.(this)
    for(const id of ids)this.terminal(id,reason==='runtime'&&id===this.active?.id?'failed':'interrupted',{reason})
    this.queue.length=0
    this.active=null
    this.settle=.55
  }
  begin(){
    const q=this.active=this.queue.shift()
    this.receipts.get(q.id).status='acting'
    q.elapsed=0
    q.start=this.time
    q.track=q.step.speak?score(q.step.speak,this.driver.audioFor?.(q.step.speak)):null
    const motion=this.driver.begin(q.step,this)
    q.duration=Math.max(.1,q.step.duration??0,motion,q.track?q.track.delay+q.track.duration:0)
    this.emit('step_started',{id:q.id,index:q.index,duration:q.duration})
  }
  lips(){
    const q=this.active
    if(!q?.track||q.doneSpeech)return null
    let t=q.elapsed-q.track.delay
    if(t<0)return null
    if(this.line)t=this.driver.lineTime?.(this.line)??t
    if(!this.line){
      const {ja,ko,to,kana,mood='soft',delivery='plain',lineId=q.id+'.'+(q.index+1),rate=1,pitch=1,volume=1}=q.step.speak
      this.line={id:q.id,index:q.index,lineId,speaker:this.actor.name,to:to??null,ja,ko,kana,mood,delivery,lang:'ja-JP',subtitleLang:'ko-KR',rate,pitch,volume,started:q.start+q.track.delay,duration:q.track.duration}
      this.line.playback='caption'
      this.emit('speech_started',this.line)
      if(this.driver.lineTime)t=0
    }
    const {shown,v,progress,weights}=syllable(q.track,t)
    Object.assign(this.line,{readingSoFar:shown,v,progress})
    if(t>=q.track.duration-1e-8){this.endLine('completed');q.doneSpeech=true}
    return weights
  }
  endLine(status){
    const r={...this.line,status,ended:this.time}
    if(r.playback==='playing')r.playback=status==='completed'?'played':'cut'
    if(status==='completed'){r.readingSoFar=r.kana??r.ja;r.progress=1;r.nominalEnd=r.started+r.duration}
    record(this.transcript,r,96)
    this.line=null
    this.emit('speech_'+status,{id:r.id,lineId:r.lineId,readingSoFar:r.readingSoFar})
  }
  advance(dt){
    if(!Number.isFinite(dt)||dt<=0||dt>.125)throw RangeError('dt must be in (0, 0.125]')
    if(!this.active&&this.queue.length)this.begin()
    const q=this.active
    if(q)dt=Math.min(dt,q.duration-q.elapsed)
    this.time+=dt
    if(q)q.elapsed+=dt
    else this.settle=Math.max(0,this.settle-dt)
    const lips=this.lips()
    const ready=this.driver.tick(dt,this,lips)
    if(ready?.then)return ready.then(()=>this.finishTick(q))
    return this.finishTick(q)
  }
  finishTick(q){
    if(q!==this.active)return this.busy
    if(q&&q.elapsed>=q.duration-1e-8&&this.line&&this.line.playback==='playing'&&!q.doneSpeech){
      q.duration+=Math.max(.015,Math.min(.10,(1-this.line.progress)*q.track.duration))
    }
    if(q&&q.elapsed>=q.duration-1e-8){
      if(this.line)this.endLine('completed')
      const feedback=this.driver.finish?.(this)??{}
      this.result={id:q.id,index:q.index,...feedback}
      this.receipts.get(q.id).steps.push(clone(this.result))
      this.emit('step_finished',this.result)
      if(feedback.reached===false&&(q.step.interact||q.step.shoes||q.step.rest||q.step.move||own(q.step,'support'))){
        this.queue=this.queue.filter(x=>x.id!==q.id)
        this.terminal(q.id,'completed',{skipped:q.count-q.index-1})
      }else if(q.index+1===q.count)this.terminal(q.id,'completed')
      this.active=null
      this.settle=feedback.settle??.68
    }
    return this.busy
  }
  get busy(){return !!(this.active||this.queue.length||this.settle>1e-8||this.running)}
  state(detail='compact'){
    const full=detail==='full',q=this.active
    const driver=this.driver.observe(full,this)
    return rounded({
      version:1,revision:this.revision,seq:this.seq,time:this.time,
      status:q?'acting':this.queue.length?'queued':this.settle>1e-8?'settling':this.running?'idle':'rest',
      world:this.world,actor:this.actor,...driver,supports:availableSites(this.world),
      active:q?{id:q.id,index:q.index,count:q.count,elapsed:q.elapsed,duration:q.duration,step:q.step}:null,
      queue:this.queue.map(({id,index,step})=>full?{id,index,step}:{id,index}),
      receipts:[...this.receipts.values()].slice(full?-64:-4),result:this.result,speech:this.line,transcript:this.transcript.slice(full?-96:-4),events:this.events.slice(full?-96:-6)
    })
  }
}
