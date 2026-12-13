import * as T from './assets/vendor/three.module.min.js';
import {ease,seg,lerp} from './motion.js';
const pi=Math.PI;
export function build(w,h){
 const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
 renderer.setSize(w,h,false);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(30,w/h,.04,120);
 scene.background=new T.Color(0xc9d9cb);
 scene.fog=new T.FogExp2(0xfdf5e3,.009);
 const tex=(draw,W=1024,H=256)=>{
   const e=document.createElement('canvas');e.width=W;e.height=H;const p=e.getContext('2d');
   draw(p,W,H);const t=new T.CanvasTexture(e);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t
 };
 const red=0xe64222,cherry=0xa52f18,sand=0xffecc2,teal=0x194e4d,jade=0x40827a,coal=0x163332,brass=0xf4a62b;
 const mat=(col,rough=.46,metal=.06)=>new T.MeshStandardMaterial({color:col,roughness:rough,metalness:metal});
 const metal=mat(0xd3bc91,.34,.46);
 const group=(parent,x=0,y=0,z=0)=>{const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g};
 const put=(par,geo,m,x,y,z)=>{
  const o=new T.Mesh(geo,typeof m==='number'?mat(m):m);o.position.set(x,y,z);
  o.receiveShadow=true;o.castShadow=true;par.add(o);return o
 };
 const box=(par,x,y,z,w,h,d,r,m)=>{
   if(!r)return put(par,new T.BoxGeometry(w,h,d),m,x,y,z);
   r=Math.min(r,w*.49,h*.49,d*.49);
   const a=w/2-r,b=h/2-r,s=new T.Shape();
   s.moveTo(-a,-b);s.lineTo(a,-b);s.lineTo(a,b);s.lineTo(-a,b);s.closePath();
   const shape=new T.ExtrudeGeometry(s,{depth:d-r*2,bevelSize:r,bevelThickness:r,bevelSegments:6});
   shape.center();return put(par,shape,m,x,y,z)
 };
 const disk=(par,x,y,z,r,len,m,face='z')=>{
   const o=put(par,new T.CylinderGeometry(r,r,len,64),m,x,y,z);if(face==='z')o.rotation.x=pi/2;if(face==='x')o.rotation.z=pi/2;return o
 };
 function print(par,x,y,z,w,h,word,col,wt=750,font=170){
   const map=tex((p,W,H)=>{
     p.fillStyle=col;p.textAlign='center';p.textBaseline='middle';
     p.font=wt+' '+font+'px "Inter Variable","Noto Sans SC Variable",sans-serif';
     p.fillText(word,W/2,H/2);
   },Math.round(w/h*256),256);
   const o=put(par,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}),x,y,z);
   o.castShadow=false;return o
 }
 const ao=tex((p,W,H)=>{const g=p.createRadialGradient(W/2,H/2,0,W/2,H/2,W/2);g.addColorStop(0,'#170602dd');g.addColorStop(.7,'#331a0940');g.addColorStop(1,'#12090000');p.fillStyle=g;p.fillRect(0,0,W,H)},256,256);
 function shade(par,x,y,z,w,d,alpha=.71){
   const o=put(par,new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map:ao,transparent:true,opacity:alpha,depthWrite:false}),x,y,z);
   o.rotation.x=-pi/2;o.castShadow=false;
 }
 const sky=new T.HemisphereLight(0xe5f4ff,0xffdfcd,1.56);scene.add(sky);
 const sun=new T.DirectionalLight(0xfff7e9,2.22);sun.position.set(-5,9,6);sun.castShadow=true;
 Object.assign(sun.shadow.camera,{left:-8,right:8,top:8,bottom:-8,near:.05,far:40});
 sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.00026;sun.shadow.normalBias=.012;scene.add(sun);
 const rim=new T.DirectionalLight(0xffebc5,1.22);rim.position.set(3,5,-4);scene.add(rim);
 const base=group(scene);
 box(base,0,-.22,0,920,.4,920,0,0x80afa9);
 const depot=group(base,0,0,-2);
 shade(depot,0,0,0,10,5,.95);
 box(depot,0,.3,0,6.7,.53,2.88,.16,teal);
 box(depot,0,2.46,0,6.34,4.26,2.59,.24,red);
 box(depot,0,4.54,0,6.54,.23,2.73,.1,sand);
 box(depot,0,4.75,0,6.45,.23,2.71,.11,red);
 box(depot,0,2.14,1.34,4.92,3.7,.34,.12,cherry);
 box(depot,0,2.14,1.49,4.68,3.52,.43,.14,sand);
 box(depot,0,2.05,1.64,4.28,3.21,.33,.11,coal);
 for(const x of [-2.73,2.73]){
    for(let i=0;i<5;i++)box(depot,x,1.36+i*.18,1.32,.37,.076,.064,.025,cherry);
    for(const y of [.8,4.23])disk(depot,x,y,1.32,.08,.06,metal);
    disk(depot,x,3.35,1.34,.205,.14,cherry);disk(depot,x,3.35,1.47,.154,.16,brass);
 }
 for(let j=0;j<8;j++)box(depot,3.175,3.5-j*.23,.08,.06,.104,1.26,.024,cherry);
 print(depot,0,4.24,1.35,4.74,.47,'订 单 处 理 站','#fff1cf',680,194);
 const shutter=group(depot,0,0,1.88);
 for(let j=0;j<13;j++)box(shutter,0,j*.212,.02,4.06,.215,.14,.048,j===0?jade:teal);
 box(shutter,0,1.86,.155,3.02,.9,.18,.088,coal);

 print(shutter,0,1.86,.256,2.96,.77,'已 关 单','#ffe8b6',785,188);
 const sign=group(depot,0,5.43,.04);
 box(sign,0,0,0,3.59,1.33,.66,.2,teal);
 box(sign,0,0,.32,3.28,1.11,.16,.079,coal);
 const clocks=['29:58','29:59','30:00','30:01','30:02'].map(s=>print(sign,0,0,.413,3.22,1.09,s,'#ffdf94',640,201));
 for(const x of [-2.62,2.62]){
  disk(depot,x,4.93,.16,.36,.18,metal,'y');
  disk(depot,x,5.15,.16,.26,.43,brass,'y');
  put(depot,new T.SphereGeometry(.26,32,24),brass,x,5.33,.16)
 }
 const belt=group(base,0,0,0);
 box(belt,0,.53,5.9,4.23,.73,12.29,.12,teal);
 for(let j=0;j<32;j++){
   const z=-.11+j*.386;
   disk(belt,0,.808,z,.186,3.82,j%2?metal:sand,'x');
   for(const d of [-1,1])disk(belt,2.153*d,.61,z,.062,.054,metal,'x')
 }
 for(const d of [-1,1]){
  box(belt,d*2.015,.821,5.83,.28,.29,12.26,.105,red);
  box(belt,d*2.014,.352,5.83,.282,.08,12.26,.024,brass)
 }
 const letter=group(base,0,1,2.2);
 shade(letter,0,.014,0,4.33,1.36);
 const card=group(letter,0,.16,0);
 box(card,0,.94,0,3.07,2.02,.26,.109,0xffd576);
 const flap=new T.Shape();flap.moveTo(-1.46,1.86);flap.lineTo(1.46,1.86);flap.lineTo(0,.78);flap.closePath();
 const mesh=put(card,new T.ExtrudeGeometry(flap,{depth:.05,bevelThickness:.032,bevelSize:.034,bevelSegments:3}),0xffedb6,0,0,.16);
 disk(card,0,.87,.256,.35,.14,red);disk(card,0,.87,.348,.278,.062,cherry);
 for(const [x,y,a,l] of [[-.09,.82,-.78,.177],[.044,.89,.82,.344]])box(card,x,y,.4,l,.064,.047,.022,sand).rotation.z=a;
 print(card,0,1.56,.251,2.24,.456,'支付回调','#883d28',750,197);
 print(card,0,.254,.145,2.41,.265,'P09     /     ¥59.90','#783b23',653,196);
 card.rotation.x=-.14;

 for(const side of [-1,1]){
  for(let i=0;i<4;i++){
   const x=side*(4.2+i*1.82),z=-1.7-i*.75;
   shade(base,x,0,z,3.8,3);
   for(let j=0;j<1+(i*2+side+2)%3;j++){
    const pkg=group(base,x,.775+j*1.48,z);
    pkg.rotation.y=.22*side;
    box(pkg,0,0,0,1.68,1.47,1.57,.053,i%2?0xeeb25f:0xd69c5a);
    box(pkg,0,0,0,.31,1.5,1.62,.01,sand);
    box(pkg,.44,.14,.788,.43,.34,.014,.005,0xfff2de);
    for(let k=0;k<7;k++)box(pkg,.28+k*.05,.135,.798,.012+k%2*.016,.225,.007,0,coal)
   }
  }
 }

 return (ctx,t)=>{
   const k=seg(t,.65,6.14),gate=ease.inOutCubic(seg(t,3.56,4.11));
   shutter.position.y=3.31-gate*2.14;shutter.scale.y=.003+.997*gate;
   clocks.forEach((o,i)=>o.visible=i===Math.floor(Math.max(0,Math.min(4,t-2))));
   card.scale.setScalar(.82);
   letter.position.z=lerp(6.2,.46,k);card.rotation.x=-.15+Math.sin(30*t)*.009+.13*Math.exp(-8*Math.max(0,t-6.18))*Math.sin(15*Math.max(0,t-6.18));
   const p=ease.inOutCubic(seg(t,0,8.6));
   cam.position.set(9-2.1*p,7.7+.4*p,14.16+.63*p);cam.lookAt(0,3.27,2.7-2.4*p);
   renderer.render(scene,cam);ctx.drawImage(renderer.domElement,0,0,1920,1080);
 }
}
