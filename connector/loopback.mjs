import {createServer} from 'node:http'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {connectCodex} from './codex.mjs'
import {problem} from '../src/web/decision.mjs'
import {pairPage,localClient,styles} from './popup.mjs'

const allowedErrors=new Set(['cli','connector','isolation','canceled','busy','auth','format','request','no_model','timeout','offline','provider','access','pair'])
const network='127.0.0.1'
export function siteOrigins(extra){
  const known=new Set(['http://localhost:5195','http://127.0.0.1:5195','https://toiru99.github.io'])
  if(extra){
    const url=new URL(extra)
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Use an HTTPS origin without a path.')
    known.add(url.origin)
  }
  return known
}
function sessionKey(){return randomBytes(32).toString('hex')}
function matches(key,token){
  return typeof token==='string'&&/^[\da-f]{64}$/.test(token)&&timingSafeEqual(Buffer.from(key),Buffer.from(token))
}
async function bodyOf(req){
  let count=0,chunks=[]
  for await(const chunk of req){
    count+=chunk.length
    if(count>3200000)throw problem('request')
    chunks.push(chunk)
  }
  try{
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if(data&&typeof data==='object'&&!Array.isArray(data))return data
  }catch{}
  throw problem('request')
}
const idleLimit=25*60*1000,loginLimit=210000
export function sessionServer({origins,connect=connectCodex,catalog,now=Date.now}){
  let current=null
  const release=async(s,logout=false)=>{
    if(!s||current!==s)return
    current=null
    s.job?.abort()
    await s.client?.close(logout)
  }
  const expired=s=>s&&(s.client?.closed||now()-s.last>=(s.waiting?loginLimit:idleLimit))
  const tick=setInterval(()=>{
    if(expired(current))release(current).catch(()=>{})
  },20000)
  tick.unref()
  const server=createServer({maxHeaderSize:8192,requestTimeout:20000,headersTimeout:8000},async(req,res)=>{
    const expected=network+':'+server.address().port
    const same='http://'+expected
    const headers={
      'Cache-Control':'no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    }
    const send=(status,data,type='application/json')=>{
      if(res.destroyed||res.writableEnded)return
      res.writeHead(status,{...headers,'Content-Type':type+'; charset=utf-8'})
      res.end(type==='application/json'?JSON.stringify(data):data)
    }
    const deny=()=>send(403,{error:'access'})
    if(req.headers.host!==expected||req.headers['sec-fetch-dest']==='iframe')return deny()
    if(req.method==='GET'){
      if(req.url==='/pair'||req.url==='/')return send(200,pairPage,'text/html')
      if(req.url==='/local.js')return send(200,'('+localClient.toString()+')('+JSON.stringify([...origins])+','+idleLimit+')','text/javascript')
      if(req.url==='/pair.css')return send(200,styles,'text/css')
      if(req.url==='/favicon.ico')return send(204,'','image/x-icon')
      return send(404,{error:'request'})
    }
    if(req.method!=='POST'||req.headers.origin!==same||req.headers['x-moka-local']!=='1'||
       req.headers['content-type']!=='application/json'||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return deny()
    try{
      const body=await bodyOf(req)
      if(expired(current))await release(current).catch(()=>{})
      if(req.url==='/allow'){
        if(!origins.has(body.origin))return deny()
        if(current)throw problem('busy')
        const s=current={key:sessionKey(),last:now(),waiting:true}
        try{
          s.client=await connect()
          if(current!==s||res.destroyed){await s.client.close();throw problem('canceled')}
          const info=await s.client.start()
          if(current!==s||res.destroyed)throw problem('canceled')
          s.waiting=info.state!=='ready'
          s.last=now()
          send(200,{key:s.key,...info})
          return
        }catch(e){await release(s);throw e}
      }
      const s=current
      if(!s||!matches(s.key,req.headers['x-moka-session']))throw problem('pair')
      if(req.url==='/release'||req.url==='/logout'){
        await release(s,req.url==='/logout')
        return send(200,{ok:true})
      }
      if(req.url==='/status'){
        const info=await s.client.status()
        if(current!==s)throw problem('pair')
        if(s.waiting&&info.state==='ready')s.last=now()
        s.waiting=info.state!=='ready'
        return send(200,info)
      }
      if(req.url==='/cancel'){
        if(body.id===s.id)s.job?.abort()
        return send(200,{ok:true})
      }
      if(req.url!=='/next')return send(404,{error:'request'})
      if(s.job)throw problem('busy')
      if(s.waiting||!Number.isSafeInteger(body.id)||body.id<1||typeof body.model!=='string'||
        !body.snapshot||!body.vision||JSON.stringify(body.snapshot).length>83000)throw problem('request')
      s.last=now()
      const job=s.job=new AbortController()
      s.id=body.id
      res.on('close',()=>{if(!res.writableEnded)job.abort()})
      try{
        const next=await s.client.decide(body,catalog,job.signal)
        if(current!==s||job.signal.aborted)throw problem('canceled')
        send(200,{decision:next})
      }finally{s.job=null;s.id=null}
    }catch(e){
      const code=allowedErrors.has(e.code)?e.code:'connector'
      send(code==='busy'?409:code==='pair'?401:400,{error:code})
    }
  })
  server.on('close',()=>{clearInterval(tick);release(current).catch(()=>{})})
  return server
}
