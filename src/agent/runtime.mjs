import {workbench} from './workbench.mjs'
import {roomWorld} from './space.mjs'
import {Voice} from './audio.mjs'
import {Director,rounded} from './world.mjs'
import {trip,chooseVisit} from './navigate.mjs'
import {Conversation,abortable} from './conversation.mjs'

export function runtime(scene,ui){
  const {stage,a,contract}=scene,d=new Director(contract,a)
  if(scene.withRoom)d.world=roomWorld()
  a.worldChanged(d.world)
  const voice=ui.voiceEngine??new Voice(ui.voice)
  let thinking=false
  // Only keep breathing and blinking during a live decision / audio wait.
  // The same solver owns the cloth and the body. No second tick source,
  // action clock, receipt, or synthetic movement is submitted to the agent.
  const attending=()=>!a.stopped&&!d.active&&(!!waiting||(thinking&&!d.busy))
  const blinkOut=()=>!a.stopped&&!d.busy&&d.time-a.blinkAt>=0&&d.time-a.blinkAt<.215&&a.style.blink>0
  const attend=on=>{thinking=on;wake()}
  let paused=false,waiting=null,stamp=0,last=0,playing=false,generation=0
  const m={fps:0,solveMs:0,listeningFrames:0}
  const state=(opts={})=>{
    const full=opts.detail==='full',s=d.state(full?'full':'compact')
    if(paused)s.status='paused'
    else if(waiting)s.status='preparing_voice'
    else if(s.status==='rest'&&(a.stream?.active()||a.stream?.pending))s.status='settling'
    s.audio={engine:'Moka',enabled:voice.enabled,status:voice.state,voice:'ja-JP',subtitle:'ko-KR'}
    s.view=rounded(scene.viewState())
    s.eyes=scene.sight.aim(d.world)
    s.conversation=chat.state()
    s.autonomy=wanderState()
    if(full){s.metrics=rounded({fps:m.fps,listeningFrames:m.listeningFrames,solveMs:m.solveMs,engine:a.stream?.ready?'worker':a.stream?'starting':'main',solved:a.stream?.frames??0,painted:a.stream?.presented??0});s.conversation.lines=structuredClone(chat.lines)}
    return s
  }
  const submit=input=>{
    const revision=d.revision
    let d0
    try{d0=d.examine(input)}catch{return d.submit(input,false)}
    if(d0.duplicate)return d.submit(input)
    if(!d0.keep){generation++;voice.stop();voice.cancelLoads();waiting=null}
    const accepted=d.submit(d0.d)
    if(accepted.ok&&d.revision!==revision){
      paused=false
      if(voice.enabled)voice.unlock()
      for(const step of d0.steps){if(step.speak&&voice.needs(step.speak)){voice.load(step.speak);break}}
      if(!d0.keep)last=0
      stamp++;wake();ui.render(d)
    }
    return accepted
  }
  let wandering=null,going=null
  const info=(k,v)=>{stamp++;ui.chat(k,v)}
  const wanderState=()=>({enabled:!!(wandering||chat.auto&&chat.controller),target:going,policy:wandering?'local':'connected',room:scene.withRoom})
  function leaveFree(){
    if(wandering){wandering.abort();wandering=null;going=null;info('wander',wanderState())}
  }
  const stopped=()=>({version:1,id:'stop-'+crypto.randomUUID(),mode:'stop'})
  const interrupt=()=>{
    leaveFree()
    if(d.busy||waiting||paused||d.line)submit(stopped())
  }
  function control(input){
    const plan=d.submit(input,false)
    if(!plan.ok||plan.duplicate)return plan
    const {keep}=d.examine(input)
    if(!keep){chat.cancel('command');leaveFree()}
    return submit(input)
  }
  const capture=()=>({...scene.sight.capture(d.world),time:d.time,revision:d.revision})
  const ready=async signal=>{
    signal.throwIfAborted()
    while(paused||document.hidden||d.busy||blinkOut()||a.stream?.active()||a.stream?.pending)await abortable(45,signal)
  }
  const complete=async(id,signal,show)=>{
    signal.throwIfAborted()
    let shown=false
    const reveal=()=>{if(!shown&&!signal.aborted){shown=true;show?.()}}
    const observe=e=>{
      if(e.id!==id)return
      if(e.type==='speech_started'||(e.type==='step_started'&&!d.active?.step.speak))reveal()
    }
    d.listeners.add(observe)
    try{
      while(true){
        const result=d.receipts.get(id)
        if(!result)throw Error('missing receipt')
        if(result.ended!==undefined){
          if(result.status==='completed'){
            reveal()
            await ready(signal)
          }
          return result
        }
        await abortable(40,signal)
      }
    }finally{d.listeners.delete(observe)}
  }
  const self=()=>scene.sight.self()
  const chat=new Conversation({decide:(snapshot,vision,signal)=>ui.decision({snapshot,vision,signal,catalog:contract.catalog,menu:api.optionsFor(snapshot)}),attend,read:state,execute:submit,maySpeak:()=>voice.enabled,ui:info,ready,capture,self,complete,takeOver:interrupt,catalog:contract.catalog})
  async function explore(controller){
    const {signal}=controller
    try{
      while(!signal.aborted){
        await ready(signal)
        signal.throwIfAborted()
        const current=state(),decision=chooseVisit(current,'visit-'+crypto.randomUUID())
        if(!decision)throw Error('경로를 찾을 수 없습니다.')
        going=decision.target;info('wander',wanderState())
        const receipt=submit(decision.plan)
        if(!receipt.ok)throw Error(receipt.message)
        const outcome=await complete(receipt.id,signal)
        if(outcome.status!=='completed')return
        await abortable(450+Math.random()*720,signal)
      }
    }catch(e){if(!signal.aborted)ui.message(e.message??'자율 이동을 마쳤습니다.')}
    finally{if(wandering===controller)leaveFree()}
  }
  const api=Object.freeze({
    ...workbench({state,control,complete,catalog:contract.catalog,capture,chat}),
    describe:()=>structuredClone(contract.catalog),
    schema:()=>structuredClone(contract.decision),
    getState:state,capture,selfView:self,

    validate:input=>d.submit(input,false),
    talk:(message,opts)=>{voice.unlock();return chat.talk(message,opts)},
    send:control,
    stop:()=>control(stopped()),
    go:(where,speed)=>{
      const plan=trip(state(),where,'go-'+crypto.randomUUID(),speed)
      if(!plan)return {ok:false,code:'unreachable',message:'가구나 벽에서 조금 떨어진 곳을 골라 주세요.'}
      return control(plan)
    },
    wander:(enable=true,opts={})=>{
      if(!scene.withRoom)return {ok:false,code:'room'}
      if(!enable){if(wandering||chat.controller&&chat.auto)control(stopped());return {ok:true,...wanderState()}}
      if(opts.policy!=='local'){
        if(!chat.auto||!chat.controller){
          const cue=opts.goal??'지금 이 방에서 네가 하고 싶은 일을 하나 골라서 해 봐. 새로 보이는 것에 관심을 갖고, 만족하면 편하게 마쳐 줘.'
          voice.unlock()
          chat.talk(cue,{autonomous:true,limit:opts.limit??8}).finally(()=>info('wander',wanderState()))
          info('wander',wanderState())
        }
        return {ok:true,...wanderState()}
      }
      if(!wandering){
        chat.cancel('wander');interrupt();wandering=new AbortController();info('wander',wanderState());explore(wandering)
      }
      return {ok:true,...wanderState()}
    },
    getReceipt:id=>rounded(d.receipts.get(id)??null),
    getHistory:()=>rounded(d.history),
    subscribe(fn){
      if(typeof fn!=='function')throw TypeError('event listener required')
      d.listeners.add(fn)
      return ()=>d.listeners.delete(fn)
    }
  })
  a.audioFor=spec=>voice.get(spec)
  a.lineTime=line=>line.playback==='playing'?voice.elapsed():null
  d.listeners.add(event=>{
    if(event.type==='speech_started'&&d.line?.lineId===event.lineId&&d.line?.id===event.id){
      voice.start(d.active.step.speak)
      d.line.playback=voice.state
    }
    if(event.type==='speech_interrupted'||event.type==='speech_completed')voice.stop()
    if(event.type==='blocked')ui.message('이동을 멈췄습니다. 앞에 '+(d.world.entities[event.by]?.name??event.by)+'이 있습니다.')
  })
  function waitAudio(spec){
    const g=generation
    waiting=spec;voice.status('waiting');stamp++;ui.render(d)
    voice.load(spec).finally(()=>{
      if(g!==generation)return
      waiting=null;last=0;stamp++
      if(voice.state==='waiting')voice.status('ready')
      wake()
    })
  }
  let look=null
  // Capture on actual changes of viewing direction while walking or
  // turning. The same occlusion-tested eye pass feeds model observations.
  // Throttle by angle and distance; no scene-wide label feed or webcam.
  function sampleSight(q,atEnd=false){
    if(!scene.withRoom||!q)return
    const explicit=atEnd&&q.step.sample
    if(!explicit&&(!chat.controller||!q.step.turn&&!q.step.move))return
    const pos=a.stream?.ready?a.stream.display:a
    const yaw=pos.yaw
    if(!look||look.id!==q.id)look={yaw,x:pos.position[0],z:pos.position[2],t:d.time,id:q.id,n:0}
    if(!explicit){
      const delta=Math.abs(((yaw-look.yaw+540)%360)-180)
      const dist=Math.hypot(look.x-pos.position[0],look.z-pos.position[2])
      if(look.n>=5||d.time-look.t<.3||delta<64&&dist<1.42)return
    }
    const camera=capture()
    const s=state()
    chat.seeing.see(s,camera)
    if(explicit&&chat.sweep?.id===q.id&&chat.sweep.frames.length<4)chat.sweep.frames.push(camera.image)
    look={yaw,x:pos.position[0],z:pos.position[2],t:d.time,id:q.id,n:look.n+1}
    d.emit('observed',{id:q.id,frame:camera.frame,yaw:Math.round(yaw),inFrame:camera.inFrame})
  }
  let displayed=0,slow=0,steady=0,pace=1,calmTimer=0,rafAt=0
  const originalPaint=stage.paint.bind(stage)
  let cameraMoving=false,restoreView=0,prevPose
  const glide=()=>{
    clearTimeout(restoreView)
    if(!cameraMoving){cameraMoving=true;scene.qualityFor(playing?pace:1)}
    restoreView=setTimeout(()=>{cameraMoving=false;if(!playing)scene.qualityFor(2)},225)
  }
  stage.canvas.addEventListener('pointermove',e=>{if(e.buttons)glide()},{passive:true})
  stage.canvas.addEventListener('wheel',glide,{passive:true})
  stage.paint=()=>{
    if(!cameraMoving&&!stage.resizing&&playing&&a.stream?.ready&&prevPose===a.f.placed&&!d.line&&!Object.keys(stage.movers).some(n=>n!=='agent'))return
    if(!cameraMoving&&!stage.resizing&&playing&&performance.now()-displayed<10.7&&!Object.keys(stage.movers).some(n=>n!=='agent'))return
    const t=performance.now(),delta=t-displayed
    displayed=t
    if(playing&&delta>2&&delta<5000)m.fps=m.fps*.84+.16*1000/delta

    prevPose=a.f.placed
    originalPaint()
  }
  function failure(err){
    console.error(err)
    d.cancel('runtime');d.running=false;d.settle=0;voice.stop()
    ui.message('동작 계산 중 오류가 발생했습니다. 다른 명령을 실행할 수 있습니다.',6500)
  }
  function advance(now){
    const stream=a.stream
    if(paused||document.hidden||(waiting&&!attending())){playing=false;last=0;ui.render(d);return false}
    if(stream&&!stream.ready){last=0;return true}
    // A missing solver result is not a slow GPU frame. Sample rAF only
    // after an actual draw. Require sustained load, and allow recovery.
    const gap=now-rafAt,painted=displayed>=rafAt
    rafAt=now
    if(painted&&gap>2&&gap<300&&stream?.ready){
      if(pace){
        slow=gap>39?slow+1:Math.max(0,slow-1)
        if(slow>=6){slow=steady=0;pace=0;scene.qualityFor(0)}
      }else{
        steady=gap<23?steady+1:Math.max(0,steady-4)
        if(steady>=112){slow=steady=0;pace=1;scene.qualityFor(1)}
      }
    }
    const listen=attending(),breathing=listen||blinkOut()
    const changing=stream?.active()
    const since=now-(m.lastFrame??now-33)
    if(since>=(breathing&&!cameraMoving?35:12.5)||(!d.busy&&!breathing)){
      m.lastFrame=now
      stream?.present(performance.now(),d,voice)
      if(changing)stamp++
      ui.render(d)
    }
    if(stream?.pending)return true
    if(breathing){
      // Do not begin a queued step until its audio is ready. In particular,
      // waiting for a voice must never consume a movement or a lip keyframe.
      const dt=last?(now-last)*.001:.095
      if(dt<(listen?.092:.047))return true
      last=now
      try{
        const elapsed=Math.min(.115,dt)
        d.time+=elapsed
        d.attending=listen
        const job=a.tick(elapsed,d,null)
        d.attending=false
        job?.catch(failure)
        m.listeningFrames++
      }catch(e){d.attending=false;failure(e);return false}
      return true
    }
    if(!d.busy){
      if(changing||stream?.active())return true
      playing=false;last=0;stamp++;ui.render(d)
      calmTimer=setTimeout(()=>{if(!playing&&!cameraMoving)scene.qualityFor(2)},160)
      return false
    }
    const next=d.queue[0]?.step.speak
    if(!d.active&&voice.needs(next)){waitAudio(next);playing=attending();return playing}
    if(d.active&&voice.needs(next))voice.load(next)
    const start=performance.now(),elapsed=last?Math.max(.001,(now-last)/1000):1/48
    if(elapsed<.015)return true
    last=now
    try{
      const step=d.active??d.queue[0]
      const solve=d.advance(Math.min(.115,elapsed))
      if(solve?.then)solve.then(()=>{
        sampleSight(step,d.active!==step)
        m.solveMs=m.solveMs*.82+(stream?.solverMs??0)*.18
        stamp++
      }).catch(failure)
      else{sampleSight(step,d.active!==step);m.solveMs=m.solveMs*.82+(performance.now()-start)*.18}
    }catch(err){failure(err)}
    stamp++
    ui.render(d)
    return true
  }
  function wake(){
    if(!playing&&!paused&&!document.hidden&&(attending()||blinkOut()||!waiting&&(d.busy||a.stream?.pending||a.stream?.active()))){
      clearTimeout(calmTimer)
      playing=true;rafAt=0;scene.qualityFor(pace);stage.move('agent',advance)
    }
    else stage.draw()
  }
  function togglePause(value){
    paused=value
    if(paused)voice.stop()
    else{
      voice.unlock()
      if(d.line)voice.start(d.active.step.speak,d.line.progress*d.line.duration)
      last=0;wake()
    }
    stamp++;ui.render(d)
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){voice.stop();last=0}
    else{if(!paused&&d.line)voice.start(d.active.step.speak,d.line.progress*d.line.duration);wake()}
  })
  window.addEventListener('pagehide',ev=>{voice.stop();if(!ev.persisted){leaveFree();chat.cancel('close');voice.cancelLoads();a.stream?.close();scene.sight.dispose()}})
  return {api,d,voice,chat,metrics:m,wake,get paused(){return paused},get waiting(){return !!waiting},
    togglePause,toggleIdle(){if(wandering||chat.controller)control(stopped());d.running=!d.running;if(d.running)paused=false;stamp++;wake();ui.render(d)},
    voiceToggle(){
      voice.enabled=!voice.enabled
      if(voice.enabled){voice.failed.clear();voice.unlock();voice.status('ready')}
      else {if(d.line)d.line.playback='off';voice.stop();voice.status('off');waiting=null;generation++;wake()}
      stamp++
    }}
}
