// Pilote Edge sans fenêtre (CDP) : ouvre une page du site de démo, encadre en rouge les zones numérotées, enregistre le PNG.
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const site=JSON.parse(fs.readFileSync('site.json')), spec=require(path.resolve(process.argv[2])), only=process.argv.slice(3);
const LOGO='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'..','..','logo.png')).toString('base64');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'guide-')), port=9300+Math.floor(Math.random()*600);
  const b=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--lang=fr-FR','--remote-debugging-port='+port,'--user-data-dir='+dir,'about:blank'],{stdio:'ignore'});
  try{
    let t;for(let i=0;i<60&&!t;i++){await sleep(200);try{t=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x=>x.type==='page')}catch(e){}}
    const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
    let id=0;const wait={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')console.log('ERREUR PAGE',(m.params.exceptionDetails.exception||{}).description||m.params.exceptionDetails.text);if(wait[m.id]){wait[m.id](m);delete wait[m.id]}};
    const cdp=(method,params)=>new Promise((res,rej)=>{const i=++id;wait[i]=m=>m.error?rej(new Error(method+' '+m.error.message)):res(m.result);ws.send(JSON.stringify({id:i,method,params}))});
    const js=async x=>{const r=await cdp('Runtime.evaluate',{expression:`(async()=>{${x}})()`,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception.description);return r.result.value};
    await cdp('Network.enable',{});await cdp('Page.enable',{});await cdp('Runtime.enable',{});
    const base=`http://127.0.0.1:${site.port}/`;
    for(const s of spec){
      if(only.length&&!only.includes(s.name))continue;
      await cdp('Network.clearBrowserCookies',{});
      for(const [name,u] of (s.anon?[]:[['er2o','admin'],['er2',s.as||'m1']]))await cdp('Network.setCookie',{name,value:site.jetons[u],url:base});
      await cdp('Emulation.setDeviceMetricsOverride',{width:s.w||1100,height:s.h||1000,deviceScaleFactor:1,mobile:false});
      await cdp('Page.navigate',{url:'about:blank'});await cdp('Page.navigate',{url:base+s.url});await sleep(900);
      for(let i=0;i<40&&!(await js(`return !!document.querySelector('h1,h2')`));i++)await sleep(200);
      await sleep(500);
      await js(`for(const i of document.images)if(!i.naturalWidth&&i.src)i.src=i.src+'';await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))`);
      await js(`for(const x of document.querySelectorAll('button,.pwa-banner,[class*=pwa]'))if(/^Plus tard$/.test(x.textContent.trim()))x.click();await new Promise(r=>setTimeout(r,200))`);
      // les données arrivent après le titre : attendre que toutes les zones à encadrer existent (6 s au plus)
      const want=(s.marks||[]).flatMap(q=>q.split('+')).map(q=>q.replace(/\^$/,'').split('~'));
      for(let i=0;i<30&&!(await js(`return ${JSON.stringify(want)}.every(([sel,txt])=>[...document.querySelectorAll(sel)].some(e=>e.getClientRects().length&&(!txt||e.textContent.includes(txt))))`));i++)await sleep(200);
      await sleep(300);
      // logo : mis en place depuis le disque (le petit serveur de démo le livre parfois trop tard)
      await js(`for(const i of document.images)if(i.getAttribute('src')&&i.getAttribute('src').includes('logo.png')){i.src=${JSON.stringify(LOGO)};await i.decode().catch(()=>{})}`);
      if(s.do){await js(s.do);await sleep(900)}
      const out=await js(`
        document.querySelectorAll('.toast,.toasts').forEach(x=>x.remove());
        const style=document.createElement('style');style.textContent='[class*=pwa]{display:none!important}*{animation:none!important;transition:none!important}';document.head.appendChild(style);
        await new Promise(r=>setTimeout(r,200));
        const find=q=>{const up=q.endsWith('^');if(up)q=q.slice(0,-1);const [sel,txt]=q.split('~');let l=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length);if(txt)l=l.filter(e=>e.textContent.includes(txt));return up&&l[0]?l[0].closest('.card,section'):l[0]};
        const miss=[],boxes=[];
        ${JSON.stringify(s.marks||[])}.forEach((q,i)=>{const els=q.split('+').map(find).filter(Boolean);if(!els.length){miss.push(q);return}
          const rs=els.map(e=>e.getBoundingClientRect());boxes.push({i,x:Math.min(...rs.map(r=>r.left)),y:Math.min(...rs.map(r=>r.top))+scrollY,r:Math.max(...rs.map(r=>r.right)),b:Math.max(...rs.map(r=>r.bottom))+scrollY})});
        for(const o of boxes){
          const x=Math.max(2,o.x-4),y=Math.max(2,o.y-4),w=Math.min(innerWidth-2,o.r+4)-x,h=o.b+4-y;
          const d=document.createElement('div');d.style.cssText='position:absolute;z-index:99999;pointer-events:none;border:3px solid #ff2d2d;border-radius:8px;box-shadow:0 0 0 1px rgba(0,0,0,.6);left:'+x+'px;top:'+y+'px;width:'+(w-6)+'px;height:'+(h-6)+'px';
          const n=document.createElement('div');n.textContent=o.i+1;n.style.cssText='position:absolute;z-index:100000;width:28px;height:28px;border-radius:50%;background:#e51e25;border:2px solid #fff;color:#fff;font:700 15px/24px system-ui;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.6);left:'+Math.max(2,x-13)+'px;top:'+Math.max(2,y-13)+'px';
          document.body.append(d,n);
        }
        return {miss,bottom:Math.max(0,...boxes.map(o=>o.b)),height:document.documentElement.scrollHeight};`);
      if(!s.marks)fs.writeFileSync('raw/'+s.name+'.txt',await js(`return [...document.querySelectorAll('h1,h2,h3,button,a,select,input,textarea,.kpi,table')].filter(e=>e.getClientRects().length).slice(0,70).map(e=>{const k=e.tagName.toLowerCase(),c=(typeof e.className==='string'?e.className:'').trim().split(/\\s+/).filter(Boolean).slice(0,2).join('.'),x=e.closest('[data-x]');return (x?'['+x.dataset.x+'] ':'')+k+(c?'.'+c:'')+(e.name?' name='+e.name:'')+' '+(e.textContent||e.placeholder||'').trim().replace(/\\s+/g,' ').slice(0,28)}).join('\\n')`));
      const h=s.full?Math.min(s.full,out.height):s.marks?Math.min(out.height,Math.max(s.min||500,Math.ceil(out.bottom+24))):Math.min(out.height,1600);
      const png=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:s.w||1100,height:h,scale:1}});
      fs.writeFileSync((s.marks?'out/':'raw/')+s.name+'.png',Buffer.from(png.data,'base64'));
      console.log(s.name,(s.w||1100)+'x'+h,out.miss.length?'MANQUE '+out.miss.join(' | '):'');
    }
    await cdp('Browser.close',{}).catch(()=>{});                    // ferme aussi les processus enfants d'Edge
  }finally{b.kill();await sleep(500);try{fs.rmSync(dir,{recursive:true,force:true})}catch(e){}}
})().catch(e=>{console.error(e);process.exit(1)});
