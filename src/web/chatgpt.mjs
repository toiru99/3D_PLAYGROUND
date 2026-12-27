import {asDecision,problem} from './decision.mjs'
const loopback='http://127.0.0.1:5196'

// Only a specifically opened local window can pair. A private MessagePort
// is transferred once. The hosted site sees no OAuth URL or login token.
export function chatGPT(signal,onDisconnect){
  signal.throwIfAborted()
  const popup=window.open(loopback+'/pair#'+encodeURIComponent(location.origin),'_blank','popup,width=525,height=640')
  if(!popup)throw problem('popup')
  return new Promise((resolve,reject)=>{
    let port,interval,deadline,ready=false,closed=false,id=0,active=null
    const deadlineIn=(ms,code)=>{clearTimeout(deadline);deadline=setTimeout(()=>end(code),ms)}
    const abort=()=>end('canceled')
    function end(code,logout=false){
      if(closed)return
      closed=true
      clearInterval(interval);clearTimeout(deadline)
      signal.removeEventListener('abort',abort)
      window.removeEventListener('message',pair)
      if(active)active.fail(problem('canceled'))
      if(port&&ready&&logout){
        // Revoking a local pairing and signing out of the OS credential
        // store are separate results. Wait for the latter to be confirmed.
        return new Promise(done=>{
          const finish=ok=>{clearTimeout(timer);port.close();done(ok)}
          const timer=setTimeout(()=>finish(false),10500)
          port.onmessage=({data})=>{if(data?.type==='closed')finish(data.signedOut===true)}
          try{port.postMessage({type:'close',logout:true})}catch{finish(false)}
        })
      }
      if(port){
        port.postMessage({type:'close',logout:false});port.close()
      }else{try{popup.close()}catch{}}
      if(!ready)reject(problem(code))
      else if(code!=='canceled')onDisconnect()
    }
    function send({catalog,snapshot,vision,signal},model){
      signal.throwIfAborted()
      if(closed)throw problem('pair')
      if(active)throw problem('busy')
      const next=++id
      return new Promise((resolve,reject)=>{
        const cancel=()=>{
          port.postMessage({type:'cancel',id:next})
          finish(problem('canceled'))
        }
        const timer=setTimeout(()=>{port.postMessage({type:'cancel',id:next});finish(problem('timeout'))},110000)
        function finish(error,decision){
          clearTimeout(timer)
          signal.removeEventListener('abort',cancel)
          if(active?.id===next)active=null
          if(error)reject(error)
          else{
            try{resolve(asDecision(decision,catalog,snapshot))}catch(e){reject(e)}
          }
        }
        active={id:next,fail:finish}
        signal.addEventListener('abort',cancel,{once:true})
        try{port.postMessage({type:'step',id:next,model,snapshot,vision})}catch{finish(problem('connector'))}
      })
    }
    function message({data}){
      if(!data||closed)return
      if(data.type==='pending'&&!ready)deadlineIn(220000,'timeout')
      if(data.type==='error')end(typeof data.code==='string'?data.code:'connector')
      if(data.type==='closed')end('pair')
      if(data.type==='models'&&!ready){
        const models=Array.isArray(data.models)?data.models.filter(m=>typeof m?.id==='string'&&typeof m.label==='string').slice(0,100):[]
        if(!models.length){end('no_model');return}
        ready=true
        clearTimeout(deadline)
        signal.removeEventListener('abort',abort)
        const connection={
          provider:'chatgpt',model:models[0].id,models,
          decide(ctx){return send(ctx,connection.model)},
          disconnect(logout=false){return end('canceled',logout)}
        }
        resolve(connection)
      }
      if(active&&data.id===active.id){
        if(data.type==='result')active.fail(null,data.decision)
        if(data.type==='failed')active.fail(problem(data.code||'provider'))
      }
    }
    function pair(e){
      if(e.origin!==loopback||e.source!==popup||e.data?.type!=='moka-hello'||port)return
      window.removeEventListener('message',pair)
      const channel=new MessageChannel()
      port=channel.port1;port.onmessage=message
      popup.postMessage({type:'moka-pair'},loopback,[channel.port2])
    }
    signal.addEventListener('abort',abort,{once:true})
    window.addEventListener('message',pair)
    deadlineIn(5200,'connector')
    interval=setInterval(()=>{if(popup.closed)end(ready?'pair':'canceled')},900)
  })
}
