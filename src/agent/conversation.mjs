import {signs} from './gestures.mjs'
import {Perception,verifyAction,travelRecord} from './perception.mjs'
import {compilePolicy,agentSchema} from './policy.mjs'
import {validImage,surveyView} from './vision.mjs'
const problems={
  offline:'대화 모델에 연결해 주세요.',
  busy:'앞 대화가 정리되는 중입니다. 잠시 후 다시 시도해 주세요.',invalid:'메시지는 1자에서 800자까지입니다.',
  image:'첨부 이미지를 다시 확인해 주세요.',request:'대화에 전달할 상태가 너무 크거나 잘못된 형식입니다.',
  format:'응답의 대사나 동작 형식을 확인해 주세요.',
  stale:'다른 명령이 먼저 들어와 늦은 응답은 적용하지 않았습니다.',
  canceled:'답변을 중단했습니다.',bridge:'연결을 확인한 다음 다시 시도해 주세요.',
  not_reached:'동작을 확인할 수 없어 멈췄습니다. 마지막 상태는 그대로 유지했습니다.',
  model_http_400:'이번 관찰 내용이 모델의 입력 범위를 넘었습니다.',
  loop:'같은 반응이 반복돼 대화를 멈췄습니다.',error:'모델 응답을 처리하지 못했습니다.'
}
export function abortable(ms,signal){
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const cancel=()=>{clearTimeout(timer);reject(signal.reason)}
    const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve()},ms)
    signal.addEventListener('abort',cancel,{once:true})
  })
}
export class Conversation{
  constructor(io){
    Object.assign(this,io)
    this.lines=[];this.controller=null;this.seq=0;this.index=0;this.phase='idle';this.reason=null
    this.turnId=null;this.count=0;this.last=null;this.seeing=new Perception()
  }
  state(){return {status:this.phase,turns:this.seq,turnId:this.turnId,line:this.index,latest:this.lines.at(-1)?.id??null,
    reason:this.reason,thinking:!!this.controller,hasAttachment:!!this.attached,limit:this.limit??8,completed:this.count,observations:this.seeing.frame,feedback:this.last,autonomous:!!(this.controller&&this.auto)}}
  phaseOf(key,reason=null){
    this.phase=key;this.reason=reason
    this.ui('phase',this.state())
  }
  cancel(reason='canceled'){
    if(!this.controller)return
    this.controller.abort();this.controller=null;this.attached=false;this.attend?.(false)
    const l=this.lines.at(-1)
    if(l?.status==='acting'){
      const s=this.read()
      const t=s.speech?.id===l.id?s.speech:s.transcript.find(x=>x.id===l.id)
      l.status='interrupted'
      if(t?.status!=='completed'){
        l.spoken=t?.readingSoFar??''
        l.ja='';l.ko=''
        this.ui('cut',l)
      }
    }
    this.phaseOf('interrupted',reason);this.ui('ready')
  }
  error(code,detail){
    const r={ok:false,code,message:problems[code]??problems.error,...(detail?{detail}:{})}
    this.ui('error',r);return r
  }
  async request(snapshot,vision,signal){return this.decide(snapshot,vision,signal)}
  observe(input='',turn={line:1,limit:8},feedback=null,picture=null){
    const state=this.read()
    const {image:eyes,...camera}=picture&&picture.revision===state.revision&&picture.time===state.time?picture:this.capture()
    const self=this.self()
    const s={...state,eyes:camera}
    this.seeing.see(s,camera)
    const snapshot=this.seeing.snapshot(s,this.lines,input,turn,feedback)
    return {state,camera,vision:{eyes,self},snapshot}
  }
  describe(){
    const {snapshot,vision}=this.observe()
    return {snapshot,vision,schema:agentSchema(this.catalog,snapshot)}
  }
  async talk(input,opts={}){
    if(typeof input==='object'&&input){opts=input;input=opts.user}
    const {image,limit=8,autonomous=false}=opts
    if(typeof input!=='string'||!input.trim()||input.length>800||!Number.isInteger(limit)||limit<1||limit>10)return this.error('invalid')
    if(image&&!validImage(image))return this.error('image')
    const user=input.trim()
    this.cancel('new_user')
    this.takeOver()
    const token=this.controller=new AbortController(),{signal}=token
    const turnId=this.turnId='chat-'+(++this.seq)+'-'+crypto.randomUUID().slice(0,8)
    this.sweep=null
    const done=[],log=[],scans=[],attempts=[]
    this.index=0;this.limit=limit;this.attached=!!image;this.reason=null;this.last=null;this.auto=autonomous
    this.ui('question',{user,image,autonomous})
    let active,feedback=null,picture=null,endReason,completed,closing=false,retries=0,measured
    try{
      // A final observation is reserved for confirmation or an honest refusal.
      for(let n=1;n<=limit;n++){
        this.index=n
        this.phaseOf('observing')
        await this.ready(signal)
        signal.throwIfAborted()
        const turn={id:turnId,line:n,limit,log,scans,autonomous,completed,closing}
        const {state,camera,vision,snapshot}=this.observe(user,turn,feedback,picture)
        picture=null
        const {eyes,self}=vision
        this.ui('sight',{image:eyes,self,...camera})
        scans.push(Math.round(state.body.yaw+state.body.senses.headYaw))
        if(image)vision.attachment=image
        const pictures=this.sweep?.frames
        this.sweep=null
        if(pictures?.length){
          const view=await surveyView(pictures)
          signal.throwIfAborted()
          if(view)vision.survey=view
        }
        this.phaseOf('thinking')
        let response
        this.attend?.(true)
        try{response=await this.request(snapshot,vision,signal)}
        finally{
          if(this.controller===token){
            this.attend?.(false)
            if(this.attend)await this.ready(signal)
          }
        }
        signal.throwIfAborted()
        this.ui('model','online')
        const id=turnId+'-b'+n
        let command
        const reject=(reason,details)=>{
          const attempted=response.actions?.map(x=>x.do).filter(Boolean).slice(0,5)
          this.last=feedback={outcome:'rejected',reason,details,attempted}
          log.push({attempted,reason})
          const redundant=reason==='already_measured'&&measured
          // A reached prerequisite is not proof of the next requested action.
          // Preserve the failed observation until it is corrected or declined.
          if(redundant){
            closing=true;this.last=feedback=measured
          }else{
            completed=undefined
            closing=++retries>=2
          }
          this.ui('rejected',feedback)
          if(n===limit)endReason='not_reached'
        }
        // Validate before any words reach either audio or transcript, and
        // return precondition failures as observations, never fake success.
        try{
          {
            if(response.unfulfilled){reject('unfinished_physical_request',response.unfulfilled);continue}
            if(response.declinedTarget){reject('wrong_object_find_requested_target',response.declinedTarget);continue}
            const {measuredRequest,sceneQuestion,...decision}=response
            command=compilePolicy(decision,state,snapshot,id,this.catalog,measuredRequest===true)
            if(measuredRequest===true)log.push({result:'confirmed_from_motion',checked:snapshot.feedback?.tests})
            if(!command&&!done.length&&!autonomous){reject('answer_or_decline');continue}
          }
        }catch(e){
          if((e.code==='plan'||e.code==='schema')){reject(e.issue??'invalid_fields',e.details??e.path);continue}
          throw Object.assign(Error('format'),{code:'format',detail:e.path??e.message})
        }
        if(!command){endReason='end';break}
        const {actions,mode}=response
        const physical=mode==='act'
        const said=command.steps.find(q=>q.speak)?.speak
        const ko=said?.ko??'',ja=said?.ja??''
        const end=physical?false:mode==='unable'||response.end
        const motion=actions.map(x=>x.do??x.motion)
        const sig=JSON.stringify(actions.map(t=>[t.do??t.motion,t.part??'body',t.to??'none',t.args??[]]))
        // Contact is transient. After a confirmed touch the hands may be
        // at rest again. A duplicate plan must not replay it indefinitely.
        if(physical&&completed&&measured){
          const repeat=measured.interaction&&actions.some(x=>x.do===measured.interaction.kind&&x.to===measured.interaction.target)
          const sameTests=response.check.length&&response.check.every(c=>measured.tests.some(t=>t.passed&&t.read===c.read&&t.op===c.op&&t.value===c.value))
          if(repeat||attempts.at(-1)===sig||sameTests&&actions.every(q=>attempts.at(-1)?.includes('"'+q.do+'"')||['sit_up','stand','near','release'].includes(q.do))){
            closing=true;reject('already_measured');continue
          }
        }
        const spokenKey=x=>(x??'').normalize('NFKC').replace(/[\s\p{P}]+/gu,'')
        if(ja&&done.some(x=>spokenKey(x.ja)===spokenKey(ja)||ko&&spokenKey(x.ko)===spokenKey(ko))){
          if(mode==='reply'&&done.at(-1).ko){endReason='end';break}

          reject('repeated_line');continue
        }
        // Compare repeat attempts against measured state, not user wording.
        if(physical&&attempts.at(-1)===sig&&feedback&&(!feedback.moved||['missed','blocked','not_reached'].includes(feedback.outcome))){
          reject('repeated_unsuccessful_attempt',{prior:feedback.outcome});continue
        }
        await this.ready(signal)
        signal.throwIfAborted()
        if(response.sceneQuestion&&actions.some(a=>a.do==='survey'))this.sweep={id,frames:[]}
        const receipt=this.execute(command)
        if(!receipt.ok){
          if(receipt.code==='stale')throw Object.assign(Error('revision'),{code:'stale'})
          reject(receipt.code,receipt.path);continue
        }
        attempts.push(sig)
        retries=0
        active={turnId,id,index:n,user:!done.length?user:null,ko,ja,motion,decision:command,
          mode,goal:response.goal,end,status:'acting',observed:{frame:camera.frame,time:state.time,revision:state.revision,position:camera.position,direction:camera.direction,inFrame:camera.inFrame}}
        this.lines.push(active)
        if(this.lines.length>40)this.lines.shift()
        this.phaseOf('responding')
        // Once the validated command is accepted, its subtitle can be read
        // in chat. In-scene speech, vowels and gestures still wait for audio.
        const preview=!!(ja&&!physical&&command.steps[0].speak&&this.maySpeak?.())
        if(preview)this.ui('preview',active)
        const outcome=await this.complete(id,signal,()=>this.ui(preview?'playing':'reply',active))
        signal.throwIfAborted()
        if(outcome.status!=='completed')throw Object.assign(Error('canceled'),{code:'canceled'})
        active.status='completed';active.outcome=outcome.outcome
        let travel
        if(physical){
          const after=this.read()
          picture=this.capture()
          travel=travelRecord(snapshot.self.root,[0,2].map(i=>Math.round(100*after.body.position[i])),snapshot)
          const verified=verifyAction(state,after,outcome,response.check??[],picture)
          active.verified=this.last=feedback=verified
          // A repeated pose may have a clear physical signature even when
          // the planner did not request an arbitrary numerical threshold.
          const finalAction=actions.at(-1)
          const shapes=verified.handShapes
          if(verified.outcome==='executed'&&finalAction&&shapes){
            const side=finalAction.part==='leftArm'?'left':finalAction.part==='rightArm'?'right':null
            const required=side?[side]:signs[finalAction.do]?.[1]==='arms'?['left','right']:['right']
            if(required.every(k=>shapes[k]?.id===finalAction.do))verified.outcome='verified'
          }
          measured=verified.outcome==='verified'?verified:undefined
          completed=measured?actions.map(a=>a.do+(a.to&&a.to!=='none'?' '+a.to:'')).join(' → '):undefined
          // Completing the visible subgoal is only a candidate for END.
          // The next observation may still call for another action.
          closing=false
          this.ui('checked',active)
        }else{feedback=null;closing=false;completed=undefined;measured=null}
        log.push({goal:response.goal,actions:motion,...(physical&&actions.some(x=>x.part&&x.part!=='body')?{parts:actions.map(x=>x.part??'body')}:{}),...(physical&&response.sceneQuestion?{sceneQuestion:true}:{}),say:ko||undefined,ja:ja||undefined,
          ...(physical&&response.end?{terminal:true}:{}),...(travel?{travel}:{}),result:feedback?.outcome??outcome.outcome,
          ...(feedback?.interaction?{performed:[feedback.interaction.kind,feedback.interaction.target,feedback.interaction.reached]}:{})})
        if(!autonomous&&response.mode==='reply'&&response.remember)this.seeing.write(response)
        done.push(active)
        active=null
        if(end){endReason=mode==='unable'?'unable':'end';break}
      }
      signal.throwIfAborted()
      const last=done.at(-1),reason=endReason??(this.index===limit?'limit':'end')
      const spoken=done.findLast(x=>x.ko)
      this.controller=null;this.attached=false;this.count++
      this.phaseOf('ended',reason)
      this.ui('ready')
      return {ok:reason!=='not_reached',turnId,id:last?.id??null,reason,lines:done,log,feedback:this.last,ko:spoken?.ko??'',ja:spoken?.ja??'',decision:last?.decision}
    }catch(e){
      if(signal.aborted||this.controller!==token)return {ok:false,turnId,code:'canceled'}
      if(active){active.status='interrupted';active.ja='';active.ko='';this.ui('cut',active)}
      this.controller=null;this.attached=false
      const code=typeof e.code==='string'?e.code:'bridge'
      this.phaseOf('error',code)
      this.ui('ready')
      return this.error(code,e.detail)
    }
  }
}
