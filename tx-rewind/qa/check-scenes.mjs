import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {SHOTS} from '../timeline.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const {serve,launch,loadChromium,openPage}=await import(pathToFileURL(path.resolve(process.argv[2],'scripts/lib/browser.mjs')));
const {server,port}=await serve(root);
const browser=await launch(await loadChromium(root));
try{
  const page=await openPage(browser,{port,rel:'index.html',w:1920,h:1080,dpr:1,query:''});
  const lists=[...Array.from({length:3},(_,i)=>SHOTS.slice(8*i,8*i+8).flatMap(({t0,t1})=>[t0+.03,(t0+t1)/2,t1-.04])),
    [16.96,17.22,17.52,17.91,20.79,20.93,21,21.1,25.94,26.32,26.58,26.96,95.46,95.68,95.82,95.98,96.12,96.22,98.65,98.8,114.32,114.43,114.74,115.1]];
  for(const [i,times] of lists.entries()){
    const data=await page.evaluate(times=>{
      const source=document.querySelector('#film'), result=document.createElement('canvas');
      const cols=times[0]===16.96?4:3,w=448,h=252;
      result.width=cols*w;result.height=h*Math.ceil(times.length/cols);
      const c=result.getContext('2d');
      for(const [i,t] of times.entries()){
        window.render(t);
        const x=i%cols*w,y=Math.floor(i/cols)*h;
        c.drawImage(source,x,y,w,h);c.fillStyle='#18212a';c.fillRect(x,y,51,16);
        c.fillStyle='#fff';c.font='12px Arial';c.fillText(t.toFixed(2),x+4,y+12);
      }
      return result.toDataURL('image/png');
    },times);
    fs.writeFileSync(path.join(root,'qa','review-'+i+'.png'),Buffer.from(data.split(',')[1],'base64'));
    console.log('sheet',i);
  }
}finally{await browser.close();server.close()}
