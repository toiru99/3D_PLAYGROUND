// Room coordinates in metres. Mesh builders and the navigation layer read
// these same dimensions. "at" is the visible attention point, "floor" the footprint.
export const bounds=[-3.2,3.2,-2.8,2.8]
export const furnishings={
  listener:{name:'대화 상대',at:[0,1.48,2.23],kind:'person',yaw:180,radius:.20,solid:true,stand:[0,1.04]},
  desk:{name:'작업 책상',samples:[[-1.186,.776,-1.801],[-.44,.788,-1.947],[-1.983,.793,-1.973]],at:[-1.16,.85,-2.11],floor:[-1.19,-2.16,1.72,.73],stand:[-.82,-1.27]},
  journal:{name:'그림 노트',at:[-.84,.827,-2.045],stand:[-.86,-1.31],yaw:0,
    use:{interaction:'book',handle:[-.746,.829,-1.94],stateKey:'page'}},
  lamp:{name:'책상 조명',samples:[[-1.649,1.345,-2.267],[-1.647,1.202,-2.124],[-1.884,1.124,-2.26],[-1.785,.827,-2.17]],at:[-1.649,1.20,-2.26],stand:[-1.77,-1.32],yaw:0,
    use:{interaction:'button',handle:[-1.54,.849,-1.866],stateKey:'lampOn'}},
  mug:{name:'금테 꽃무늬 찻잔',at:[-1.28,.854,-1.938],stand:[-1.29,-1.32],yaw:0,
    use:{interaction:'cup',rest:'mat',portions:24}},
  mat:{name:'책상 컵받침',samples:[[-1.28,.802,-1.85],[-1.367,.802,-1.938]],at:[-1.28,.801,-1.938],stand:[-1.29,-1.32],yaw:0,
    use:{interaction:'coaster',handle:[-1.28,.854,-1.938]}},
  tray:{name:'서랍장 쟁반',at:[2.81,.801,.383],stand:[2.23,.38],yaw:-90,
    use:{interaction:'coaster',handle:[2.81,.854,.383]}},
  curtain:{name:'창가 속커튼',samples:[[-2.04,1.42,-2.307],[-.055,1.42,-2.307],[-1.86,2.52,-2.352],[-.25,2.52,-2.352],[-1.05,2.76,-2.492]],at:[-.081,1.537,-2.346],stand:[-.50,-1.28],yaw:0,
    use:{interaction:'curtain',handle:[-.49,.849,-1.92],stateKey:'curtainsOpen'}},
  window:{name:'바다가 보이는 창가',at:[-1.11,1.75,-2.71],stand:[-.55,-1.26]},
  books:{name:'책장',at:[-2.66,1.28,-2.27],floor:[-2.64,-2.48,.82,.42],stand:[-2.38,-1.55]},
  sofa:{name:'소파',samples:[[1.442,.468,-1.815],[1.442,.944,-2.35],[.575,.68,-1.914],[2.31,.68,-1.914]],at:[1.38,.69,-1.932],floor:[1.44,-2.16,1.93,.86],stand:[1.44,-1.28],
    top:{at:[1.441,.4505,-2.057],size:[1.596,.651],sink:.042,
      // Obstacles on/above the top surface (x,z,width,depth) in world space.
      stops:[[1.44,-2.312,1.617,.26],[.574,-2.123,.185,.804],[2.31,-2.123,.185,.804],[.84,-2.098,.386,.245],[2.01,-2.087,.386,.245]]}},
  cushion:{name:'소파 쿠션',at:[1.99,.65,-1.87],stand:[1.87,-1.26]},
  plant:{name:'창가 화분',at:[2.72,1.08,-1.35],floor:[2.72,-1.36,.42,.42],stand:[2.14,-.76]},
  door:{name:'방문',at:[-3.14,1.22,1.18],stand:[-2.51,1.18]},
  clock:{name:'벽시계',at:[1.84,2.07,-2.72],stand:[1.32,-.78]},
  rabbit:{name:'선반 위 딸기를 안은 토끼 인형',at:[1.438,1.615,-2.53],stand:[1.516,-1.089]},
  print:{name:'딸기와 흰 토끼 그림',at:[.828,1.827,-2.69],stand:[.63,-1.15]},
  cottage:{name:'분홍 지붕의 집 그림',at:[-1.633,1.76,2.689],stand:[-1.579,1.228]},
  stars:{name:'침대 위 초승달과 별 모빌',at:[-2.567,1.462,2.654],stand:[-2.07,1.174]},
  balloon:{name:'열기구 그림',at:[.296,1.967,2.683],stand:[.2,1.84]},
  bear:{name:'잠든 곰 그림',at:[-3.098,1.965,-.467],stand:[-2.04,-.42]},
  picture:{name:'장미 꽃병 그림',at:[3.08,1.632,.369],stand:[2.31,.34]},
  sideboard:{name:'서랍장',at:[2.93,.74,.35],floor:[2.91,.35,.46,1.28],stand:[2.19,.48]},
  rug:{name:'꽃무늬 타원 러그',at:[0,.012,.12],stand:[0,.12]},
  shelf:{name:'선반',at:[-2.93,1.18,-.64],floor:[-2.95,-.64,.36,1.48],stand:[-2.14,-.52]},
  bed:{name:'침대',samples:[[-1.469,.462,1.568],[-.691,.464,1.6],[-2.46,.513,1.591],[-2.564,1.015,2.113]],at:[-1.49,.477,2.055],floor:[-1.491,2.115,2.202,1.132],stand:[-1.499,1.204],
    top:{at:[-1.468,.464,2.115],size:[2.076,1.09],sink:.041,pillow:-1,runner:.028,
      stops:[[-2.529,2.115,.107,1.116],[-2.223,2.111,.425,.748]]}},
  pillow:{name:'베개',at:[-2.187,.557,2.11],stand:[-2.17,1.205]},
  painting:{name:'딸기 케이크 그림',at:[1.52,1.55,2.692],stand:[1.62,1.92]}
}
export function roomWorld(){
  const entities={}
  for(const [id,p] of Object.entries(furnishings)){
    const {name,at,stand,kind='marker',floor}=p
    entities[id]={name,kind,at:at.slice(),solid:!!(floor||p.solid),facts:{roomProp:true,stand:stand.slice()}}
    if(p.yaw!=null)entities[id].yaw=p.yaw
    if(p.use)Object.assign(entities[id].facts,structuredClone(p.use))
    if(p.radius)entities[id].radius=p.radius
    if(floor)entities[id].facts.footprint=floor.slice()
    if(p.top)entities[id].facts.surface=[...p.top.at,...p.top.size,p.top.sink]
  }
  return {name:'모카의 방',layout:'room',facts:{lampOn:true,curtainsOpen:true,page:1,period:'afternoon'},entities}
}
export function fixed(e,id){
  return !!(e?.facts?.roomProp&&Object.hasOwn(furnishings,id))
}
export const inside=(p,pad=.268)=>p[0]>=bounds[0]+pad&&p[0]<=bounds[1]-pad&&p[2]>=bounds[2]+pad&&p[2]<=bounds[3]-pad
export function contactRadius(p,floor){
  const [x,z,width,depth]=floor
  const a=Math.max(0,Math.abs(p[0]-x)-width/2),b=Math.max(0,Math.abs(p[2]-z)-depth/2)
  return Math.hypot(a,b)
}
export function floorSweep(p,d,l,floor,r){
  // Rectangular sides plus a quarter circle at each corner. This is the
  // Minkowski sum of the footprint and the walker's support disc.
  const [x,z,width,depth]=floor,half=[width/2,depth/2],o=[p[0]-x,p[2]-z],v=[d[0],d[2]]
  let s=Infinity
  for(const k of [0,1]){
    if(Math.abs(v[k])<1e-8)continue
    const t=(-Math.sign(v[k])*(half[k]+r)-o[k])/v[k]
    if(t>=0&&t<=l&&Math.abs(o[1-k]+t*v[1-k])<=half[1-k])s=Math.min(s,t)
  }
  for(const i of [-1,1])for(const j of [-1,1]){
    const a=half[0]*i-o[0],b=half[1]*j-o[1],along=a*v[0]+b*v[1],across=a*v[1]-b*v[0]
    if(along<=0||Math.abs(across)>=r)continue
    const t=along-Math.sqrt(r*r-across*across)
    if(t>=-1e-6&&t<=l)s=Math.min(s,Math.max(0,t))
  }
  return s
}
