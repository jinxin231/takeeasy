export const FILM_DURATION = 120;
export const DUR = FILM_DURATION;
export const ENDING = 112;
export const SHOTS = [
  [0,'支付成功，订单关闭'],[2.44,'回到付款前'],[4.95,'回调在途'],[10.12,'关单与释放'],
  [14.12,'如何处理扣款'],[17,'约定原路退回'],[21,'两个事务边界'],[26,'本地回滚'],
  [31,'争抢待支付状态'],[34,'假设回调先到'],[40,'实际关单先到'],[45,'重读订单'],
  [49,'请求丢失'],[54,'响应丢失'],[59,'原号查单'],[65,'重复回调'],[71,'唯一退款单'],
  [77,'查退款结果'],[83,'关单与待发事件'],[89,'重启与补发'],[95,'库存去重'],
  [101,'补偿已扣款项'],[106,'预留再确认'],[112,'核对两笔流水']
].map(([id0,id],i,list)=>({id,t0:id0,t1:list[i+1]?.[0]??DUR}));
export const HOLDS = [[16.4,17],[29,31],[38.6,40],[46,49],[63,65],[80,83],[99,101],[110,112],[116,120]];
export const DROPS = [4.95,10.12,21,31,49,65,83,101,112];
export const cues={
  local:24,undo:26,paidFirst:35.6,lateJob:37.7,closeFirst:41.6,lateNotice:43.7,
  dropReq:51.2,dropReply:56.9,verify:61.8,create:67.5,duplicate:70,accept:74,check:79.8,
  commit:86.1,crash:88.2,restart:89.8,dispatch:92,release:96.2,again:98.7,
  compensate:103.5,reserve:107.3,confirm:109.5,complete:114.4
};
export const shots = {
  title: .68, product: 2.90, rewindEnd: 3.72, cut: 4.95,
  pullBack: 7.30, deadline: 10.12, delivery: 12.87, reveal: 14.12,
};
export const clockPoints = [[4.95,1798],[7.65,1799],[10.12,1800],[11.43,1801],[12.87,1802]];
