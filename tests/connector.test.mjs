import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter,once} from 'node:events'
import {subscription} from '../connector/codex.mjs'
import {sessionServer,siteOrigins} from '../connector/loopback.mjs'
import {catalog,context,answer,signal} from './fixtures.mjs'

function host({isolated=true,ephemeral=true,wait=false}={}){
  const events=new EventEmitter(),ops=[],ready=new EventEmitter()
  let closed=false
  const call=async(method,params)=>{
    ops.push({method,params})
    if(method==='account/read')return {account:{type:'chatgpt',email:'private@example.invalid'}}
    if(method==='model/list')return {data:[
      {model:'vision',displayName:'Test only',inputModalities:['text','image'],supportedReasoningEfforts:[{reasoningEffort:'low'}]},
      {model:'hidden',hidden:true,inputModalities:['text','image']},
      {model:'text',inputModalities:['text']}
    ]}
    if(method==='thread/start')return {thread:{id:'thread',ephemeral},isolatedDynamicTools:isolated}
    if(method==='turn/start'){
      ready.emit('start')
      if(!wait)queueMicrotask(()=>{
        events.emit('item/completed',{threadId:'thread',item:{type:'agentMessage',text:JSON.stringify(answer)}})
        events.emit('turn/completed',{threadId:'thread',turn:{id:'turn',status:'completed',items:[]}})
      })
      return {turn:{id:'turn'}}
    }
  }
  const client=subscription({call,events,get closed(){return closed},close(){closed=true}},'/empty')
  return {client,events,ops,ready}
}
test('local approval exposes only model labels. Isolated turn contains no file input or tools',async()=>{
  const {client,ops}=host()
  const info=await client.start()
  assert.deepEqual(info,{state:'ready',models:[{id:'vision',label:'Test only'}]})
  const ctx=context()
  const result=await client.decide({...ctx,model:'vision'},catalog,signal())
  assert.deepEqual(result,answer)
  const {params:p}=ops.find(x=>x.method==='thread/start')
  assert.deepEqual([p.isolatedDynamicTools,p.ephemeral,p.environments,p.dynamicTools,p.sandbox,p.approvalPolicy],
    [true,true,[],[],'read-only','never'])
  const turn=ops.find(x=>x.method==='turn/start').params
  assert.ok(turn.input.every(i=>i.type==='text'||i.type==='image'&&i.url.startsWith('data:image/jpeg;base64,')))
  assert.equal(turn.input.filter(i=>i.type==='image').length,2)
  assert.equal(turn.outputSchema.additionalProperties,false)
  assert.equal(ops.at(-1).method,'thread/unsubscribe')
  await assert.rejects(client.decide({...ctx,model:'text'},catalog,signal()),{code:'no_model'})
  await client.close(true)
  assert.equal(ops.at(-1).method,'account/logout')
})
for(const mode of [{isolated:false},{ephemeral:false}])test('no prompt if the runtime cannot confirm '+Object.keys(mode)[0],async()=>{
  const {client,ops}=host(mode)
  await client.start()
  await assert.rejects(client.decide({...context(),model:'vision'},catalog,signal()),{code:'isolation'})
  assert.equal(ops.some(x=>x.method==='turn/start'),false)
  await client.close()
})
test('stopping a turn requests its interruption, unsubscribes and drops event listeners',async()=>{
  const {client,ops,ready,events}=host({wait:true})
  await client.start()
  const ctl=new AbortController(),started=once(ready,'start')
  const wait=client.decide({...context(),model:'vision'},catalog,ctl.signal)
  await started
  ctl.abort()
  await assert.rejects(wait,{code:'canceled'})
  assert.ok(ops.some(x=>x.method==='turn/interrupt'&&x.params.turnId==='turn'))
  assert.equal(events.listenerCount('item/completed'),0)
  assert.equal(events.listenerCount('turn/completed'),0)
  assert.equal(ops.at(-1).method,'thread/unsubscribe')
  await client.close()
})
test('loopback only accepts approved origins and one active, revocable session',async t=>{
  assert.throws(()=>siteOrigins('http://example.org'))
  assert.throws(()=>siteOrigins('https://example.org/path'))
  const allow='https://moka.example'
  const {client,ops}=host()
  const server=sessionServer({origins:siteOrigins(allow),catalog,connect:async()=>client})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const post=(path,body={},key='',origin=url)=>fetch(url+'/'+path,{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Moka-Local':'1','X-Moka-Session':key},body:JSON.stringify(body)})
  assert.equal((await post('allow',{origin:allow},'','https://foreign.example')).status,403)
  assert.equal((await post('allow',{origin:'https://foreign.example'})).status,403)
  assert.equal((await post('next')).status,401)
  assert.equal(ops.length,0)
  const {key,state}=await (await post('allow',{origin:allow})).json()
  assert.equal(state,'ready')
  assert.equal((await post('allow',{origin:allow})).status,409)
  assert.equal((await post('next',{},key)).status,400)
  const {snapshot,vision}=context()
  const ok=await post('next',{id:1,model:'vision',snapshot,vision},key)
  assert.deepEqual(await ok.json(),{decision:answer})
  assert.equal((await post('logout',{},key)).status,200)
  assert.equal((await post('status',{},key)).status,401)
  assert.equal(ops.at(-1).method,'account/logout')
})
test('subscription login accepts only the official PKCE destination and cancels unused logins',async()=>{
  for(const target of ['https://auth.openai.com','https://wrong.example']){
    const events=new EventEmitter(),ops=[]
    const call=async method=>{
      ops.push(method)
      if(method==='account/read')return {account:null}
      if(method==='account/login/start')return {type:'chatgpt',loginId:'test-only',authUrl:target+'/test?state=fixture&code_challenge=q&code_challenge_method=S256'}
    }
    const c=subscription({call,events,close(){}},'/empty')
    if(target.includes('wrong'))await assert.rejects(c.start(),{code:'auth'})
    else assert.equal((await c.start()).state,'pending')
    await c.close()
    assert.equal(ops.at(-1),'account/login/cancel')
  }
})
