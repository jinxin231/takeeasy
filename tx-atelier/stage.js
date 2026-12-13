import {stageSize,setupCanvas,seg,lerp,ease} from './motion.js';
import {DUR,CUES} from './timeline.js';
const {W,H}=stageSize(),c=setupCanvas(document.querySelector('canvas'),W,H);
const dir=new URLSearchParams(location.search).get('dir')||'movie';
const PI=Math.PI, tau=2*PI;
const ink='#151716', bone='#fff9e4', gold='#ffbf5d', coral='#e94526';
const mov=(t,a,b)=>ease.inOutCubic(seg(t,a,b));
function group(x,y,s,r,f){c.save();c.translate(x,y);c.scale(s,s);c.rotate(r);f();c.restore()}
function rect(x,y,w,h,col,r=0){c.fillStyle=col;c.beginPath();c.roundRect(x,y,w,h,r);c.fill()}
function oval(x,y,rx,ry,col){c.fillStyle=col;c.beginPath();c.ellipse(x,y,rx,ry,0,0,tau);c.fill()}
function poly(col,...a){c.beginPath();c.moveTo(a[0],a[1]);for(let i=2;i<a.length;i+=2)c.lineTo(a[i],a[i+1]);c.closePath();c.fillStyle=col;c.fill()}
function line(x,y,u,v,col,w=2){c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle=col;c.lineWidth=w;c.stroke()}
function grad(x,y,a,b,...cols){
 const g=c.createLinearGradient(x,y,a,b);cols.forEach((v,i)=>g.addColorStop(i/(cols.length-1),v));return g
}
function light(x,y,w,h,color){group(x,y,1,0,()=>{c.scale(w,h);const g=c.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');rect(-1,-1,2,2,g)})}
function text(str,x,y,px,wt=600,col=ink,align='center',space=0){
 c.fillStyle=col;c.font=wt+' '+px+'px "Inter Variable","Noto Sans SC Variable",sans-serif';c.letterSpacing=space+'px';c.textAlign=align;c.textBaseline='middle';c.fillText(str,x,y)
}
let seed;
function roll(){seed=seed*16807%2147483647;return seed/2147483647}
function shadow(x,y,b,col){c.shadowOffsetX=x;c.shadowOffsetY=y;c.shadowBlur=b;c.shadowColor=col}
const clear=()=>shadow(0,0,0,'transparent');
function noise(){
 const n=document.createElement('canvas');n.width=512;n.height=512;
 const d=n.getContext('2d'),im=d.createImageData(512,512);seed=23;
 for(let j=0;j<im.data.length;j+=4){im.data.fill(roll()>.5?255:0,j,j+3);im.data[j+3]=Math.floor(roll()*24)}
 d.putImageData(im,0,0);return c.createPattern(n,'repeat')
}
const grain=noise();
function clock(t){
 oval(0,0,128,128,'#182636');oval(0,0,118,118,'#673f2f');oval(0,0,114,114,grad(-50,-95,35,85,'#d66939','#ffd77d','#fff6ca'));
 for(let i=0;i<60;i++)group(0,0,1,i*PI/30,()=>rect(-2,-105,i%5?1.7:5,i%5?8:22,'#362938'));
 for(let i of [3,9])text(i||12,67*Math.sin(i*PI/6),-67*Math.cos(i*PI/6),24,700,'#4b3432');
 group(0,0,1,PI,()=>rect(-4,-65,8,82,'#342a2a',4));
 group(0,0,1,Math.min(0,(t-4)*PI/18),()=>rect(-3,-96,6,108,'#322126',3));
 oval(0,0,10,10,'#1f2934');oval(0,0,5,5,'#fa7e39');light(0,0,228,222,'#ffad4e3e');
}
function roof(x,y,w,h){
 poly('#11273a',x-w,y,x-w*.66,y-h,x+w*.65,y-h,x+w,y);
 poly('#254055',x-w,y,x-w*.66,y-h,x-w*.48,y-h,x-w*.7,y);
 for(let i=-7;i<=7;i++)line(x+i*w*.125,y,x+i*w*.081,y-h,'#071c30',2);
 rect(x-w-5,y,w*2+10,10,'#091c30');rect(x-w-5,y,w*2+10,2,'#8ba7b0')
}
function tower(t){
 const deep='#081b2e',navy='#112e46';
 rect(-145,-166,290,980,grad(-145,0,140,0,'#35556a','#1c384a','#10243a','#08152b'));
 for(let j=0;j<20;j++)rect(-145,-159+50*j,290,2,'#06162899');
 for(const dx of [-148,131]){
  rect(dx,-170,18,980,navy);rect(dx,-170,3,980,'#487184');
 }
 for(let i=-1;i<=1;i++){
  rect(i*75-26,220,52,205,deep,26);rect(i*75-18,231,36,186,grad(0,231,0,395,'#8f4435','#ffad4e','#5e3027'),19);
  for(let j=0;j<7;j++)rect(i*75-19,267+j*23,38,5,navy);
  rect(i*75-2,229,4,189,navy)
 }
 for(let y of [-172,143,435]){
  rect(-169,y,338,26,deep);rect(-180,y-7,360,10,navy);rect(-180,y-8,360,3,'#7b8c8f');rect(-165,y+24,330,6,'#06192d')
 }
 clock(t);
 roof(0,-191,185,93);rect(-87,-359,174,80,deep);
 for(let i=-2;i<=2;i++)rect(i*31-11,-338,21,51,'#f6b466',12);
 roof(0,-354,115,68);poly(deep,-66,-414,0,-524,66,-414);
 line(0,-500,0,-589,deep,6);oval(0,-548,8,8,gold);
 rect(-192,463,384,96,deep);
 for(let j=-3;j<=3;j++)rect(j*49-12,576,24,76,'#ffb957',12)
}
function skyline(y,t,d,shade){
 seed=451+d;
 for(let i=-3;i<29;i++){
  const x=i*102-75-d*t*6,w=80+roll()*114,h=50+roll()*240;
  const base=y-h;
  rect(x,base,w,h+300,shade);
  if(roll()>.35)rect(x+10,base-16,55,30,shade);
  if(roll()>.32){rect(x+26,base-64,3,65,shade);rect(x+19,base-54,18,2,shade)}
  for(let u=x+11;u<x+w-11;u+=17)for(let j=base+12;j<y;j+=21)
    if(roll()>.72)rect(u,j,8,11,roll()>.5?'#ffd5838d':'#a8dae459',1);
 }
}
function cable(x,y,w,drop,col,size){
 c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+w*.53,y+drop,x+w,y-67);c.lineWidth=size;c.strokeStyle=col;c.stroke()
}
function plane(t,x,y,s,r){
 group(x,y,s,r,()=>{
  c.globalCompositeOperation='screen';light(0,0,375,154,'#ffae404f');c.globalCompositeOperation='source-over';
  poly('#ffc865',-158,-86,192,0,-32,16);
  poly('#b4522b',-32,16,192,0,-70,81);
  poly('#803733',-70,81,-38,0,192,0);
  poly(grad(-130,42,174,-12,'#ffb040','#fff4b7','#ffda69'),-206,-19,192,0,-67,52);
  line(-205,-19,190,0,'#ffffd5',2);
  line(-154,-85,190,0,'#fffad4',2);
  group(-92,4,1.2,-.12,()=>{line(-9,-2,-3,5,'#a74928',4);line(-3,5,10,-7,'#a74928',4)});
 })
}
function night(t,title=true){
 seed=721;
 rect(0,0,1920,1080,grad(0,-20,0,1000,'#071930','#17406a','#628ba4','#e7bc9c','#df6853'));
 light(1255,561,1062,741,'#fdc8989f');
 for(let i=0;i<245;i++)oval(roll()*1920,roll()*460,roll()*1.7,.93,'#ffefd6aa');
 light(796,264,565,565,'#ffecbc92');oval(796,264,154,154,'#fff5d4');
 for(let i=0;i<130;i++){
   const a=roll()*tau,b=roll()*118;
   oval(796+Math.cos(a)*b,264+Math.sin(a)*b,roll()*20,roll()*13,'#e9b96e18')
 }
 for(let i=0;i<10;i++){
   group(roll()*2360-230-t*6,250+roll()*380,roll()*.78+.5,-.07,()=>{
     const cloud=grad(0,-91,0,17,'#ffdeb366','#ffd29f08');
     for(let j=0;j<18;j++){
        const x=roll()*590-295;
        oval(x,12,98+roll()*63,(1-Math.abs(x)/310)*(23+88*roll()),cloud)
     }
   })
 }
 for(let i=0;i<85;i++){
  const y=315+roll()*408,x=roll()*2270-120-t*5;
  oval(x,y,roll()*300,1+roll()*8,'#fff4cb26');
 }
 for(let i=0;i<3;i++){
  const h=680+53*i;
  const points=[-30,1080];for(let x=-30;x<2000;x+=7){
   const y=h-80*Math.sin(x/217+i*1.7)-48*Math.cos(x/80)-roll()*21;
   points.push(x,y);
  }
  poly(['#55648866','#4f6880aa','#3d6076'][i],...points,2000,1080);
 }
 skyline(925,t,1,'#40556a');light(950,748,1638,205,'#ffd9b493');
 skyline(1079,t,2,'#233951');
 const x=1450-14*t;
 group(x,494,.94,0,()=>tower(t));
 const p=seg(t,0,6), bounce=seg(t,6,7.65),px=lerp(-185,x-125,p)-105*ease.outCubic(bounce),py=487-102*Math.sin(p*PI*1.6)+17*Math.cos(t*1.6)+239*bounce*bounce-47*Math.sin(bounce*PI);
 seed=53;
 for(let j=0;j<86;j++){
   const k=roll(),u=Math.max(0,p-k*.48),xx=lerp(-185,x-125,u),yy=487-102*Math.sin(u*PI*1.6)+17*Math.cos(u*9.6);
   const f=roll()*2.4;
   const dy=(roll()-.5)*112*k;if(t<6+k)oval(xx,yy+dy,f*1.6,f,'#ffe496bc')
 }
 plane(t,px,py,1.24-.65*p,.68*bounce-.23*Math.cos(p*PI*1.6)+.034*Math.sin(t*4));
 for(let j=0;j<3;j++)cable(-100,9+j*32,880,211,'#0d1c31',j+2);
 group(-55*t,0,1,0,()=>{
  for(const x0 of [391,2150]){
   rect(x0,543,22,735,'#0b1727');rect(x0-88,597,193,13,'#0b1727');
   for(let i=-2;i<=2;i++){rect(x0+i*39,568,8,30,'#0b1727');rect(x0+i*39-4,571,16,9,'#172535')}
   line(x0+7,704,x0+91,607,'#0b1727',7);line(x0+7,704,x0-76,607,'#0b1727',7)
  }
  for(let j=0;j<4;j++)cable(322+j*43,576,1800,565+j*29,'#0a1726',j*.5+2)
 });
 for(let i=0;i<12;i++){const ax=(i*247+t*48)%2000-25,ay=231+53*Math.sin(i*5.2)+i*7;
 group(ax,ay,.4+roll()*.58,.25,()=>{let v=-9*Math.cos(i+t*4);poly('#253347',-17,v,0,0,15,v+2,0,5)})}
 for(let j=-1;j<7;j++){
   const x=j*465-68*t,y=950+71*Math.sin(j*3+1);
   poly('#091522',x,y,x+228,y-120,x+469,y,x+469,1130,x,1130);
   for(let k=1;k<6;k++)line(x+9,y+6*k,x+453,y+6*k,'#13253a',3);
   line(x,y,x+228,y-120,'#44516a',4);
   rect(x+74,y-133,32,102,'#091522');
   for(let i=0;i<7;i++)rect(x+23+60*i,y+40,24,80,i%4?'#a87847':'#161f2d')
 }
 rect(0,710,1920,370,grad(0,710,0,1080,'#05132300','#051323fa'));
 if(t>4){const k=mov(t,4,4.37);group(x,494,.94,0,()=>{rect(-150,158+130*(1-k),300,78*k,'#aa392a',5);if(k>.95)text('已 关 闭',0,196,42,680,bone)})}
 if(!title)return;
 light(348,895,705,254,'#030f20dd');text('迟到的两秒',126,840,89,720,bone,'left',6);
 text('分布式事务',132,952,33,490,'#e9bc86','left',13);
}
function paper(t){
 rect(0,0,1920,1080,'#eb4b2c');
 const k=mov(t,2,5);
 group(0,0,1,-.17,()=>{
  for(let i=-2;i<=7;i++){
   const x=i*325-300*k;
   rect(x,0,11,1580,'#ff6645');
  }
 });
 text('分布式事务',110,156,47,710,ink,'left',6);line(114,231,1795,231,ink,3);
 text('回调迟到',105,389,86,730,ink,'left',4);
 text('02',77,719,538,850,ink,'left',0);
 text('秒',845,846,103,840,ink,'left');
 group(1393,500,1,.21-.03*Math.sin(t),()=>{
   const w=630;
   shadow(40,61,46,'#53150182');
   const pts=[];for(let j=0;j<61;j++)pts.push(-315+j*10.5,478-j%2*11);
   poly(grad(-300,-300,330,260,'#f8eec8','#fffbdf','#eae4c9'),-315,-690,315,-690,...pts.reverse().reduce((a,n,i,p)=>{if(i%2===0)a.push(p[i+1],n);return a},[]));
   clear();
   for(let i=0;i<99;i++)rect(-247+i*5,-451,1+Math.sin(i*4)*2,93,ink);
   text('订单   7301',-240,-282,38,620,ink,'left');text('无线耳机',245,-282,35,550,ink,'right');
   line(-240,-219,245,-219,ink,3);
   text('¥59.90',0,-107,124,785,ink,'center',-7);
   for(let i=-243;i<239;i+=25)line(i,3,i+12,3,ink,2);
   text('扣款成功',-240,85,44,710,ink,'left');text('29:58',239,85,45,650,ink,'right');
   text('到期关单',-240,166,44,710,ink,'left');text('30:00',239,166,45,650,ink,'right');
   group(15,317,.96,-.257,()=>{
    c.strokeStyle='#bf281b';c.lineWidth=9;c.strokeRect(-223,-71,446,142);c.lineWidth=2;c.strokeRect(-211,-59,422,118);
    text('订单已关闭',0,-2,65,875,'#bf281b','center',5)
   });
 });
}

function ledger(t){
 const k=mov(t,8.63,11.2), stamp=mov(t,6.04,6.39);
 const tilt=.088-.118*k;
 const green='#1d4949',rust='#af3621',sepia='#664631',ink2='#183138';
 rect(0,0,1920,1080,grad(0,0,1510,1080,'#5e3824','#412824','#181927'));
 seed=87;
 for(let i=0;i<236;i++){
  const y=roll()*1080;
  line(0,y,1920,y-190,i%2?'#100b132f':'#e7aa5722',1+roll()*3)
 }
 light(715,280,1025,771,'#fc9e454c');
 const zoom=1.004-.104*k+.035*mov(t,11.7,14);
 group(1328-373*k,526-53*k,zoom,tilt,()=>{
  for(let i=0;i<2;i++){
   group(i?433+836*(1-k):-433,0,1,i?-.102:.026,()=>{
    shadow(14,30,48,'#100c1ac9');rect(-387,-483,774,966,i?'#7b3423':green,20);clear();
    for(let j=7;j>=0;j--){
     rect(-360+j*1.5,-464+3.3*j,728,912,grad(-350,0,350,0,'#d2a871','#f0cd91','#ffe8aa'),9);
     line(-353,450+j*3,353,450+j*3,'#5b352689',1)
    }
    rect(-358,-464,721,914,grad(-360,-330,370,270,'#f9dec1','#ffedbc','#f2cf93'),6);
    rect(-359,-463,85,909,grad(-359,0,-274,0,'#ecd1a7','#a87b4a9e','#fff2bb00'));
    for(let j=-4;j<=4;j++){
     oval(-332,j*96,10,10,'#4f2c21');shadow(3,7,6,'#2719126b');rect(-393,j*96-6,66,12,grad(0,j*96-6,0,j*96+6,'#906634','#ffda79','#513623'),6);clear()
    }
    rect(145,-478,65,167,i?green:rust);poly(i?green:rust,145,-313,210,-313,210,-266,178,-292,145,-266);
    text(i?'银行账本':'商家账本',-267,-338,58,760,ink2,'left',4);
    line(-264,-256,310,-256,sepia,3);line(-264,-247,310,-247,sepia,1);
    text(i?'支付号   P09':'订单号   7301',-263,-193,34,570,sepia,'left');
    text(i?'29:58':'30:00',300,-193,34,580,sepia,'right');
    for(let j=-1;j<6;j++)line(-260,-52+j*83,303,-52+j*83,'#966e4b82',1.35);
    line(-191,-135,-191,359,'#b26d5466',1.35);
    if(i){
     text('已扣款',-256,-14,43,655,ink2,'left');text('−¥59.90',305,-14,62,745,rust,'right');
     const k=mov(t,11.42,12.3);line(32,32,32+273*k,32,'#b54229',5);
     for(let j=0;j<13;j++)oval(165,235,99-j*2,99-j*2,j%2?'#f3b76b00':'#b876520b');
     group(165,235,1,-.25,()=>{
       c.lineWidth=3;c.strokeStyle='#9c5a456f';c.beginPath();c.arc(0,0,92,0,tau);c.stroke();
       c.lineWidth=1;c.beginPath();c.arc(0,0,85,0,tau);c.stroke();text('入账',0,0,46,570,'#a0452fc6');
       for(let j of [-1,1])line(-49,38*j,49,38*j,'#a0452fc6',2)
     })
    }else{
     text('无线耳机',-262,-10,43,640,ink2,'left');text('¥59.90',298,-10,54,680,ink2,'right');
     if(stamp>0){
       group(55,149,1.45-.45*stamp,-.18,()=>{
        c.globalAlpha=stamp;c.strokeStyle=rust;c.lineWidth=7;c.strokeRect(-200,-66,400,132);c.lineWidth=2;c.strokeRect(-191,-57,382,114);
        text('订单已关闭',0,0,56,755,rust,'center',6)
       })
     }
    }
   })
  }
  group(884+836*(1-k),134,1,.28,()=>{
   shadow(17,15,15,'#110c11ad');rect(-23,-368,46,612,grad(-24,0,24,0,'#131a22','#45595c','#0f1b27','#080c11'),18);clear();
   for(const y of [-340,-305,97,108,207])rect(-24,y,48,7,'#dfb863');
   poly('#f7c76c',-17,240,17,240,0,302);line(0,259,0,297,'#73241f',2)
  })
 });
 if(t<9.69){
    const glide=mov(t,8.3,9.69);
    group(1536+775*glide,487-175*glide,1,-.52-.5*glide,()=>{
      shadow(-36,48,40,'#0d1019b0');
      plane(t,-20,0,1.08,.87);clear()
    })
 }
 const glowx=565+840*k;light(glowx,329,837,906,'#ffefb627');
 for(let i=-3;i<10;i++){
   const x=i*360+97*k;
   poly('#05151e12',x,0,x+64,0,x-497,1080,x-560,1080)
 }
}
function sample(t,withText=true){
 if(t<5.58){
   const push=mov(t,.46,4.58);
   group(960-292*push,540-47*push,1.09+.44*push,0,()=>{
    c.translate(-960,-540);night(t+1.79,false)
   });
   const at=t>=4.28?'30:02':t>=3.28?'30:01':t>=2.27?'30:00':t>=1.27?'29:59':'29:58';
   const left=t>=4.28?'回调抵达':t>=2.27?'订单关闭':'回调在途';
   light(190,727,538,363,'#051628e9');
   text(left,141,667,44,570,t>=2.27&&t<4.28?'#ffa58a':'#ffe7a6','left',7);
   text(at,130,793,138,690,bone,'left',-4);
 }else ledger(t);
 if(!withText)return;
 rect(0,833,1920,247,grad(0,833,0,1080,'#0b142100','#061023ee'));
 const lineText=captions.find(s=>s.id>=3&&s.id<=5&&t+13>=s.start-.08&&t+13<s.end+.12);
 if(lineText){
  let subtitle=lineText.text;
  if(lineText.id===3)subtitle=t<2.82?'三十分钟一到，订单关了。':'又过了两秒，消息才到。';
  if(lineText.id===5)subtitle=t<10.84?'想想看，商家能改自己的订单，':'可它能直接改银行的账本吗？';
  shadow(0,2,8,'#0b0f10');text(subtitle,960,977,49,560,'#fff7e1');clear();
 }
}


// Film artwork shares the miniature clock, skyline, paper folds and account books.
const blue='#0b2035',deep='#081625',jade='#23635d',jadeLight='#89e4c2',vermilion='#ac3828',tan='#efc17c',dark='#322430';
const rise=(t,a,b)=>ease.outCubic(seg(t,a,b));
const enter=(t,at)=>rise(t,at,at+.43);
function fade(a,draw){if(a<=0)return;c.save();c.globalAlpha*=Math.min(a,1);draw();c.restore()}
function arc(x,y,r,a,b,w,col){
 c.beginPath();c.arc(x,y,r,a,b);c.lineWidth=w;c.strokeStyle=col;c.stroke()
}
function stamp(x,y,k,str,color=vermilion,w=324){
 if(!k)return;
 fade(k,()=>group(x,y,1.44-.44*k,-.132,()=>{
   c.strokeStyle=color;c.lineWidth=6;c.strokeRect(-w/2,-54,w,108);
   c.lineWidth=2;c.strokeRect(10-w/2,-44,w-20,88);
   text(str,0,-1,48,790,color,'center',4);
 }))
}
function motes(t){
 seed=473;
 for(let i=0;i<95;i++){
   const x=roll()*1920,y=roll()*1160-40;
   const r=roll()*2.7;
   oval(x+34*Math.sin(t*.36+i),y-29*Math.sin(t*.55+x),r,r,'#ffe7ac70')
 }
}
function room(t){
 rect(0,0,1920,1080,grad(200,0,1490,950,'#061424','#1d3c52','#132836','#090f21'));
 seed=724;
 for(let i=0;i<43;i++){
   const x=i*49-42;
   rect(x,0,2,1080,'#02091440');rect(x+3,0,2,1080,'#acc6ca12');
 }
 light(900+Math.sin(t*.26)*250,472,1217,810,'#fcbb6c59');
 for(let i=-1;i<7;i++){
   const x=305*i+36*Math.sin(t*.39);
   poly('#0a132750',x,0,x+66,0,x-312,1080,x-390,1080)
 }
 motes(t)
}
function heading(title,sub){
 text(title,118,118,55,725,bone,'left',3);
 text(sub,1798,119,36,550,tan,'right',1)
}
function coin(x,y,r,spin,label='¥'){
 group(x,y,r/100,0,()=>{
   const f=Math.abs(Math.cos(spin));light(0,0,198,198,'#ffac393d');
   oval(0,0,12+87*f,101,'#914826');
   c.scale(.06+.94*f,1);c.translate(-6,0);
   oval(0,0,99,99,grad(-66,-90,74,95,'#fff6ad','#e8a337','#ffce61','#bf661b'));
   arc(0,0,84,0,tau,3,'#874829');
   for(let i=0;i<52;i++)group(0,0,1,i*tau/52,()=>line(0,88,0,94,'#a95323',2.8));
   if(f>.28)text(label,0,0,103,750,'#834020')
 })
}
function earphones(t){
 const open=mov(t,2.68,3.82), glide=mov(t,5.15,7.96);
 group(1351-33*glide,468+14*Math.sin(t*1.6),.95+.062*glide,-.18+.22*glide,()=>{
   shadow(34,58,47,'#010912af');
   rect(-287,-22,574,344,'#a99378',148);clear();
   group(0,-10,1,0,()=>{
    c.scale(1,.09+.91*open);rect(-287,-259,574,305,grad(-220,-270,240,40,'#ffeece','#fff8dd','#b5a598'),139);
    rect(-262,-232,524,255,grad(0,-223,0,0,'#74675c','#dacbb1','#fff1cf'),120);
    for(const side of [-1,1])oval(side*119,-102,94,78,'#8f826d60')
   });
   rect(-288,-9,576,320,grad(-262,54,215,286,'#c7bfae','#fffde7','#fff5da','#dcbf90'),139);
   rect(-277,-27,554,146,grad(0,-53,0,130,'#fffce4','#d0ba98'),84);
   for(const d of [-1,1]){
    oval(117*d,46,96,50,'#807365');
    const y=34-open*(224+25*d)+Math.sin(t*1.8+d)*12;
    group(123*d,y,.95,d*(.23+.25*glide),()=>{
     shadow(3,19,18,'#211d253d');
     rect(-29,-26,66,218,grad(-35,0,38,0,'#a5a7a0','#fffeef','#efddbd'),33);
     oval(0,0,79,78,grad(-57,-62,56,50,'#fff8dc','#fffef2','#c1af9c'));clear();
     oval(d*41,-11,31,45,grad(0,-58,0,55,'#121824','#4f5861','#0d1926'));
     for(let a=-2;a<=2;a++)line(41*d-17,-10+a*8,41*d+17,-10+a*8,'#848881',1);
     oval(-29*d,16,8,8,blue);rect(-24,163,57,9,'#938575',4)
    })
   }
   rect(-286,87,572,29,'#f5e7ca',14);rect(-18,176,36,10,jade,6);light(0,181,65,49,'#76d49b44');
 })
}
function opening(t){
 if(t<2.68){
   group(960,540,1.05+.044*t,0,()=>{c.translate(-960,-540);night(1.68+t*.78,false)});
   rect(0,490,1920,590,grad(0,490,0,1080,'#06152600','#061527ee','#030d1b'));
   const k=rise(t,0,.68);
   group(140,710+35*(1-k),1,0,()=>{
      text('分布式事务',5,-134,43,590,'#fbcd8e','left',9);
      text('迟到的两秒',0,0,130,775,bone,'left',7)
   })
 }else if(t<8.4){
   room(t);earphones(t);
   const tilt=.024*Math.sin(t*.75);
   group(487,470,.98,-.067+tilt,()=>{
     shadow(0,24,37,'#00000099');rect(-325,-333,650,666,'#ffebc3',4);clear();
     for(let j=-13;j<=13;j++)poly('#ffebc3',j*24-12,331,j*24,345,j*24+12,331);
     text('订单  7301',-249,-240,41,670,blue,'left');
     text('× 1',240,-240,42,520,blue,'right');
     line(-248,-183,246,-183,'#976749',2);
     text('无线耳机',0,-90,67,670,blue);
     text('¥59.90',0,38,116,755,blue,'center',-5);
     for(let j=-245;j<235;j+=25)line(j,141,j+15,141,'#8f6b52',2);
     const tick=t>=6.3;
     text(tick?'距关单还剩':'待支付',-245,233,42,670,tick?vermilion:jade,'left');
     if(tick)text('2 秒',238,233,62,710,vermilion,'right');
   })
 }else{
   const q=mov(t,8.41,9.26),p=seg(t,10.35,13);
   room(t);
   group(960-168*p,431,1-.33*p,0,()=>{
     arc(0,0,214,-PI/2,-PI/2+q*tau,4,gold);
     coin(0,0,178,PI*2*q);
     text('−¥59.90',0,310,91,710,bone);
     text(t>=CUES.payment?'银行已扣款':'正在付款',0,-309,54,650,tan)
   });
   if(p>0){
     const fly=mov(t,10.35,11.62);
     fade(fly,()=>{group(960,540,1.09,0,()=>{c.translate(-960,-540);night(1.79*p,false)})});
     fade(fly,()=>{light(190,727,538,363,'#051628e9');text('回调在途',141,667,44,570,'#ffe7a6','left',7);text('29:58',130,793,138,690,bone,'left',-4)})
   }
 }
}
function books(t){
 ledger(t-13);
 const k=rise(t,26.85,27.55),r=rise(t,28,28.75),p=mov(t,29,30.08);
 for(let i=0;i<2;i++)group(i?1380:563,i?756:773,1,i?-.132:-.004,()=>{
   const f=i?r:k;
   fade(f,()=>{rect(-203,-34,406*f,68,(i?'#913e2b':'#175954'),4);
    if(f>.9)text(i?'扣款已提交':'关单已提交',0,0,37,670,bone,'center',3)})
 });
 if(p>0){
   shadow(0,0,12,'#ffb752');line(948,94,955,94+p*751,gold,4);clear();
   const a=mov(t,29.68,30.84);
   fade(a,()=>group(950,509,1,0,()=>{
    rect(-69,-157,138,314,blue,57);
    for(const [i,s] of [...'事务边界'].entries())text(s,0,-97+65*i,43,690,gold);
   }))
 }
 const send=mov(t,32.1,34.41);
 if(send>0)plane(t,-275+2600*send,310-93*Math.sin(send*PI),.85+1.8*send,-.22+.4*send)
}
// The same shop counter receives the plane and the mechanical deadline stamp.
function countertop(t){
 room(t);
 rect(0,686,1920,394,grad(0,680,0,1080,'#bd7751','#653e31','#33232a','#15192a'));
 seed=451;
 for(let i=0;i<104;i++){
   const y=691+roll()*366;line(0,y,1920,y+12,'#2f182748',roll()*4)
 }
 rect(0,675,1920,9,'#ffcc83');
 for(const x of [94,1826]){
  rect(x-14,0,28,687,'#0a1b29');rect(x-3,0,4,687,'#384452');
  light(x,242,151,305,'#ffb6504a')
 }
}
function press(x,y,title){
 group(x,y,1,0,()=>{
   shadow(1,18,20,'#130d1e8a');rect(-164,-40,328,49,'#2c2430',11);clear();
   rect(-158,-54,316,32,grad(0,-54,0,-22,'#ffd18b','#b77840'),8);
   rect(-33,-133,66,82,'#8a452e',16);rect(-65,-92,130,36,'#632e26',15);
   oval(0,-139,88,56,grad(-40,-189,18,-85,'#e49058','#b2442c','#60241f'));
   text(title,0,-140,34,720,bone)
 })
}
function race(t){
 const real=t>=46.32;
 const start=real?46.32:39.12,first=real?CUES.closed:CUES.paid,last=real?CUES.late:CUES.refuse;
 const shut=real?first:last,arrive=real?last:first;
 const title=t<39.12?'订单只有一个初始状态':real?'实际发生  ·  关单先到':'假设  ·  支付回调先到';
 countertop(t);
 heading(title,'条件更新    /    订单 7301');
 const zoom=1+.05*Math.sin(seg(t,start,last)*PI);
 group(960,563,zoom,0,()=>{
   shadow(14,31,30,'#160f19af');rect(-397,-296,794,569,'#082432',42);clear();
   rect(-388,-285,776,539,grad(0,-295,0,255,'#518585','#1b5056','#153039'),40);
   rect(-366,-261,732,483,'#0c2732',35);
   rect(-349,-244,698,448,'#fae5ba',28);
   for(const x of [-302,302])for(const y of [-201,162]){oval(x,y,10,10,'#af693a');line(x-6,y,x+6,y,'#733d2a',3)}
   text('更新前必须是「待支付」',0,-174,43,650,blue);
   rect(-281,-102,562,164,deep,12);
   const elapsed=seg(t,first-.13,first+.14);
   const face=t<first?'待支付':real?'已关闭':'已支付';
   const col=t<first?'#ffebbf':real?'#ff967d':jadeLight;
   for(let j=-1;j<=1;j++){
     group(j*184,-21,1,0,()=>{
       c.scale(1,Math.max(.02,Math.abs(2*elapsed-1)));
       rect(-88,-76,176,152,grad(0,-80,0,80,'#2b4856','#0e1c29'),6);
       text(face[j+1],0,-3,92,745,col);line(-86,0,86,0,'#081928aa',3)
     })
   }
   text(t>=last?(real?'重读订单：已关闭':'保留库存，继续发货'):t>=first?'更新成功，状态已改变':'等待写入',0,133,39,680,blue)
 });
 const f=seg(t,arrive-1.08,arrive),p=seg(t,shut-.68,shut),e=seg(t,shut,shut+.52);
 const x=239+203*f-170*ease.outCubic(seg(t,arrive,arrive+.61));
 const y=450+Math.sin(t*1.8)*18;
 plane(t,x,y,.89,.11*Math.sin(t*1.1));
 press(1642-87*p+87*e,548+141*p-141*e,'关单');
 for(const [rx,s,a] of [[286,'支付回调',arrive],[1626,'超时关单',shut]]){
   text(s,rx,288,47,670,bone);
   const hit=t>=a,ok=a===first;
   text(hit?(ok?'更新 1 行':'更新 0 行'):(rx<500?'核验支付结果':'还需校验已到期'),rx,779,hit?46:38,650,hit?(ok?jadeLight:'#ffb29b'):bone)
 }
}


function waterfront(t){
 seed=351;
 rect(0,0,1920,1080,grad(0,0,0,773,'#091329','#234765','#986e73','#ffbc7a'));
 light(960,508,677,505,'#ffe09880');
 oval(963,515,151,151,'#ffdf92');
 for(let j=0;j<112;j++){
  const x=roll()*1960-40,y=roll()*456;
  oval(x,y,1.6,.95,'#fff5d4');if(j%6===0)oval(x-16*t%310,y+136,roll()*194,roll()*5,'#ffe6c42b')
 }
 skyline(889,t%11,1,'#43435b');skyline(971,t%11,2,'#222e48');
 rect(0,772,1920,308,grad(0,772,0,1050,'#c58569','#1a3b53','#0a1e32'));
 for(let i=0;i<208;i++){
   const x=roll()*1920,y=roll()*240+775;
   rect(x+Math.sin(t*2+i)*23,y,roll()*93,roll()*4,Math.abs(x-937)<165?'#ffdc8987':'#ffcca645')
 }
 for(let i=0;i<3;i++){
   arc(441+i*524,882,260,PI,tau,38,'#142239');
   arc(441+i*524,882,283,PI,tau,4,'#e29770')
 }
 rect(0,562,1920,46,'#122138');rect(0,559,1920,5,tan);
 for(let i=0;i<78;i++)rect(i*25,527,4,36,'#18263c');
 rect(0,522,1920,6,'#142035');
 for(let i=0;i<6;i++){
   const x=493+i*186;
   rect(x,489,5,76,'#142138');oval(x+2,483,7,11,bone);
   light(x,482,42,41,'#ffcc77ba')
 }
 for(let i=0;i<2;i++)group(i?1610:310,561,1,0,()=>{
   rect(-191,-252,382,497,'#091929');
   rect(-175,-250,350,480,grad(-182,0,176,0,'#283552','#0f2236'));
   if(i){
    poly(blue,-237,-239,0,-366,237,-239);
    poly('#d78e60',-213,-246,0,-353,213,-246);
    poly(blue,-198,-251,0,-345,198,-251);
    text('¥',0,-295,62,640,tan)
   }else{
    roof(0,-264,207,94);
    rect(-204,-265,408,37,'#b84b36');
    for(let j=-4;j<=4;j++)rect(j*45-21,-260,42,37,j%2?'#ffce91':'#c7533a',10)
   }
   text(i?'银行':'商家',0,-164,55,660,bone,'center',8);
   rect(-202,-107,404,12,'#b17c57');
   for(let j=-2;j<=2;j++){
    rect(j*69-18,-66,36,117,grad(0,-66,0,51,'#ffaf55','#7e3928'),18);
    rect(j*69-2,-65,4,118,deep);rect(j*69-19,-24,38,6,deep)
   }
   rect(-206,68,412,14,'#364050');
   rect(-208,81,416,164,'#081927');
 })
}
function broken(t,at){
 const k=seg(t,at,at+.81);
 group(960,367,1,0,()=>{
  for(let i=0;i<27;i++){
    const a=i*2.4,r=k*(125+i*3);
    group(r*Math.cos(a),r*Math.sin(a)+k*k*103,1-k*.95,a+4*k,()=>poly(gold,-16,0,0,-12,17,4))
  }
  group(0,0,1,-.22,()=>{line(-31,-31,31,31,'#fa7150',13);line(31,-31,-31,31,'#fa7150',13)})
 })
}
function crossing(t){
 waterfront(t);
 const intro=t<54.89,query=t>=59.18,miss=!query&&t<56.62;
 const send=query?seg(t,60.18,61.43):miss?seg(t,54.89,CUES.lost):seg(t,56.62,CUES.debited);
 const back=query?seg(t,61.43,CUES.check):seg(t,CUES.debited,CUES.missing);
 const lost=miss?CUES.lost:CUES.missing;
 const charged=!miss&&(t>=CUES.debited||query);
 const label=intro?'这笔钱扣了吗？':query?'查原支付号  P09':miss?'①  请求没送到':'②  扣款响应丢了';
 heading(label,query||intro?'订单 7301   /   ¥59.90':'同样的超时，两种结果');
 if(intro){
  const k=rise(t,51.56,52.34);
  group(960,344,.67+.33*k,0,()=>{coin(0,0,115,PI*mov(t,52.26,53.64),'?')})
 }else if(!query&&t>=lost)broken(t,lost);
 else if(!query||t>=60.18){
  if(!miss&&send>=1){
   const x=lerp(1396,query?498:960,back);
   group(x,367-110*Math.sin(back*PI),1,0,()=>{c.scale(-1,1);plane(t,0,0,.7,-.4*Math.cos(back*PI))})
  }else{
   plane(t,lerp(497,miss?960:1396,send),367-90*Math.sin(send*PI),.67,-.32*Math.cos(send*PI))
  }
 }
 const result=query?(t>=CUES.check?'查到已扣款':'查单中'):t>=lost?'超时':'等待响应';
 text(intro?'结果未知':result,310,714,52,665,query&&t>=CUES.check?jadeLight:bone);
 text(intro?'查扣款流水':charged?'已扣 ¥59.90':'未扣款',1610,714,48,670,charged?gold:bone);
 if(query&&t>=CUES.check){
  const checks=[['商户','耳机店'],['订单','7301'],['金额','¥59.90']];
  group(960,718,1,0,()=>{
    shadow(0,17,25,'#000b');rect(-404,-84,808,168,'#ffe5ad',6);clear();
    checks.forEach(([name,v],i)=>{
      const x=(i-1)*252;
      text(name,x,-36,30,650,'#774932');text(v,x,26,43,695,blue);
      const k=rise(t,62.22+i*.53,62.56+i*.53);
      line(x-80,60,x-80+160*k,60,jade,5)
    })
  })
 }
}
function ticket(x,y,scale,r,render){
 group(x,y,scale,r,()=>{
   shadow(8,17,32,'#120b17af');rect(-335,-277,670,554,grad(-315,-260,300,290,'#ffecc7','#ffdfa2','#f9d397'),6);clear();
   for(let i=-16;i<=16;i++)poly('#f9d497',20*i-10,276,20*i,286,20*i+10,276);
   line(-274,-141,274,-141,'#9a6738',3);
   for(let j=-271;j<271;j+=23)line(j,63,j+12,63,'#95623a',2);
   render()
 })
}
function refund(t){
 countertop(t);
 const intro=t<69.76,first=t>=CUES.create,second=t>=CUES.reuse;
 const k=mov(t,69.76,71.43),center=mov(t,78.96,80.18);
 heading(intro?'关单后，原路退回':t<79.19?'重复通知，只退一次':'核实退款结果','全额退款    /    支付号  P09');
 if(intro){
   for(const side of [-1,1]){
    const x=960+side*577;
    group(x,501,.89,side*.052,()=>{
      shadow(8,18,35,'#081536a8');rect(-262,-235,524,470,side<0?'#174c50':'#76332c',28);clear();
      rect(-241,-211,483,420,'#ffe4ad',15);
      text(side<0?'用户账户':'支付渠道',0,-131,54,700,blue);
      text(side<0?'原路退回':'已扣款',0,112,46,665,side<0?jade:vermilion)
    })
   }
   const q=mov(t,66.37,CUES.refund);
   coin(1536-1152*q,495-130*Math.sin(q*PI),90,3*PI*q);
   text('¥59.90',960,678,74,725,bone);
   text(q===1?'发起退款':'原支付号  P09',960,788,40,600,tan)
   return
 }
 const x=1278-313*center;
 const at=first?(t>=79.19?(t>=CUES.verified?CUES.verified:79.19):CUES.create):0;
 const status=t>=CUES.verified?'退款到账':t>=79.19?'渠道已受理':'已建退款单';
 if(t<79.54){
  fade(1-center,()=>{
   for(let i=0;i<2;i++){
    const a=i?CUES.reuse:CUES.create,y=365+i*292;
    const p=seg(t,a-1.72,a),e=seg(t,a,a+.48);
    const visible=t>=(i?70.48:69.76);
    if(!visible)continue;
    const lift=rise(t,i?70.48:69.76,i?70.94:70.22);
    group(284+260*lift+320*p-60*e,y-42*Math.sin(p*PI),.82-.34*e,.02*Math.sin(3*t),()=>{
      fade(1-e,()=>plane(t,0,0,1,0))
    });
    text(i?'重复通知':'首次通知',223,y-54,43,630,bone);
    text(t>=a?(i?'复用 R01':'创建 R01'):'P09',223,y+39,39,690,t>=a?jadeLight:tan)
   }
  })
 }
 const drop=mov(t,71.92,72.92);
 group(x,0,1,0,()=>{
  shadow(0,17,29,'#09131cc0');rect(-394,238,788,205,'#194453',52);clear();
  rect(-370,252,740,146,'#346465',27);
  rect(-346,341,692,25,deep,12);
  text(first?'退款单数量    1':'按原支付号去重',0,296,38,640,bone);
  if(drop>0){
   c.save();c.beginPath();c.rect(-375,355,750,586);c.clip();
   ticket(0,62+527*drop,.89,0,()=>{
      text('全额退款',-267,-202,45,720,blue,'left');text(first?'R01':'待创建',266,-201,46,640,blue,'right');
      text('¥59.90',0,-37,99,745,blue);
      if(first)stamp(0,165,enter(t,at),status,t>=CUES.verified?jade:vermilion,357)
   });c.restore()
  }
  if(second&&t<79.19)fade(enter(t,CUES.reuse),()=>text('唯一键  P09',0,891,37,600,tan));
 });
 if(t>=79.19)fade(center,()=>{
  text('查退款号',330,437,44,580,bone);
  text('R01',330,532,78,755,tan);
  const p=seg(t,80.9,CUES.verified);
  arc(1559,499,91,-PI/2,PI*1.5,9,'#ffffff30');
  arc(1559,499,91,-PI/2,-PI/2+tau*p,9,jadeLight);
  if(p===1){line(1514,498,1549,531,jadeLight,11);line(1549,531,1602,463,jadeLight,11)}
  text(p===1?'已确认':'待确认',1559,671,47,650,bone)
 })
}


function parcel(x,y,s,angle=0,tag=''){
 group(x,y,s,angle,()=>{
  shadow(13,17,21,'#030f1fcc');
  poly('#7c3f29',-112,-79,57,-79,113,-118,113,53,57,99,-112,99);clear();
  rect(-112,-79,170,178,grad(-92,-75,68,92,'#ffcd80','#ca7844'),4);
  poly('#f9daa3',-111,-79,-56,-118,113,-118,58,-79);
  poly('#f3b363',58,-78,113,-118,113,53,58,99);
  poly('#8b4f35',59,-75,111,-114,111,50,59,94);
  rect(-47,-79,39,178,'#ffe8b6');poly('#fff3d2',-47,-79,9,-118,46,-118,-8,-79);
  rect(-102,-26,146,75,bone,3);
  if(tag)text(tag,-27,12,41,770,blue);
  else for(let i=0;i<29;i++)rect(-93+i*4.5,-12,1+(i*7)%3,43,blue);
  line(59,0,111,-41,'#eeba73',20)
 })
}
function storeroom(t){
 rect(0,0,1920,1080,grad(0,0,0,1080,'#071624','#172b3f','#784632'));
 for(let i=0;i<5;i++){
  const x=37+381*i;
  rect(x,123,325,596,'#081523',154);
  rect(x+16,145,293,556,grad(x,145,x,690,'#183b5d','#577799','#f5b879'),146);
  for(let j=1;j<4;j++)rect(x+75*j,184,11,497,'#102439');
  for(let j=0;j<5;j++)rect(x,283+j*88,323,12,'#162a37')
 }
 for(let x=-384;x<1920;x+=376){
   poly('#122236',x,133,x+23,133,x+311,436,x+305,455);
   rect(x+313,101,50,771,blue);rect(x+315,113,5,773,'#456475')
 }
 rect(0,0,1920,151,'#081828');rect(0,146,1920,13,'#925d40');
 rect(0,584,1920,460,grad(0,584,0,1020,'#1d2632','#091624'));
 for(let x of [280,1638]){
  rect(x-4,150,8,121,deep);poly(deep,x-35,216,x+35,216,x+111,288,x-111,288);
  oval(x,289,108,12,'#ffd488');
  poly(grad(0,289,0,885,'#ffe7b642','#ffe7b601'),x-105,289,x+105,289,x+425,885,x-425,885);
  light(x,302,271,203,'#ffc66974')
 }
 motes(t)
}
function belt(t){
 rect(0,737,1920,139,grad(0,737,0,864,'#a56744','#403035','#142333'));
 rect(0,738,1920,7,'#f3ba67');rect(0,851,1920,7,'#704640');
 for(let j=0;j<22;j++){
  const x=j*94;
  group(x,796,1,t*-1.53,()=>{
    oval(0,0,39,39,deep);oval(0,0,31,31,'#386065');oval(0,0,11,11,tan);line(-7,0,7,0,deep,3)
  })
 }
}
function warehouse(t){
 storeroom(t);
 const down=mov(t,CUES.crash-.08,CUES.crash+.2)*(1-mov(t,87.27,87.6));
 const after=t>=87.43,inv=t>=95.08;
 if(!inv){
  const committed=t>=CUES.commit;
  heading(after?'回看关单时刻':'关单后突然停机',after?'订单库   /   本地消息表':'库存仍被占用');
  belt(0);parcel(1581,597,1.35,0,'S17');
  const fly=seg(t,CUES.send-.94,CUES.send+.6);
  group(601,499,1,-.05,()=>{
    shadow(16,31,33,'#081622aa');rect(-379,-263,758,524,'#215858',25);clear();
    rect(-360,-252,720,492,'#ffebbc',18);
    text('订单库',-276,-166,54,720,blue,'left');
    line(-279,-115,280,-115,'#8d6140',3);
    text('订单  7301',-275,-38,42,590,dark,'left');
    text('已关闭',269,-38,44,720,vermilion,'right');
    if(after){
     const k=rise(t,88.52,89.45);
     fade(k,()=>group(0,(1-k)*62,1,0,()=>{
        line(-270,23,275,23,'#a86d40',2);
        text('事件  E17',-275,80,41,590,dark,'left');
        text('释放 S17',269,80,42,725,jade,'right');
     }));
     if(committed){
      const a=enter(t,CUES.commit);fade(a,()=>group(0,190,1.21-.21*a,0,()=>{
        rect(-254,-42,508,84,jade,5);text('同一事务已提交',0,-2,40,660,bone)
      }))
     }
    }
  });
  if(t>=92&&fly<1){
    const h=seg(t,92,92.5);
    plane(t,944+613*fly,584-203*Math.sin(PI*fly),.68*h,.17-.52*Math.cos(PI*fly))
  }
  text(t>=93.95?'收到 E17':'等待释放',1537,375,48,680,bone);
  if(t>=92)text('重启补发',1164,810,47,650,bone);
  if(down>0){
    fade(down,()=>{
     rect(0,155,1920,742,'#081428d7');
     text('服务中断',960,450,103,760,bone);
     text('释放通知还没发出',960,602,52,620,'#ffac80')
    })
  }
 }else{
  const k=mov(t,97.25,CUES.stock),sent=t>=CUES.stock,dup=t>=CUES.again;
  const m=seg(t,100.76,CUES.again);
  heading('库存服务','预订号  S17    /    事件  E17');
  belt(Math.min(t,99.38));
  for(let j=0;j<3;j++)parcel(889+j*244,627,1);
  const x=309+1312*k,y=616-218*Math.sin(k*PI);
  parcel(x,y,1.05,-.11*Math.sin(k*PI),'S17');
  if(!sent)text('已占用',303,428,47,670,bone);
  if(sent){
   fade(enter(t,CUES.stock),()=>{
      text('已释放',312,544,62,680,jadeLight);
      text(dup?'更新 0 行':'更新 1 行',312,646,44,600,bone)
   })
  }
  if(m>0&&m<1)plane(t,-147+501*m,313+47*m,.64,.21);
  if(dup)stamp(349,359,enter(t,CUES.again),'重复投递','#ffe2a3',337);
  group(1360,309,.94,0,()=>{
   rect(-330,-88,660,176,deep,25);rect(-318,-76,636,152,'#204447',22);
   text('可售库存',-114,0,48,630,bone);
   text(sent?'4':'3',86,-2,100,780,gold);
   if(sent)text(dup?'+0':'+1',218,0,56,730,dup?bone:jadeLight)
  })
  text('只有占用中的记录可以释放',960,800,43,660,bone)
 }
}
function safe(x,y,t){
 const a=mov(t,106.48,CUES.lock)-mov(t,109.64,CUES.confirm);
 group(x,y,1,0,()=>{
   const metal=grad(-226,-215,216,230,'#ffc87a','#704b39','#ffdfa6');
   shadow(13,15,41,'#08131dbb');rect(-258,-235,516,470,metal,56);clear();
   rect(-246,-223,492,446,'#133846',50);
   for(const d of [-1,1])for(const h of [-1,1])oval(d*204,h*177,11,11,metal);
   arc(0,0,171,0,tau,20,metal);oval(0,0,155,155,deep);
   coin(0,0,112,0);
   group(0,0,1,1.74*a,()=>{
     for(let j=0;j<44;j++)group(0,0,1,j*tau/44,()=>line(0,-131,0,-150,tan,j%4?2:6))
   });
   for(const d of [-1,1]){
    rect(d*(226-110*a)-60,-25,120,50,metal,13)
   }
 })
}
function alternative(t){
 room(t);
 const freeze=t>=106.16,ok=t>=CUES.confirm;
 heading(freeze?'先冻结，再决定':'已扣款，怎么办？',freeze?'TCC   /   需要渠道支持':'Saga   /   补偿');
 if(!freeze){
  const k=mov(t,103.83,CUES.repay);
  group(960,460,1,0,()=>{
    for(const d of [-1,1]){
     const x=d*512;
     text(d===-1?'用户':'支付渠道',x,181,58,680,bone);
     arc(x,0,129,0,tau,4,'#eeb675')
    }
    coin(512-1024*k,-146*Math.sin(k*PI),96,k*2*PI);
    text('退款补偿',0,167,48,610,tan)
  })
 }else{
  safe(601,506,t);
  const k=mov(t,109.64,110.24);
  text(t<CUES.lock?'预留资金':ok?'确认扣款':'资金已冻结',600,813,52,680,gold);
  const needle=mov(t,108.23,109.4);
  line(934,497,1076,497,tan,4);
  for(const d of [-1,1]){
    const col=d===1?'#edb598':jadeLight;const y=497+d*147;
    line(1076,497,1165,497+d*147*needle,col,4);
    line(1165,497+d*147*needle,1227,497+d*147*needle,col,4);
    fade(enter(t,107.51),()=>{text(d===1?'无法履约':'可以履约',1302,y-32,38,560,bone,'left');
     text(d===1?'取消冻结':'确认扣款',1300,y+37,56,680,col,'left')})
  }
  if(k>0)light(1412,373,409,194,'#89e4c24d')
 }
}
function closing(t){
 const k=mov(t,111.32,114.53);
 group(960,540,1.15-.11*k,0,()=>{c.translate(-960,-540);night(2.42+.23*(t-111.32),false)});
 rect(0,0,1920,1080,grad(0,0,1510,0,'#05162edb','#0814268f','#06112400'));
 group(560,471,1.05+.03*k,-.055+.055*k,()=>{
  shadow(14,22,28,'#081622b8');rect(-355,-355,710,731,'#fce8b8',8);clear();
  for(let j=-15;j<=15;j++)poly('#fce8b8',j*22-11,375,j*22,388,j*22+11,375);
  text('订单 7301',-280,-270,44,700,blue,'left');
  text('无线耳机',282,-268,36,590,blue,'right');line(-280,-207,281,-207,'#78462c',3);
  for(let j=0;j<2;j++){
   const a=enter(t,j?CUES.plus:CUES.minus),y=-124+130*j;
   fade(a,()=>group(0,(1-a)*21,1,0,()=>{
    text(j?'退款到账':'支付扣款',-279,y,39,580,blue,'left');
    text(j?'+¥59.90':'−¥59.90',280,y,57,715,j?jade:vermilion,'right')
   }))
  }
  for(let j=-270;j<275;j+=25)line(j,83,j+13,83,'#895c37',2);
  fade(enter(t,116.16),()=>{text('净扣款',-278,176,42,620,blue,'left');text('¥0.00',280,173,88,765,jade,'right')});
  fade(enter(t,CUES.finish),()=>text('已关单    ·    库存只释放一次',0,296,35,660,blue))
 });
}

function movie(t){
 if(t<13)opening(t);
 else if(t<26.78)sample(t-13,false);
 else if(t<34.41)books(t);
 else if(t<51.56)race(t);
 else if(t<65)crossing(t);
 else if(t<83.53)refund(t);
 else if(t<103.64)warehouse(t);
 else if(t<111.32)alternative(t);
 else closing(t);
 const sub=subs.find(([start,end])=>start<=t&&t<end);
 rect(0,854,1920,226,grad(0,854,0,1080,'#07172900','#051324d9','#051120fa'));
 if(sub){
   shadow(0,2,8,'#09131f');text(sub[2],960,977,49,560,'#fff7e1');clear()
 }
}
const subs=await fetch('audio/captions.json').then(r=>r.json());
const captions=await fetch('audio/alignment.json').then(r=>r.json()).then(a=>a.segments);
window.READY=false;window.DUR=DUR;
const alphabet=[...new Set(await fetch('stage.js').then(r=>r.text())+'0123456789订单处理站支付回调已关单'+captions.map(s=>s.text).join(''))].join('');
await Promise.all(['Noto Sans SC Variable','Inter Variable'].map(name=>document.fonts.load('600 55px "'+name+'"',alphabet)));
await document.fonts.ready;
const studio=dir==='a'?await import('./mini.js').then(m=>m.build(W,H)):null;
window.render=t=>{
 c.save();c.scale(W/1920,H/1080);seed=937;
 if(dir==='movie')movie(t);else if(dir==='sample')sample(t);else if(dir==='a')studio(c,t);else if(dir==='b')paper(t);else night(t);
 c.globalCompositeOperation='overlay';rect(0,0,1920,1080,grain);c.restore()
};
window.render(0);window.READY=true;
