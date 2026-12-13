import {stageSize,setupCanvas,ease,seg,lerp} from './motion.js';
import {DUR,ENDING,cues,shots,clockPoints} from './timeline.js';
import {productStudio} from './product.js';

const {W,H}=stageSize();
const c=setupCanvas(document.querySelector('#film'),W,H);
const unit=Math.min(W/1920,H/1080);
const dpr=window.devicePixelRatio||1;
const products=productStudio(Math.round(1920*unit*dpr),Math.round(1080*unit*dpr));
const audio=await fetch('audio/opening.json').then(res=>res.json());
const {paid,closed,rewind,payment,stalled,due,released,arrived,ship,refund}=audio.effects;
const ink='#151619',silver='#686c74',paper='#faf8f4',amber='#ffba68',red='#ff5439';
const glyphs=new Set();
const move=(t,a,b)=>ease.inOutCubic(seg(t,a,b));
const rise=(t,a,b)=>ease.outCubic(seg(t,a,b));

function layer(x,y,scale,rotation,opacity,draw){
  if(opacity<=0 || scale<=0)return;
  c.save();
  c.translate(x,y);c.rotate(rotation);c.scale(scale,scale);
  c.globalAlpha*=opacity;
  draw();c.restore();
}
function gradient(x,y,u,v,...colors){
  const g=c.createLinearGradient(x,y,u,v);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
  return g;
}
function box(x,y,w,h,color,r=0){
  c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
}
function glow(x,y,w,h,color){
  layer(x,y,1,0,1,()=>{
    c.scale(w,h);
    const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
    box(-1,-1,2,2,g);
  });
}
function label(s,x,y,px,weight=600,color=ink,align='left',spacing=0){
  glyphs.add(s);
  c.fillStyle=color;
  c.font=weight+' '+px+'px "Inter Variable","Noto Sans SC Variable",sans-serif';
  c.textAlign=align;c.textBaseline='middle';
  c.letterSpacing=spacing+'px';
  c.fillText(s,x,y);
}
function line(x,y,u,v,color,width=2){
  c.lineWidth=width;c.strokeStyle=color;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
}
function lightStage(){
  box(0,0,1920,1080,gradient(0,0,860,1060,'#fcfcfc','#f6f6f7','#eaedf1'));
  glow(1320,478,980,610,'#ffffffec');
  glow(1510,924,700,125,'#a7b1c023');
}
function studio(t){
  lightStage();
  const intro=move(t,.08,1.26);
  const spin=move(t,rewind,shots.rewindEnd);
  const fly=move(t,4.42,payment+.1);
  const x=lerp(978,1366,intro)-140*spin-202*fly;
  const y=lerp(760,521,intro)+7*spin-322*fly;
  const scale=lerp(1.84,.932,intro)+.012*spin+.81*fly;
  glow(x+20,1010,407,56,'#43507036');
  glow(x+15,1009,251,28,'#20305121');
  const notice=rise(t,closed-.08,closed+.31)*(1-move(t,rewind,rewind+.29));
  products(c,{x,y,scale,rx:.12-.21*intro+.18*spin,ry:-.47+.10*intro+.67*spin-.15*fly,
    rz:-.16+.059*intro+.178*spin-.075*fly,shine:t*.53,t,notification:notice,
    state:spin>.54?'pending':t>=closed?'closed':'paid'});
  const fade=rise(t,.60,1.14)*(1-move(t,rewind,rewind+.19));
  layer(60*(1-intro),0,1,0,fade,()=>{
    label('分布式事务',153,237,41,600,silver,'left',3);
    label('钱扣了。',143,416,127,793,ink,'left',-5);
    const question=rise(t,closed-.06,closed+.35);
    layer(0,38*(1-question),1,0,question,()=>{
      label('订单却关了？',143,580,121,796,ink,'left',-5);
      label('支付成功和订单关闭，只差两秒。',154,778,40,480,silver);
    });
  });
  if(t>=rewind){
    const reveal=rise(t,rewind+.21,shots.product);
    const reverse=move(t,rewind+.08,shots.rewindEnd);
    layer(0,0,1,0,reveal*(1-fly),()=>{
      label('回到付款前',151,315,45,600,silver);
      label(clock(1802-4*reverse),139,493,191,665,ink,'left',-10);
      const end=752;
      line(161,648,end,648,'#c2c6cd',3);
      line(161,648,lerp(end,161,reverse),648,ink,4);
      box(lerp(end,161,reverse)-6,627,12,42,ink,5);
      label('无线耳机    ¥59.90',157,762,40,580);
    });
  }
}
function clock(s){
  const v=Math.floor(s+.0001);
  return String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');
}
function timecode(t){
  for(let i=1;i<clockPoints.length;i++){
    const [a,start]=clockPoints[i-1],[b,end]=clockPoints[i];
    if(t<=b)return lerp(start,end,seg(t,a,b));
  }
  return 1802;
}

// The callback and the timeout have one shared time ruler. A closed order
// stops on its deadline, while the notification continues to the right.
function rail(x,y,tail,tint){
  const last=1720;
  const beam=gradient(0,y-36,0,y+52,'#080b10','#505961','#12161d','#080c10','#323941','#10161b','#04060b');
  box(x-24,y-36,last-x+50,90,beam,24);
  box(x-20,y-29,last-x+41,59,'#080c11',20);
  for(let i=0;i<=114;i++){
    const px=x+i*(last-x)/114;
    const h=i%6===0?28:14;
    line(px,y-h/2,px,y+h/2,'#364151',2);
  }
  const trace=gradient(x,y,tail+.2,y,'#697c8f',tint);
  line(x,y,tail,y,trace,6);
  glow(tail,y,150,57,tint+'7b');
  box(tail-9,y-16,18,32,paper,8);
}
function replay(t){
  const sec=timecode(t),elapsed=sec-1798;
  const closedNow=t>=due,received=t>=arrived;
  const gridX=402,perSecond=322,deadline=gridX+perSecond*2;
  const progress=gridX+perSecond*elapsed;
  const pull=move(t,payment,shots.pullBack);
  const impact=move(t,due-.95,due)-move(t,due+.12,released+.28);
  const zoom=1.27-.27*pull+.32*impact;
  const shut=move(t,due-.18,due+.09);
  box(0,0,1920,1080,gradient(230,0,1790,1080,'#17202a','#080b10','#0b1016'));
  glow(1180,580,1080,512,'#30445754');
  glow(deadline,555,468,320,'#dd41131a');
  const light=gradient(0,0,1920,0,'#202832','#455058','#1c2631','#424b50','#131920');
  layer(960+(1-pull)*335-88*impact,566,zoom,-.067*(1-pull)+.035*impact,1,()=>{
    c.translate(-960,-566);
    for(let i=-5;i<=10;i++){
      const tick=gridX+i*perSecond;
      line(tick,337,tick,799,'#303943',1);
      for(let n=0;n<20;n++){
        const px=tick+perSecond*n/20;
        line(px,345,px,345+(n%5===0?24:10),light,n%5===0?3:1);
      }
    }
    for(let i=0;i<=4;i++){
      const x=gridX+perSecond*i;
      const projected=c.getTransform().transformPoint({x,y:308});
      const edge=Math.min(projected.x,W*dpr-projected.x)/(unit*dpr);
      layer(0,0,1,0,seg(edge,105,180),()=>{
        label(clock(1798+i),x,308,32,530,i===2?'#ff9a7c':'#97a6b8','center',1);
      });
    }
    rail(gridX,472,progress,'#ffd199');
    rail(gridX,687,Math.min(progress,deadline),closedNow?red:'#b8d0ef');
    layer(0,0,1,0,1-seg(impact,.06,.3),()=>{
      label('支付回调',gridX-132,472,38,620,'#dde3eb','right');
      label('订单状态',gridX-132,687,38,620,'#dde3eb','right');
    });
    if(closedNow){
      box(deadline,386,progress-deadline,361,gradient(deadline,0,progress+.01,0,'#dd3a2626','#ff662905'));
      glow(deadline,572,82,310,'#ff3f2252');
    }
    const gate=gradient(deadline-17,0,deadline+17,0,'#772418','#fd6741','#ffd3a7','#ff4721','#942111');
    box(deadline-15,382,30,81+shut*253,gate,7);
    box(deadline-13,744-147*(1-shut),26,147*(1-shut),gate,5);
    label(closedNow?'已关闭':'待支付',Math.min(progress,deadline),784,33,620,closedNow?'#ff8468':'#c8deef','center');
    const msg=received?'回调抵达':t<stalled?'扣款成功':'回调在途';
    glow(progress,473,154,83,'#ffc07850');
    box(progress-100,433,200,78,gradient(0,433,0,511,'#ffedcb','#ffd196','#f1a256'),39);
    label(msg,progress,471,32,730,'#281907','center');
    if(closedNow){
      line(deadline+4,570,progress,570,'#d78756',2);
      line(progress,561,progress,579,amber,3);
      const gap=elapsed-2;
      if(gap>.53)label('+'+gap.toFixed(2)+' s',(deadline+progress)/2,611,34,620,amber,'center');
    }
  });
  box(0,0,1920,217,gradient(0,0,0,217,'#090c12','#090c12ec','#090c1200'));
  label('故障回放',119,126,37,640,paper,'left',5);
  const head=received?'迟到 2 秒':closedNow?(t>=released?'库存已释放':'到期关单'):'扣款已提交';
  label(head,1800,124,42,670,closedNow?'#ff8c6b':amber,'right');
  const seconds=clock(sec)+'.'+String(Math.floor(sec*100+.00001)%100).padStart(2,'0');
  label(seconds,960,127,77,540,paper,'center',1);
  box(0,865,1920,215,gradient(0,865,0,1080,'#070a0e00','#070a0ee6','#070a0e'));
  const caption=audio.segments.find(s=>s.start-.04<=t && t<s.end+.08);
  if(caption)label(caption.text,960,964,42,540,paper,'center');
  else if(received)label('关单后收到成功通知，订单仍然关闭。',960,964,41,530,paper,'center');
}
function outcome(t,end){
  lightStage();
  const turning=end?move(t,ENDING,ENDING+3):move(t,shots.reveal,17);
  const x=1405-75*turning;
  glow(x+35,1003,366,47,'#45557447');
  products(c,{x,y:529,scale:.914+.024*turning,rx:-.07,ry:.33-.54*turning,rz:.108-.195*turning,
    shine:1.95*turning,t,state:end&&t>=cues.complete?'returned':'closed',notification:end?0:1});
  if(end){
    const complete=t>=cues.complete;
    label('核对账单    /    订单 7301',150,204,40,580,silver);
    label(complete?'已退回 ¥59.90':'核对退款流水',141,386,104,790,ink,'left',-4);
    line(158,513,879,513,'#bbbfc6');
    label('支付扣款',160,603,38,540,silver);
    label('−¥59.90',876,603,48,620,ink,'right');
    label('退款到账',160,695,38,540,silver);
    label(complete?'+¥59.90':'核对中',876,695,48,620,'#027856','right');
    if(complete){
      const k=rise(t,cues.complete,cues.complete+.64);
      layer(0,18*(1-k),1,0,k,()=>{
        line(158,764,879,764,'#bbbfc6');
        label('净扣款',160,834,42,610);
        label('¥0.00',876,834,62,730,'#027856','right');
        label('订单已关闭，库存只释放一次。',159,934,34,525,silver);
      });
    }
  }else{
    label('订单已关，钱已扣。',142,278,64,650,silver);
    const a=rise(t,ship-.2,ship+.26), b=rise(t,refund-.22,refund+.28);
    layer(0,(1-a)*42,1,0,a,()=>label('补发耳机，',135,494,119,810,ink,'left',-4));
    layer(0,(1-b)*42,1,0,b,()=>label('还是退款？',135,662,119,810,ink,'left',-4));
  }
}
const mint='#60ebbf', rose='#ff8066', ice='#a9ccfa', grey='#9daec0', white='#f2f5f9';
function mid(s,x,y,size,color=white,wt=615){
  label(s,x,y,size,wt,color,'center');
}
function disc(x,y,rx,ry,paint){
  c.beginPath();c.ellipse(x,y,rx,ry,0,0,2*Math.PI);c.fillStyle=paint;c.fill();
}
function path(pts,color,width){
  c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
  if(width){c.strokeStyle=color;c.lineWidth=width;c.stroke();}
  else{c.closePath();c.fillStyle=color;c.fill();}
}
function header(t,num,topic,detail){
  box(0,0,1920,1080,gradient(90,0,1470,1140,'#17212d','#090d13','#0b1016'));
  glow(960+280*Math.sin(t*.55),505,1150,640,'#49668536');
  glow(1540,730,630,436,'#62311d24');
  label(num,120,116,32,600,amber);
  line(199,98,199,137,'#596470');
  label(topic,240,115,39,620,white);
  label(detail,1800,115,33,530,grey,'right');
  line(121,185,1799,185,'#36404a');
  for(let i=0;i<=120;i++){
    const x=121+1678*i/120;
    line(x,185,x,185-(i%10?6:15),'#4d5764',1.5);
  }
  const end=121+1678*t/120;
  line(121,185,end,185,amber,2);glow(end,185,77,16,'#ffb35e76');
  box(end-3,174,6,20,amber,2);
}
function caption(t,steps){
  const [at,text]=steps.findLast(([a])=>a<=t);
  const k=rise(t,at,at+.33);
  layer(0,15*(1-k),1,0,.42+.58*k,()=>mid(text,960,954,45,paper,545));
}
function burst(t,at,x,y,col){
  const k=seg(t,at,at+.78);
  if(k>0 && k<1)layer(x,y,1,0,1-k,()=>glow(0,0,280*k+80,125*k+28,col+'6b'));
}
function choice(t){
  lightStage();
  const k=move(t,17,18.05), exit=move(t,20.68,21);
  const x=1330+48*k;
  glow(x+35,1003,366,47,'#45557447');
  products(c,{x,y:529,scale:.938+.017*k,rx:-.07,ry:-.21+.41*k,rz:-.087+.14*k,shine:1.95+k,t,state:'closed',notification:1});
  layer(0,-80*k,1,0,1-rise(t,17,17.34),()=>{
    label('订单已关，钱已扣。',142,278,64,650,silver);
    label('补发耳机，',135,494,119,810,ink,'left',-4);
    label('还是退款？',135,662,119,810,ink,'left',-4);
  });
  const show=rise(t,17.34,17.9);
  layer(0,38*(1-show),1,0,show,()=>{
    label('这家店的约定',150,269,43,565,silver);
    label('关单后，原路退。',139,465,102,780,ink,'left',-4);
    label('库存已经放回，不再发货。',152,650,47,520,silver);
    const b=rise(t,18.82,19.25);
    layer(0,18*(1-b),1,0,b,()=>label('能直接回滚扣款吗？',152,776,51,650));
  });
  if(exit>0){
    c.save();c.beginPath();c.rect(0,0,1920,1080*exit);c.clip();
    boundary(21);c.restore();
  }
}
// A cutaway through each database. The rolled-back write never crosses the seam.
function vault(x,y,col,t){
  layer(x,y,1,0,1,()=>{
    glow(0,116,320,85,col+'37');
    for(let i=2;i>=0;i--){
      const py=i*61-81;
      const metal=gradient(-203,0,203,0,'#344350','#0c141f','#8194a5','#303f50','#121e2b','#080e15','#5a6977');
      disc(0,py+48,203,42,metal);box(-203,py,406,48,metal);
      disc(0,py+6,203,42,col);
      disc(0,py,203,42,gradient(0,py-42,0,py+42,'#8697a8','#243344','#10171f'));
      disc(0,py-1,197,38,gradient(0,py-40,0,py+40,'#182532','#415160'));
      for(let j=0;j<3;j++)disc(126+j*14,py+56-j*3,3.5,4,j===Math.floor(t*3+i)%3?col:'#617485');
    }
  });
}
function boundary(t){
  const rollback=move(t,cues.undo,cues.undo+.89),attempt=move(t,cues.local-1,cues.local);
  header(t,'01','本地事务的边界','订单  7301     /     支付  P09');
  const zoom=1.05-.05*move(t,21,23)+.038*rollback;
  layer(960,521,zoom,0,1,()=>{
    c.translate(-960,-521);
    for(let j=0;j<33;j++)line(960,250+j*17,960,258+j*17,'#647384',2);
    for(const [x,col,title] of [[537,ice,'订单库'],[1383,amber,'支付渠道']]){
      mid(title,x,293,42,col);
      vault(x,510+(x<960?12*rollback:0),col,t);
    }
    const write=attempt-rollback;
    mid('已关闭',537,757-37*write,67,rose);
    layer(0,23*(1-write),1,0,write,()=>mid('写入退款待办',537,810,43,ice));
    mid('已扣  ¥59.90',1383,757,66,amber);
    burst(t,cues.undo,537,557,rose);
    for(const cx of [537,1383]){
      if(cx===1383||t>=23)box(cx-112,484,224,81,'#121c26e6',20);
    }
    if(t>=cues.undo)mid('回滚',537,523,49,white,745);
    if(t>=23 && t<cues.undo)mid('未提交',537,523,46,white,745);
    mid('已提交',1383,523,46,white,745);
  });
  caption(t,[[21,'同一笔交易，订单库和支付渠道各自提交。'],[23.8,'假设写退款待办时发生异常，订单库回滚。'],[27.3,'Spring 本地事务只能撤销本库写入，已扣的钱还在渠道。']]);
}
function trackLine(a,b,y,progress,col){
  box(a-10,y-20,b-a+20,44,gradient(0,y-20,0,y+24,'#73818b','#0c141c','#03070b','#36414b'),14);
  box(a-7,y-15,b-a+14,29,'#080d13',12);
  for(let j=a;j<=b;j+=17)line(j,y-6,j,y+6,'#33404e');
  const tip=lerp(a,b,progress);
  if(progress>0)line(a,y,tip,y,gradient(a,y,tip,y,'#4b6074',col),5);
  glow(tip,y,108,52,col+'70');
  disc(tip,y,11,11,col);disc(tip,y,6,6,white);
}
function race(t){
  const real=t>=40, first=real?cues.closeFirst:cues.paidFirst, last=real?cues.lateNotice:cues.lateJob;
  const hit=t>=first, done=t>=last, start=real?40:34;
  const state=hit?(real?'已关闭':'已支付'):'待支付', color=hit?(real?rose:mint):ice;
  header(t,'02','谁能改掉「待支付」？',real?'实际发生    /    先关单':t<34?'订单  7301':'假设    /    回调先到');
  const pulse=seg(t,first,first+.54);
  mid('更新条件   ·   订单号 = 7301   且   状态 = 待支付',960,300,44,white,555);
  const door=move(t,first-.18,first+.09);
  for(const [i,name,sub,col] of [[0,'支付回调','核验成功',amber],[1,'超时关单','已到截止时间',rose]]){
    const wins=i===Number(real), y=482+213*i, at=wins?first:last;
    label(name,160,y-22,45,660,white);
    label(sub,161,y+38,30,490,grey);
    const k=seg(t,start+(wins?0:1.69),at);
    trackLine(437,1130,y,k,col);
    if(t>=at){
      burst(t,at,1130,y,col);
      label(wins?'更新 1 行':'更新 0 行',1080,y-68,38,620,wins?mint:rose,'right');
    }
    const x=lerp(1130,1270,seg(t,at,at+.23));
    if(wins&&t>=at)line(1130,y,x,y,col,5);
  }
  const led=gradient(1150,0,1178,0,'#674435',color,'#ffffff',color,'#654335');
  box(1150,411,28,38+326*door,led,7);
  if(hit)glow(1164,593,110,306,color+'42');
  mid('订单  7301',1493,469,36,grey);
  layer(1493,592,1+.078*Math.sin(Math.PI*pulse),0,1,()=>mid(state,0,0,92,color,745));
  if(done)mid(real?'重读后仍为已关闭':'保留库存，继续履约',1493,727,36,white);
  caption(t,[[31,'回调和关单都要检查原状态，并在同一条 SQL 里更新。'],[34,'假设回调先把订单改成已支付。'],[37.4,'关单更新了零行，不能释放库存。'],[40,'这笔订单恰好相反。到期时，关单先成功了。'],[43.6,'回调没改动订单。先重读，别直接把它改回已支付。'],[46.5,'订单已关闭，再查支付结果。']]);
}

function route(t){
  const query=t>=59, second=t>=54, start=query?59:second?54:49;
  const at=query?cues.verify:second?cues.dropReply:cues.dropReq;
  const hit=t>=at, send=seg(t,start+.3,second?start+1.56:at);
  const back=second?seg(t,start+1.56,at):0;
  header(t,'03','超时，到底扣了没有？',query?'原支付号查单':second?'情形 B    /    响应丢失':'情形 A    /    请求丢失');
  const data=query?'查询  P09':'扣款  P09';
  mid('商户',294,371,48,white);
  mid('支付渠道',1626,371,48,white);
  const failure=hit&&!query;
  const money=query||second&&send===1;
  mid(query?(hit?'已核实':'查询中'):failure?'超时':'等待中',294,538,69,hit?(query?mint:rose):grey,700);
  mid(money?'已扣款':'未扣款',1626,538,69,money?amber:grey,700);
  mid(money?'¥59.90':'¥0.00',1626,650,47,money?amber:grey);
  const outgoing=lerp(543,second?1377:960,send);
  const incoming=lerp(1377,query?543:960,back);
  for(const [y,direction,tip,show,col] of [[459,1,outgoing,true,amber],[674,-1,incoming,second&&send===1,ice]]){
    const broken=hit&&!query&&(direction>0?!second:second);
    const left=direction>0?543:1377;
    line(543,y,1377,y,'#445264',3);
    path([[960+417*direction,y],[960+396*direction,y-11],[960+396*direction,y+11]],'#91a2b8');
    if(!show)continue;
    line(left,y,tip,y,broken?rose:col,5);glow(tip,y,120,42,(broken?rose:col)+'72');
    if(broken){
      burst(t,at,tip,y,red);
      for(const a of [-1,1])line(tip-17,y-a*17,tip+17,y+a*17,rose,7);
    }else disc(tip,y,13,13,col);
    mid(broken?(second?'响应丢失':'请求丢失'):direction===1?data:'扣款成功',960,y-59,38,broken?rose:col);
  }
  if(query)mid('核对商户号、订单号和金额',960,809,38,hit?mint:grey);
  caption(t,[[49,'假如扣款请求在途中丢了，渠道根本没收到。'],[51.7,'商户等到超时，钱还在用户手里。'],[54,'换一种情况，渠道扣了钱，成功响应却丢了。'],[57,'商户看到的还是超时。'],[59,'结果未知时，登记查单任务。别换支付号再扣一次。'],[62,'用原支付号 P09 查到扣款成功，核对无误再处理。']]);
}
// Thermal receipt with serrated edges and a single stable refund identifier.
function receipt(x,y,t,verified){
  const lift=rise(t,cues.create-.54,cues.create);
  layer(x,y+70*(1-lift),.96+.04*lift,0,.80+.20*lift,()=>{
    const pts=[];
    for(let i=0;i<=72;i++)pts.push([-324+i*9,-293+8*(i%2)]);
    for(let i=72;i>=0;i--)pts.push([-324+i*9,294-8*(i%2)]);
    c.shadowColor='#0009';c.shadowBlur=43;c.shadowOffsetY=26;
    path(pts,gradient(-280,-295,325,279,'#d3d8df','#fffcf4','#e4e4e2'));
    c.shadowColor='transparent';
    label('原路退款',-253,-207,40,730);
    label(t>=cues.create?'R01':'待创建',254,-207,38,610,silver,'right');
    for(let i=-253;i<250;i+=23)line(i,-144,i+13,-144,'#9da2aa',2);
    mid('¥59.90',0,-40,90,ink,735);
    mid('原支付号    P09',0,59,36,silver);
    if(t<cues.create)return;
    const status=verified?'已到账':t>=cues.accept?'渠道已受理':'待提交';
    const tint=verified?'#007758':t>=cues.accept?'#a94c22':'#245080';
    const k=rise(t,verified?cues.check:t>=cues.accept?cues.accept:cues.create,(verified?cues.check:t>=cues.accept?cues.accept:cues.create)+.29);
    layer(0,178,1.21-.21*k,-.052,.6+.4*k,()=>{
      c.strokeStyle=tint;c.lineWidth=4;c.strokeRect(-157,-47,314,94);mid(status,0,-2,42,tint,760);
    });
  });
}
function refundScene(t){
  const sent=t>=71, verified=t>=cues.check;
  header(t,'04','一笔扣款，只退一次','订单已关闭    /    已扣 ¥59.90');
  const shift=move(t,70.55,71.62);
  const x=1406-140*shift;
  if(!sent){
    for(const [i,at] of [[0,cues.create],[1,cues.duplicate]]){
      const k=seg(t,at-1.98,at);
      const y=416+i*245;
      label(i?'重复通知':'首次通知',166,y-76,41,620,white);
      trackLine(175,939,y,k,i?ice:amber);
      label(k===1?(i?'复用  R01':'创建  R01'):'P09',932,y-76,38,610,k===1?mint:grey,'right');
      burst(t,at,940,y,i?ice:amber);
    }
  }else{
    const k=rise(t,71,71.48);
    layer(-34*(1-k),0,1,0,k,()=>{
      label(t<74?'退款待办':t<77?'渠道已受理':verified?'退款成功':'查退款结果',156,407,78,705,white);
      label('退款号    R01',161,547,49,575,amber);
      trackLine(165,770,681,seg(t,t<77?71:77,t<77?74:cues.check),verified?mint:amber);
      label(t<74?'后台提交':t<77?'等待最终结果':verified?'已核对到账':'按原号查询',160,767,36,525,grey);
    });
  }
  receipt(x,534,t,verified);
  caption(t,[[65,'本例只做全额退款，用原支付号做唯一键。'],[68,'重复通知撞上唯一约束，读取已有的退款单。'],[71,'本地事务同时写入退款单和待办，提交后再调用渠道。'],[74,'受理只表示渠道接单，钱还没到账。'],[77,'等不到结果，就用同一退款号查进度。'],[80,'查到成功才记为已退。长期未决，转对账处理。']]);
}
function cube(x,y,scale,col,alpha=1){
  layer(x,y,scale,0,alpha,()=>{
    path([[-65,-37],[0,-72],[65,-37],[0,0]],gradient(-55,-30,58,0,'#ffffff',col));
    path([[-65,-37],[0,0],[0,74],[-65,38]],gradient(-65,-44,0,79,col,'#4c6079'));
    path([[65,-37],[0,0],[0,74],[65,38]],gradient(0,0,70,10,'#324759',col));
    path([[-65,-37],[0,0],[65,-37]],'#ffffffab',2);
    path([[-35,-53],[30,-18],[30,8],[43,1],[43,-26],[-22,-61]],'#ffffff77');
  });
}
function stock(t){
  const commit=t>=cues.commit, crashed=t>=cues.crash&&t<cues.restart, sent=t>=cues.dispatch, released=t>=cues.release;
  header(t,'05','库存怎么只加一次？',t<95?'回看关单时刻    /    本地消息表':'库存库    /    预订号  S17');
  if(t<95){
    const a=move(t,83.32,84.82),b=move(t,84.69,cues.commit);
    const emit=seg(t,cues.restart,cues.dispatch);
    const left=164;
    label('订单库',left,323,48,665,white);
    label(commit?'已提交':'同一事务',812,323,37,590,commit?mint:amber,'right');
    for(const [y,name,status,k] of [[464,'订单  7301','关闭',a],[625,'事件  E17','释放 S17',b]]){
      line(left,y+67,812,y+67,'#506073');
      label(name,left,y,44,610,grey);
      layer(0,19*(1-k),1,0,k,()=>label(status,811,y,46,630,commit?mint:ice,'right'));
    }
    const locked=move(t,85.53,cues.commit);
    path([[839,394],[869,394],[869,394+315*locked],[839,394+315*locked]],commit?mint:amber,5);
    burst(t,cues.commit,860,532,mint);
    label(crashed?'进程退出':t>=cues.restart?'后台重启':'后台投递',left,788,42,600,crashed?rose:grey);
    trackLine(939,1408,551,emit,amber);
    mid(crashed?'尚未发送':sent?'已送达':t>=cues.restart?'补发 E17':'待投递',1172,463,38,crashed?rose:amber);
    glow(1600,667,235,65,'#82b9ed29');
    cube(1600,532,1.55,sent?mint:ice);
    mid('库存服务',1600,753,41,white);
  }else{
    const k=move(t,95.22,cues.release),n=seg(t,97.4,cues.again);
    label('预订  S17',159,345,46,575,grey);
    label(released?'已释放':'占用中',152,490,89,725,released?mint:amber);
    trackLine(174,707,653,t<97.4?k:n,t<97.4?mint:amber);
    label(t>=cues.again?'重复投递    更新 0 行':t>=97.4?'再次收到 E17':released?'首次投递    更新 1 行':'收到 E17',160,761,38,610,white);
    burst(t,cues.again,705,655,rose);
    const p=rise(t,cues.release,cues.release+.44);
    mid('可售库存',1395,313,43,grey);
    mid(released?'4':'3',1395,466,129,mint,695);
    glow(1388,776,440,90,'#76caef31');
    for(let i=0;i<3;i++)cube(1109+i*186,697,1.17,ice);
    cube(890+777*k,438+259*k+38*Math.sin(k*Math.PI),1.02+.15*k,k===1?mint:amber);
    if(released)layer(0,15*(1-p),1,0,p,()=>mid(t>=cues.again?'+0':'+1',1531,466,49,t>=cues.again?amber:mint));
  }
  caption(t,[[83,'回到关单那一刻。关闭订单时，还要通知库存服务。'],[86.1,'关单和待发事件写进同一个事务，一起提交。'],[88.2,'提交后进程崩溃，事件还留在库里。'],[90.6,'后台重启后扫描待发记录，补发释放事件。'],[93,'如果确认丢失，同一事件可能再送一次。'],[95,'在库存库里，只有「占用中」才能改成「已释放」。'],[97.9,'同一事务里更新状态、库存加一。再来一次，更新零行。']]);
}

function options(t){
  const freeze=t>=cues.reserve, final=t>=cues.confirm;
  header(t,'06','能不能先不扣钱？','两种业务选择');
  for(const [i,name,detail,at,tint] of [[0,'Saga','允许先扣后退',cues.compensate,amber],[1,'TCC','支持冻结和预留',cues.reserve,ice]]){
    const y=393+322*i;
    layer(0,0,1,0,i===0?(1-.46*move(t,105.7,106.2)):.30+.70*move(t,105.7,106.2),()=>{
      label(name,148,y-25,75,690,tint);
      label(detail,152,y+59,34,525,grey);
      mid(i?'预留':'扣款',632,y,53,white);
      trackLine(779,1177,y,seg(t,at-1.29,at),tint);
      if(!i){
        mid('关单',978,y-76,36,grey);
        mid('退款补偿',1501,y,61,t>=at?mint:grey);
        burst(t,at,1501,y,mint);
      }else{
        mid('冻结资金和库存',978,y-76,35,freeze?ice:grey);
        for(const [j,txt] of [[-1,'确认扣款'],[1,'取消冻结']]){
          const k=seg(t,108.1,cues.confirm);
          const col=final?(j===1?amber:mint):grey;
          const branch=[[1177,y],[1239,y],[1327,y+74*j],[1375,y+74*j]];
          path(branch,'#455262',4);
          if(k>0)path(branch.slice(0,1+Math.floor(k*3)),col,5);
          if(k>0&&k<1){
            const a=Math.floor(k*3),f=k*3-a;
            disc(lerp(branch[a][0],branch[a+1][0],f),lerp(branch[a][1],branch[a+1][1],f),9,9,white);
          }
          label(txt,1433,y+74*j,49,610,col);
        }
      }
    });
  }
  caption(t,[[101,'这笔订单走 Saga 思路。每一步独立提交。'],[103.5,'后续不能履约，就用一笔新退款补偿扣款。'],[106,'如果渠道能冻结资金，可以用 TCC 先预留资源。'],[109,'能履约就确认扣款，否则解冻资金、释放库存。']]);
}
function lesson(t){
  if(t<21)choice(t);
  else if(t<31)boundary(t);
  else if(t<49)race(t);
  else if(t<65)route(t);
  else if(t<83)refundScene(t);
  else if(t<101)stock(t);
  else options(t);
}

function draw(t){
  c.save();
  c.scale(unit,unit);
  c.translate((W/unit-1920)/2,(H/unit-1080)/2);
  if(t>=ENDING)outcome(t,true);
  else if(t>=17)lesson(t);
  else if(t>=shots.reveal)outcome(t,false);
  else if(t>=shots.cut)replay(t);
  else studio(t);
  c.restore();
}

window.READY=false;
window.DUR=DUR;
for(const t of [0,2,3,4.1,5,6.3,8.1,10.6,11.8,13.1,16.4,113,117])draw(t);
// Preload the Chinese subsets used in captions and WebGL UI before frame zero.
for(const source of ['stage.js','product.js']){
  const body=await fetch(source).then(r=>r.text());
  glyphs.add(body.replace(/[^\u3000-\u9fff\uff00-\uffef¥−·]/gu,''));
}
const chars=[...new Set([...glyphs].join('')+'0123456789')].join('');
await Promise.all(['Inter Variable','Noto Sans SC Variable'].map(name=>document.fonts.load('600 44px "'+name+'"',chars)));
await document.fonts.ready;
window.render=draw;
draw(0);
window.READY=true;
