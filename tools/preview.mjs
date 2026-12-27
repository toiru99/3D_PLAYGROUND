import http from 'node:http'
import {readFile,realpath} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=await realpath(fileURLToPath(new URL('../dist/',import.meta.url)))
const port=Number(process.env.PORT??5195)
const types={'.svg':'image/svg+xml','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.bin':'application/octet-stream','.webp':'image/webp','.json':'application/json','.txt':'text/plain; charset=utf-8','.png':'image/png','.woff2':'font/woff2','.mjs':'text/javascript; charset=utf-8'}
const server=http.createServer(async(req,res)=>{
  try{
    if(!['GET','HEAD'].includes(req.method)||!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host))throw Error()
    const url=new URL(req.url,'http://localhost')
    if(url.pathname==='/3D_PLAYGROUND'){res.writeHead(308,{Location:'/3D_PLAYGROUND/'});res.end();return}
    const file=decodeURIComponent(url.pathname).replace(/^\/(3D_PLAYGROUND\/)?/,'')||'index.html'
    if(file.includes('..')||!/^[-.\w/]+$/.test(file))throw Error()
    const target=await realpath(path.resolve(root,file))
    if(!target.startsWith(root+path.sep))throw Error()
    const type=types[path.extname(target)]
    if(!type)throw Error()
    const content=await readFile(target)
    res.writeHead(200,{...(file==='moka-connect.mjs'?{'Content-Disposition':'attachment; filename="moka-connect.mjs"'}:{}),'Content-Type':type,'Content-Length':content.length,'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'})
    res.end(req.method==='GET'?content:undefined)
  }catch{res.writeHead(404);res.end('Not found')}
})
server.listen(port,'127.0.0.1',()=>console.log('Moka preview http://localhost:'+port+'/3D_PLAYGROUND/'))
