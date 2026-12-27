// Accept only bounded inline JPEGs. A browser re-encodes selected images
// without EXIF/location data. An untrusted URL is never sent to an engine.
export function validImage(uri,limit=768){
  if(typeof uri!=='string'||uri.length<64||uri.length>700000||!uri.startsWith('data:image/jpeg;base64,'))return false
  const data=uri.slice(23)
  if(data.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return false
  let bytes
  try{bytes=atob(data)}catch{return false}
  const at=i=>bytes.charCodeAt(i),word=i=>at(i)*256+at(i+1)
  if(word(0)!==0xffd8||word(bytes.length-2)!==0xffd9)return false
  let i=2
  while(i+8<bytes.length&&at(i)===255){
    while(at(i)===255)i++
    const code=at(i++),length=word(i)
    if(length<2||length+i>bytes.length)return false
    if(code===192||code===194){
      const h=word(i+3),w=word(i+5)
      return length>=8&&h>0&&w>0&&h<=limit&&w<=limit
    }
    if(code===218)return false
    i+=length
  }
  return false
}
// A deliberate survey yields four actual first-person images. Keep only a
// single bounded contact sheet for the next visual answer. These are virtual
// room cameras, never the computer screen or a webcam.
export async function surveyView(frames){
  if(!frames?.length||typeof document==='undefined')return null
  const canvas=document.createElement('canvas')
  canvas.width=720;canvas.height=456
  const g=canvas.getContext('2d',{alpha:false})
  const images=frames.slice(-4)
  try{
    await Promise.all(images.map(async(url,i)=>{
      if(!validImage(url))throw Error('frame')
      const img=new Image()
      img.src=url;await img.decode()
      g.drawImage(img,(i%2)*360,Math.floor(i/2)*228,360,228)
    }))
    const jpeg=canvas.toDataURL('image/jpeg',.87)
    if(validImage(jpeg))return jpeg
  }catch{}
  return null
}
export async function attachment(file){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>12582912)
    throw Error('12 MB 이하의 JPG, PNG, WebP 사진 한 장을 선택해 주세요.')
  let input
  try{
    input=await createImageBitmap(file)
    const k=Math.min(1,720/input.width,720/input.height)
    const c=document.createElement('canvas')
    c.width=Math.max(1,Math.round(input.width*k));c.height=Math.max(1,Math.round(input.height*k))
    const ctx=c.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height)
    ctx.drawImage(input,0,0,c.width,c.height)
    for(const quant of [.88,.75,.6]){
      const uri=c.toDataURL('image/jpeg',quant)
      if(validImage(uri))return uri
    }
    throw Error('size')
  }catch{throw Error('사진을 읽지 못했습니다. 다른 이미지를 선택해 주세요.')}
  finally{input?.close()}
}
