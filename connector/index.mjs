import {sessionServer,siteOrigins} from './loopback.mjs'

const port=5196
const extra=process.argv.slice(2).find(value=>value.startsWith('--origin='))?.slice(9)
const origins=siteOrigins(extra)
const server=sessionServer({origins,catalog:__MOKA_CATALOG__})
server.on('error',e=>{
  console.error(e.code==='EADDRINUSE'?'모카 연결기가 이미 실행 중이거나 5196 포트를 사용하고 있습니다.':'모카 연결기를 시작할 수 없습니다.')
  process.exitCode=1
})
server.listen(port,'127.0.0.1',()=>{
  console.log('모카 연결기 · 127.0.0.1:'+port)
  console.log('브라우저에서 모카의 방을 열고 ChatGPT 연결을 눌러 주세요.')
  console.log('연결할 수 있는 주소',Array.from(origins).join('  '))
  console.log('연결기를 끄려면 Ctrl+C 키를 누르세요.')
})
for(const name of ['SIGINT','SIGTERM'])process.once(name,()=>{
  server.close()
  server.closeAllConnections()
})
