import * as THREE from './assets/vendor/three.module.min.js';
import {ease,seg,lerp} from './motion.js';

const ink='#101318',secondary='#656d7a',mint='#008968';
const smooth=(t,a,b)=>ease.inOutCubic(seg(t,a,b));
const lift=(t,a,b)=>ease.outCubic(seg(t,a,b));
const font='"Inter Variable","Noto Sans SC Variable",sans-serif';

function rounded(width,height,r){
  const x=width/2,y=height/2,s=new THREE.Shape();
  s.moveTo(-x+r,-y);s.lineTo(x-r,-y);
  s.absarc(x-r,-y+r,r,-Math.PI/2,0);
  s.lineTo(x,y-r);s.absarc(x-r,y-r,r,0,Math.PI/2);
  s.lineTo(-x+r,y);s.absarc(-x+r,y-r,r,Math.PI/2,Math.PI);
  s.lineTo(-x,-y+r);s.absarc(-x+r,-y+r,r,Math.PI,Math.PI*1.5);
  return s;
}
function body(parent,w,h,r,thickness,bevel,mat,x,y,z){
  const g=new THREE.ExtrudeGeometry(rounded(w,h,r),{
    depth:thickness,curveSegments:20,bevelEnabled:true,bevelThickness:bevel,
    bevelSize:bevel,bevelSegments:6,steps:1
  });
  const mesh=new THREE.Mesh(g,mat);
  mesh.position.set(x,y,z);parent.add(mesh);return mesh;
}
function display(parent,w,h,r,z,scale=2){
  const image=document.createElement('canvas');
  image.width=w*scale; image.height=h*scale;
  const ctx=image.getContext('2d');ctx.scale(scale,scale);
  const map=new THREE.CanvasTexture(image);
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  const g=new THREE.ShapeGeometry(rounded(w,h,r),24);
  const v=g.getAttribute('position'),uv=g.getAttribute('uv');
  for(let i=0;i<v.count;i++)uv.setXY(i,v.getX(i)/w+.5,v.getY(i)/h+.5);
  const plane=new THREE.Mesh(g,new THREE.MeshBasicMaterial({map,transparent:true}));
  plane.position.z=z;parent.add(plane);
  function rect(x,y,width,height,radius,col){
    ctx.beginPath();ctx.roundRect(x,y,width,height,radius);ctx.fillStyle=col;ctx.fill();
  }
  function type(s,x,y,size,weight=560,color=ink,align='center'){
    ctx.fillStyle=color;ctx.font=weight+' '+size+'px '+font;
    ctx.textBaseline='middle';ctx.textAlign=align;ctx.fillText(s,x,y);
  }
  function stroke(points,color,width){
    ctx.beginPath();ctx.lineCap='round';ctx.lineJoin='round';
    points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();
  }
  function grad(x,y,u,v,...colors){
    const f=ctx.createLinearGradient(x,y,u,v);
    colors.forEach((col,i)=>f.addColorStop(i/(colors.length-1),col));return f;
  }
  return {ctx,plane,rect,type,stroke,grad,map};
}
function thumbnail({ctx,rect,grad},x,y){
  rect(x-42,y-42,84,84,20,grad(x-32,y-42,x+24,y+42,'#e4edfb','#c1d3e9'));
  for(const side of [-1,1]){
    ctx.save();ctx.translate(x+side*15,y-5);ctx.rotate(-side*.4);
    ctx.shadowColor='#3555804a';ctx.shadowBlur=8;ctx.shadowOffsetY=7;
    rect(-5,0,10,33,5,grad(-5,0,5,0,'#b7c2d0','white','#f3f6fa'));
    rect(-12,-14,24,25,12,grad(-10,-13,8,12,'white','#fefeff','#bccbdc'));
    ctx.shadowColor='transparent';rect(side*6-3,-9,6,12,3,'#2b3543');ctx.restore();
  }
}
function frontPanel(ui,t,state,shine){
  const {ctx,rect,type,stroke,grad,map}=ui;
  const pending=state==='pending',returned=state==='returned',ended=state==='closed';
  rect(0,0,460,938,0,grad(0,0,100,938,'#ffffff','#f7f9fc','#edf1f6'));
  type('9:41',77,37,19,700);
  rect(166,19,128,37,20,'#050608');
  rect(262,30,14,14,7,'#161d29');rect(267,33,5,5,3,'#39465a');
  for(let i=0;i<4;i++)rect(354+i*6,42-i*4,4,5+i*4,2,ink);
  rect(390,30,31,16,4,ink);rect(393,33,25,10,2,'#f6f8fb');rect(394,34,21,8,1,ink);
  stroke([[49,88],[38,99],[49,110]],ink,3.4);
  type(pending?'确认付款':returned?'退款详情':'支付详情',230,101,24,640);
  if(pending){
    thumbnail(ui,230,240);
  }else{
    const k=lift(t,.01,.38);
    ctx.save();ctx.translate(230,236);ctx.scale(.8+.2*k,.8+.2*k);
    rect(-72,-72,144,144,72,'#dff6ef');
    ctx.shadowBlur=19;ctx.shadowOffsetY=10;ctx.shadowColor='#00825338';
    rect(-55,-55,110,110,55,grad(-30,-50,24,50,'#29d3a2','#009669'));
    ctx.shadowColor='transparent';
    stroke([[-24,0],[-7,17],[26,-17]],'white',10);
    ctx.restore();
  }
  type(pending?'待付款':returned?'退款已到账':'支付成功',230,351,35,675,pending?ink:mint);
  type((pending?'':returned?'+':'−')+'¥59.90',230,439,69,705,ink);
  rect(24,521,412,233,30,'#fff');
  thumbnail(ui,89,589);
  type('无线耳机',153,574,25,655,ink,'left');
  type('云朵白   × 1',153,609,19,460,secondary,'left');
  rect(51,655,356,1,0,'#e4e7ec');
  type('订单状态',52,701,21,510,secondary,'left');
  type(ended||returned?'已关闭':pending?'待支付':'确认中',405,701,22,640,ended?'#b34a1a':ink,'right');
  const press=pending?smooth(t,4.45,4.74):0;
  rect(36+6*press,795+4*press,388-12*press,73-8*press,37,pending?'#1767ed':'#e1e8f0');
  type(pending?'确认支付  ¥59.90':'完成',230,831,25,605,pending?'white':ink);
  rect(149,914,162,6,3,ink);
  ctx.save();ctx.globalCompositeOperation='screen';
  const x=shine*700-340;
  rect(0,0,460,938,0,grad(x,0,x+440,155,'#fff0','#ffffff22','#fff0'));
  ctx.restore();map.needsUpdate=true;
}
function toastImage(ui){
  const {ctx,rect,type,stroke,grad,map}=ui;
  ctx.clearRect(0,0,640,230);
  ctx.shadowColor='#1b2b493d';ctx.shadowBlur=42;ctx.shadowOffsetY=23;
  rect(40,21,560,151,38,grad(42,25,585,160,'#fff','#ecf0f6'));
  ctx.shadowColor='transparent';
  ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();
  rect(70,54,84,84,23,grad(70,54,138,138,'#ff9955','#e44c17'));
  ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.beginPath();ctx.arc(112,96,26,0,Math.PI*2);ctx.stroke();
  stroke([[112,80],[112,97],[126,105]],'#fff',4);
  type('订单已关闭',180,75,32,700,ink,'left');
  type('超过付款时限，库存已释放',180,121,24,500,secondary,'left');
  type('刚刚',564,71,19,490,secondary,'right');
  map.needsUpdate=true;
}
export function productStudio(w,h){
  const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(w,h,false);
  const cam=new THREE.PerspectiveCamera(2*Math.atan(540/3300)*180/Math.PI,16/9,10,9000);
  cam.position.z=3300;
  const scene=new THREE.Scene(),phone=new THREE.Group();
  scene.add(phone);
  const sweep={value:0};
  const metal=new THREE.ShaderMaterial({
    uniforms:{sweep},
    vertexShader:`varying vec3 n,p;void main(){n=normalMatrix*normal;p=position;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 n,p;uniform float sweep;
      void main(){
        vec3 r=reflect(vec3(0.,0.,-1.),normalize(n));
        float y=p.y*.005+.3*p.x*.003+sweep;
        float lum=.54+.22*sin(y*2.)+.13*sin(p.z*.19)+.15*r.x;
        lum+=.48*pow(abs(cos(y*1.6+r.x)),18.);
        lum+=.4*pow(abs(sin(y*3.)),65.);
        gl_FragColor=vec4(vec3(.91,.95,1.)*lum,1.);
      }`
  });
  const plastic=new THREE.MeshBasicMaterial({color:0x080a0d});
  body(phone,489,966,80,43,5,metal,0,0,-34);
  body(phone,483,960,79,6,3,plastic,0,0,13);
  body(phone,476,953,76,2,2,new THREE.MeshBasicMaterial({color:0x1c2027}),0,0,19);
  body(phone,473,950,74,1,1,plastic,0,0,22);
  for(const [side,y,len] of [[-1,245,44],[-1,127,80],[-1,24,80],[1,85,142]]){
    body(phone,8,len,4,13,1.7,metal,side*251,y,-19);
  }
  for(const side of [-1,1])for(const y of [-314,325]){
    body(phone,5,5,2,42,.4,new THREE.MeshBasicMaterial({color:0x535862}),side*247,y,-33);
  }
  // Give the glass its own depth plane above the bezel's bevel.
  const ui=display(phone,460,938,69,25.5);
  const toast=display(phone,640,230,0,56);
  toastImage(toast);
  return function drawPhone(ctx,{x,y,scale,rx,ry,rz,shine,t,state,notification}){
    sweep.value=shine;
    phone.position.set(x-960,540-y,0);phone.scale.setScalar(scale);
    phone.rotation.set(rx,ry,rz,'ZXY');
    frontPanel(ui,t,state,shine);
    toast.plane.visible=notification>0;
    toast.plane.material.opacity=notification;
    toast.plane.scale.setScalar(lerp(.88,1,notification));
    toast.plane.position.set(-84*notification,-144-64*(1-notification),65+46*notification);
    renderer.render(scene,cam);
    ctx.drawImage(renderer.domElement,0,0,1920,1080);
  };
}
