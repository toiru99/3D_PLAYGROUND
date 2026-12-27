// The host owns a separate ChatGPT sign-in profile. The bridge never reads
// a token, the user's Codex conversations, the current project or API keys.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdir,stat,chmod} from 'node:fs/promises'
import {join,delimiter,isAbsolute} from 'node:path'
import {homedir} from 'node:os'
import {EventEmitter} from 'node:events'
import {problem,asDecision,observation} from '../src/web/decision.mjs'

const ID='moka_room'
const finish=code=>Object.assign(new Error(code),{code})
const isFile=path=>stat(path).then(r=>r.isFile(),()=>false)
async function program(){
  // Never invoke a shell, including npm's Windows command wrapper.
  for(const dir of (process.env.PATH??'').split(delimiter)){
    if(!isAbsolute(dir))continue
    if(process.platform==='win32'){
      const native=join(dir,'codex.exe')
      if(await isFile(native))return [native,[]]
      const js=join(dir,'node_modules','@openai','codex','bin','codex.js')
      if(await isFile(js))return [process.execPath,[js]]
    }else{
      const binary=join(dir,'codex')
      if(await isFile(binary))return [binary,[]]
    }
  }
  throw problem('cli')
}
export function rpcFor(child){
  let next=0,closed=false
  const events=new EventEmitter(),pending=new Map()
  const send=obj=>{
    if(closed||!child.stdin.writable)throw problem('cli')
    child.stdin.write(JSON.stringify(obj)+'\n')
  }
  const end=()=>{
    if(closed)return
    closed=true
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(problem('cli'))}
    pending.clear();events.emit('end')
  }
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity})
  lines.on('line',text=>{
    let msg
    try{msg=JSON.parse(text)}catch{return}
    if(!msg||typeof msg!=='object'||closed)return
    if(msg.method){
      // A model tool call must never turn into a host operation.
      if(Object.hasOwn(msg,'id')){
        try{send({id:msg.id,error:{code:-32601,message:'No client tools'}})}catch{}
        return
      }
      if(['account/login/completed','turn/completed','item/completed','thread/closed'].includes(msg.method)){
        events.emit(msg.method,msg.params)
      }
      return
    }
    const p=pending.get(msg.id)
    if(!p)return
    clearTimeout(p.timer);pending.delete(msg.id)
    if(msg.error)p.reject(problem(p.error))
    else p.resolve(msg.result)
  })
  child.on('error',end);child.on('exit',end);child.stdin.on('error',end);child.stdout.on('error',end)
  return {
    events,send,get closed(){return closed},
    async call(method,params={},error='connector',timeout=18000){
      const id=++next
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{pending.delete(id);reject(finish('timeout'))},timeout)
        pending.set(id,{resolve,reject,timer,error})
        try{send({id,method,params})}catch(e){clearTimeout(timer);pending.delete(id);reject(e)}
      })
    },
    close(){
      end();lines.close();child.stdin.end()
      const timer=setTimeout(()=>{if(child.exitCode===null)child.kill()},2500)
      timer.unref()
    }
  }
}
export async function connectCodex(){
  const root=join(homedir(),'.moka-room')
  const profile=join(root,'login'),cwd=join(root,'empty')
  for(const path of [root,profile,cwd]){
    await mkdir(path,{recursive:true,mode:0o700})
    if(process.platform!=='win32')await chmod(path,0o700)
  }
  const [exe,args]=await program()
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>
    /^(path|systemroot|windir|localappdata|appdata|userprofile|home|temp|tmp|tmpdir|comspec|pathext|lang|dbus_session_bus_address|xdg_runtime_dir)$/i.test(name)))
  env.CODEX_HOME=profile
  const child=spawn(exe,[...args,'app-server','--stdio','--forced-login-method','chatgpt',
    '-c','cli_auth_credentials_store="keyring"','-c','history.persistence="none"'],
    {env,cwd,shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']})
  const rpc=rpcFor(child)
  try{
    await rpc.call('initialize',{clientInfo:{name:ID,title:'Moka',version:'1.0.0'},capabilities:{experimentalApi:true}},'cli')
    rpc.send({method:'initialized',params:{}})
    return subscription(rpc,cwd)
  }catch(e){rpc.close();throw e}
}
export function subscription(rpc,cwd){
  const {events,call}=rpc
  let pending=null,loginError=false,models=new Map()
  events.on('account/login/completed',p=>{
    if(p?.loginId!==pending)return
    pending=null;loginError=!p.success
  })
  const status=async()=>{
    if(loginError)throw problem('auth')
    if(pending)return {state:'pending'}
    const info=await call('account/read',{refreshToken:false},'auth')
    if(info.account?.type!=='chatgpt')return {state:'signed_out'}
    if(!models.size){
      const list=await call('model/list',{limit:100,includeHidden:false},'no_model')
      const choices=list.data.filter(m=>!m.hidden&&m.inputModalities?.includes('image')&&m.inputModalities.includes('text'))
      for(const m of choices.sort((a,b)=>Number(b.isDefault)-Number(a.isDefault))){
        const id=m.model||m.id
        if(!/^[a-zA-Z0-9._-]{1,104}$/.test(id))continue
        const effort=m.supportedReasoningEfforts?.some(r=>r.reasoningEffort==='low')?'low':undefined
        models.set(id,{id,label:m.displayName??id,effort})
      }
      if(!models.size)throw problem('no_model')
    }
    return {state:'ready',models:Array.from(models.values(),({id,label})=>({id,label}))}
  }
  async function start(){
    loginError=false
    const account=await status()
    if(account.state!=='signed_out')return account
    const data=await call('account/login/start',{type:'chatgpt'},'auth')
    pending=data.loginId
    const url=new URL(data.authUrl)
    if(!pending||data.type!=='chatgpt'||url.origin!=='https://auth.openai.com'||
        url.searchParams.get('code_challenge_method')!=='S256'||!url.searchParams.get('code_challenge')||!url.searchParams.get('state'))throw problem('auth')
    // This URL stays in the local approval window.
    return {state:'pending',url:url.href}
  }
  async function close(logout=false){
    if(pending)await call('account/login/cancel',{loginId:pending},'auth',3000).catch(()=>{})
    try{if(logout)await call('account/logout',{},'auth',8000)}
    finally{pending=null;models.clear();rpc.close()}
  }
  async function decide({snapshot,vision,model},catalog,signal){
    const choice=models.get(model)
    if(!choice)throw problem('no_model')
    const packet=observation(catalog,snapshot,vision)
    signal.throwIfAborted()
    const t=await call('thread/start',{
      model,cwd,ephemeral:true,isolatedDynamicTools:true,environments:[],dynamicTools:[],
      approvalPolicy:'never',sandbox:'read-only',
      baseInstructions:packet.guidance,
      developerInstructions:'This is a single observation in a virtual room. Respond only with the requested JSON decision. No tools or external actions.'
    },'isolation')
    const id=t?.thread?.id
    try{
      // Older builds may ignore an unrecognised flag. Never submit even
      // a single image unless the host confirms both isolation properties.
      if(!id||t.isolatedDynamicTools!==true||t.thread.ephemeral!==true)throw problem('isolation')
      const raw=await singleTurn(rpc,id,choice,packet,signal)
      signal.throwIfAborted()
      return asDecision(raw,catalog,snapshot)
    }finally{
      if(id)await call('thread/unsubscribe',{threadId:id},'connector',3000).catch(()=>{})
    }
  }
  return {start,status,decide,close,get closed(){return rpc.closed}}
}
async function singleTurn({call,events},threadId,model,packet,signal){
  signal.throwIfAborted()
  const input=packet.parts.map(p=>p.type==='text'?{type:'text',text:p.text,text_elements:[]}:
    {type:'image',url:p.image_url.url})
  let turnId,buffer='',timeout,settle,fail
  const done=new Promise((a,b)=>{settle=a;fail=b})
  const onItem=p=>{
    if(p.threadId===threadId&&p.item?.type==='agentMessage'&&p.item.phase!=='commentary')buffer=p.item.text
  }
  const onDone=p=>{
    if(p.threadId!==threadId||turnId&&p.turn.id!==turnId)return
    if(p.turn.status!=='completed'){fail(problem('provider'));return}
    const final=p.turn.items?.findLast(item=>item.type==='agentMessage'&&item.phase!=='commentary')
    settle(final?.text??buffer)
  }
  const onEnd=()=>fail(problem('connector'))
  const cancel=()=>fail(problem('canceled'))
  events.on('item/completed',onItem);events.on('turn/completed',onDone);events.on('end',onEnd)
  signal.addEventListener('abort',cancel,{once:true})
  timeout=setTimeout(()=>fail(problem('timeout')),85000)
  const interrupt=()=>turnId&&call('turn/interrupt',{threadId,turnId},'connector',2400).catch(()=>{})
  let canceled=false
  try{
    const started=call('turn/start',{threadId,model:model.id,input,effort:model.effort,
      environments:[],approvalPolicy:'never',outputSchema:packet.schema},'provider')
    started.then(r=>{turnId=r.turn.id;if(canceled)interrupt()},()=>fail(problem('provider'))).catch(onEnd)
    return await done
  }catch(e){
    canceled=true
    await interrupt()
    throw e
  }finally{
    clearTimeout(timeout)
    signal.removeEventListener('abort',cancel)
    events.off('item/completed',onItem);events.off('turn/completed',onDone);events.off('end',onEnd)
  }
}
