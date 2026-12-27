import {observation,asDecision,problem} from './decision.mjs'
import {shortlist,chooseAction} from './jev.mjs'

const origin='https://openrouter.ai'
const version='/api/v1/'
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/u,'')
const secret=()=>base64url(crypto.getRandomValues(new Uint8Array(32)))

export async function challenge(verifier){
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))))
}
export async function authorizationURL(here,verifier,state){
  const back=new URL(here)
  back.search='?mokaAuth=1';back.hash=''
  if(back.protocol!=='https:'&&!(back.protocol==='http:'&&['127.0.0.1','localhost'].includes(back.hostname)))throw problem('insecure')
  const auth=new URL('/auth',origin)
  auth.search=new URLSearchParams({callback_url:back.href,state,code_challenge:await challenge(verifier),
    code_challenge_method:'S256',expiration:'1-day'})
  return auth.href
}
export async function routerAPI(path,key,payload,signal,ms=55000,fetcher=fetch){
  const headers={}
  if(key)headers.Authorization='Bearer '+key
  if(payload)headers['Content-Type']='application/json'
  const timeout=AbortSignal.timeout(ms)
  const active=signal?AbortSignal.any([signal,timeout]):timeout
  try{
    const res=await fetcher(origin+version+path,{
      method:payload?'POST':'GET',credentials:'omit',redirect:'error',cache:'no-store',
      referrerPolicy:'no-referrer',headers,signal:active,
      body:payload?JSON.stringify(payload):undefined
    })
    if(!res.ok){
      throw problem(({400:'request',401:'auth',402:'credits',403:'access',404:'no_model',408:'timeout',413:'size',429:'rate',503:'model_busy'})[res.status]??'provider')
    }
    const data=await res.json()
    if(!data||data.error)throw problem('provider')
    return data
  }catch(e){
    signal?.throwIfAborted()
    if(timeout.aborted)throw problem('timeout')
    throw typeof e.code==='string'?e:problem('network')
  }
}
// Keep the original room open, including its pose and draft. Only the
// one-time code crosses a same-origin channel. Close it before exchanging.
export function receiveOAuth(){
  const at=new URL(location.href)
  if(at.searchParams.get('mokaAuth')!=='1')return false
  history.replaceState(null,'',at.pathname)
  const code=at.searchParams.get('code'),state=at.searchParams.get('state')
  const title=document.getElementById('loadTitle')
  document.getElementById('progress').hidden=true
  if(!code||!state||code.length>2048||!/^[a-zA-Z0-9_-]{43}$/.test(state)){
    title.textContent='승인이 취소되었어요. 이 창을 닫아 주세요.'
    return true
  }
  const ch=new BroadcastChannel('moka-or-'+state)
  title.textContent='원래 대화창에 연결하고 있어요.'
  const cleanup=setTimeout(()=>{ch.close();title.textContent='원래 대화창에서 다시 연결해 주세요.'},6500)
  ch.onmessage=e=>{
    if(e.data!=='received')return
    clearTimeout(cleanup);ch.close()
    title.textContent='이 창을 닫고 모카의 방으로 돌아가세요.'
    window.close()
  }
  ch.postMessage({state,code})
  return true
}
export async function requestKey(signal){
  signal.throwIfAborted()
  if(!isSecureContext||!globalThis.BroadcastChannel)throw problem('insecure')
  const verifier=secret(),state=secret()
  const ch=new BroadcastChannel('moka-or-'+state)
  const popup=window.open('about:blank','_blank','popup,width=540,height=760')
  if(!popup){ch.close();throw problem('popup')}
  popup.opener=null
  let timer,watch,abort
  let code
  try{
    const url=await authorizationURL(location.href,verifier,state)
    signal.throwIfAborted()
    code=await new Promise((resolve,reject)=>{
      abort=()=>reject(problem('canceled'))
      signal.addEventListener('abort',abort,{once:true})
      timer=setTimeout(()=>reject(problem('timeout')),180000)
      watch=setInterval(()=>{if(popup.closed)reject(problem('canceled'))},1250)
      ch.onmessage=({data})=>{
        if(!data||data.state!==state||typeof data.code!=='string'||!data.code||data.code.length>2048)return
        ch.postMessage('received')
        resolve(data.code)
      }
      popup.location.replace(url)
    })
  }finally{
    clearInterval(watch);clearTimeout(timer)
    if(abort)signal.removeEventListener('abort',abort)
    ch.close()
    try{popup.close()}catch{}
  }
  signal.throwIfAborted()
  const res=await routerAPI('auth/keys',null,{code,code_verifier:verifier,code_challenge_method:'S256'},signal,20000)
  if(!res.key)throw problem('auth')
  return res.key
}

export function discover(data){
  const choices=new Map(),decisions=[]
  for(const item of data??[]){
    const {id,architecture:a,supported_parameters:params,name}=item
    if(typeof id!=='string'||id.length>145||!a?.input_modalities?.includes('image'))continue
    if(/^typesafe\/jev-\d+(?:\.\d+)+$/.test(id)&&a.output_modalities?.includes('decisions'))decisions.push(id)
    if(id.startsWith('typesafe/jev-')||id.includes(':batch')||item.endpoints&&!item.endpoints.includes('/api/v1/chat/completions'))continue
    if(!a.output_modalities?.includes('text')||!params?.includes('structured_outputs')||
       !params.includes('response_format')||Number(item.context_length)<16000)continue
    const label=String(name||id).slice(0,140)
    choices.set(id,{id,label,prompt:Number(item.pricing?.prompt),completion:Number(item.pricing?.completion)})
  }
  const rank=v=>/^openai\/gpt-[\d.]+-mini$/.test(v.id)?0:/^google\/.*flash/.test(v.id)?1:/^openai\/gpt-/.test(v.id)?2:3
  const models=[...choices.values()].sort((a,b)=>rank(a)-rank(b)||(rank(a)===0?-1:1)*a.label.localeCompare(b.label,'en',{numeric:true}))
  const jev=decisions.sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))[0]??null
  return {models,jev}
}
export async function openRouter(key,signal,options={}){
  if(typeof key!=='string'||!/^sk-or-[A-Za-z0-9_.-]{6,244}$/.test(key))throw problem('auth')
  const api=(path,payload,signal,ms)=>routerAPI(path,key,payload,signal,ms,options.fetcher)
  const [,catalog,actions]=await Promise.all([
    api('key',null,signal,18000),
    api('models?output_modalities=text&input_modalities=image',null,signal,20000),
    api('models?output_modalities=decisions&input_modalities=image',null,signal,6500).catch(()=>({data:[]}))
  ])
  signal.throwIfAborted()
  const {models,jev}=discover([...(catalog.data??[]),...(actions.data??[])])
  if(!models.length)throw problem('no_model')
  const connection={
    provider:'openrouter',models,jev,model:models[0].id,fast:false,
    async decide(ctx){
      const {signal,snapshot,catalog,vision}=ctx
      if(!key)throw problem('offline')
      signal.throwIfAborted()
      if(connection.fast&&jev){
        const task=shortlist(ctx)
        if(task){
          try{
            const answer=await api('decisions',{model:jev,state:task.state,questions:task.questions},signal,2400)
            signal.throwIfAborted()
            const motion=chooseAction(task,answer)
            if(motion)return motion
          }catch(e){
            signal.throwIfAborted()
            if(['auth','credits'].includes(e.code))throw e
            // A broken or unavailable classifier should not add a second
            // timeout to subsequent turns. Restore only on explicit opt in.
            connection.fast=false
            options.fastUnavailable?.()
          }
        }
      }
      const {parts,guidance,schema}=observation(catalog,snapshot,vision)
      const model=connection.model
      if(!models.some(m=>m.id===model))throw problem('no_model')
      const out=await api('chat/completions',{
        model,stream:false,max_tokens:1750,
        messages:[{role:'system',content:guidance},{role:'user',content:parts}],
        provider:{require_parameters:true},
        response_format:{type:'json_schema',json_schema:{name:'moka_decision',strict:true,schema}}
      },signal)
      signal.throwIfAborted()
      const next=out.choices?.[0]
      if(next?.finish_reason==='length')throw problem('size')
      return asDecision(next?.message?.content,catalog,snapshot)
    },
    disconnect(){key=null;connection.fast=false}
  }
  return connection
}
