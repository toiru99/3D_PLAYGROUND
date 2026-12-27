// A low pile rug with a stitched botanical border. Unit scale is metres
// and the transformed canvas is already aligned to the floorboards.
export function stitch(g){
  const tau=2*Math.PI
  g.save();g.translate(0,.12)
  const seam=(a,b,width,col,dash=[])=>{
    g.beginPath();g.ellipse(0,0,a,b,0,0,tau);g.strokeStyle=col
    g.lineWidth=width;g.setLineDash(dash);g.stroke()
  }
  g.lineJoin=g.lineCap='round'
  seam(1.72,1.34,.007,'#c3848e',[.022,.019])
  seam(1.696,1.316,.005,'#e0a4a9')
  seam(1.645,1.265,.009,'#fff9e8',[.011,.016])
  seam(1.54,1.16,.008,'#d27e8d')
  seam(1.526,1.146,.004,'#f6b2b9')
  seam(1.483,1.103,.009,'#d97f97',[.009,.022])
  seam(1.452,1.072,.003,'#f8acb8')
  g.setLineDash([])
  const oval=(x,y,rx,ry,angle,c)=>{
    g.fillStyle=c;g.beginPath();g.ellipse(x,y,rx,ry,angle,0,tau);g.fill()
  }
  for(let i=0;i<36;i++){
    const a=(i+.5)*tau/36
    const r=1.583,b=1.203
    g.save();g.translate(r*Math.sin(a),b*Math.cos(a));g.rotate(Math.atan2(-b*Math.sin(a),r*Math.cos(a)))
    const c=i%3===0?'#c9637b':i%3===1?'#f79cac':'#c87c71'
    for(let j=0;j<6;j++){
      const t=j*tau/6
      oval(.023*Math.cos(t),.023*Math.sin(t),.014,.008,t,c)
    }
    oval(0,0,.007,.007,0,'#cb9b60')
    for(const side of [-1,1]){
      g.save();g.scale(side,1)
      oval(.066,.004,.025,.01,-.42,'#90a18a')
      oval(.078,-.009,.021,.008,.63,'#9fae9a')
      oval(.099,.001,.006,.006,0,'#d3a95f')
      g.restore()
    }
    g.restore()
  }
  g.restore()
}
