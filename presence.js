'use strict';
// Présence : LA règle de calcul, unique pour tous les écrans des officiers (Bilan, Détail, Santé, Par compte, fiche, publication, Excel).
//
//   Présence  = présents / (présents + absents). Une case non notée n'est ni une présence ni une absence : elle ne compte pas,
//               elle est signalée à part (le tableau du chef reste à remplir).
//   Fiabilité = présents / (présents + absences NON prévenues). Une absence prévenue (réponse « Non » ou absence déclarée
//               avant l'événement) ne retire rien : le joueur a fait ce qu'on lui demande.
//   Un événement = une présence par joueur (une soirée de GdO compte 1, en 12 parties comme en 4 batailles).
//   Ne comptent jamais : les événements annulés, les dates futures et les dates d'avant la mise en ligne.
//   Un taux sur moins de MIN présences notées n'est pas classé : 1 sur 1 ne vaut pas 15 sur 16.
//   Un compte (joueur et ses rerolls) compte une seule fois par événement : présent si l'un de ses personnages l'est.
//   Victoires = moyenne des GdO : une soirée de 12 parties ne pèse pas trois fois plus qu'une soirée de 4 batailles.
(()=>{
  const MIN=3, DAY=86400000;
  const isDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s);
  const toDate=s=>{const [y,m,d]=parts(s);return new Date(y,m-1,d)};
  const iso=d=>ymd(d.getFullYear(),d.getMonth(),d.getDate());
  const addDays=(s,n)=>{const d=toDate(s);d.setDate(d.getDate()+n);return iso(d)};
  const monday=s=>addDays(s,-(dayOf(s)+6)%7);
  const pct=(a,b)=>b?Math.round(a/b*100):null;
  const today=()=>(ER2.me||{}).today||'9999-12-31';
  const start=()=>(ER2.me||{}).warStart||'';

  /** Clé de l'événement d'une case : p = GdO du jour, v = Rite du jour, eN = événement créé. */
  const evKey=(date,k)=>k==='p'?'g-'+date:k==='v'?'r-'+date:k;
  const cancelled=(data,date,k)=>(data.cancelled||[]).includes(evKey(date,k));

  /** Annonce effective (même règle que le serveur, er2_announced) : {v, abs} */
  function announced(data,id,date,slot){
    const cell=((data.avail||{})[id]||{})[date]||{}, a=cell[slot]||'', tk=cell.tk||{}, ts=tk[slot]!==undefined?(+tk[slot]||0):(+cell.ts||0);
    let abs=null;
    for(const x of ((data.absences||{})[id]||[]))if(x&&x.from<=date&&date<=x.to&&(!abs||(+x.ts||0)>(+abs.ts||0)))abs=x;
    if(abs&&(a===''||ts<(+abs.ts||0)))return {v:'non',abs:true};
    return {v:a,abs:!!abs};
  }
  /** Le joueur avait-il prévenu de son absence ? */
  const warned=(data,id,date,k)=>announced(data,id,date,k==='p'?'g':k==='v'?'r':k).v==='non';

  const bag=()=>({oui:0,non:0,prev:0,np:0,tot:0});
  function add(b,v,w){b.tot++;if(v==='oui')b.oui++;else{b.non++;if(w)b.prev++;else b.np++}return b}
  const done=b=>Object.assign(b,{rate:pct(b.oui,b.tot),fiab:pct(b.oui,b.oui+b.np)});

  /**
   * Parcourt les présences notées qui comptent. opt : {from, to, dates (liste), k ('p' | 'v'), ids}
   * fn({id, m, date, k, v, w (absence prévenue), t (équipe du moment)})
   */
  function each(data,opt,fn){
    const o=opt||{}, from=o.from&&o.from>start()?o.from:start(), to=o.to&&o.to<today()?o.to:today();
    const byId=Object.fromEntries((data.members||[]).map(m=>[m.id,m])), only=o.dates?new Set(o.dates):null;
    for(const [id,days] of Object.entries(data.presence||{})){
      if(o.ids&&!o.ids.includes(id))continue;
      const m=byId[id];
      for(const [date,cell] of Object.entries(days||{})){
        if(!isDate(date)||date<from||date>to||(only&&!only.has(date)))continue;
        for(const [k,v] of Object.entries(ER2.slots(cell))){
          if(k==='g'||k==='r'||(v!=='oui'&&v!=='non')||(o.k&&o.k!==k)||cancelled(data,date,k))continue;
          fn({id,m,date,k,v,w:v==='non'&&warned(data,id,date,k),t:cell.t||(m?m.team||m.lt:'')||''});
        }
      }
    }
  }
  /** Total : {oui, non, prev, np, tot, rate, fiab} */
  function tally(data,opt){const b=bag();each(data,opt,x=>add(b,x.v,x.w));return done(b)}
  /** Regroupement par joueur ('id') ou par équipe du moment ('t') : {clé: total} */
  function group(data,opt,by){
    const out={};
    each(data,opt,x=>{const k=x[by];if(k)add(out[k]=out[k]||bag(),x.v,x.w)});
    Object.values(out).forEach(done);
    return out;
  }
  /** Par compte : ids des personnages → une présence par événement. */
  function account(data,opt,ids){
    const ev=new Map();
    each(data,Object.assign({},opt,{ids}),x=>{const key=evKey(x.date,x.k), c=ev.get(key)||{v:'non',w:true};
      if(x.v==='oui')c.v='oui';else if(!x.w)c.w=false;
      ev.set(key,c)});
    const b=bag();ev.forEach(c=>add(b,c.v,c.w));return done(b);
  }
  /** Ordre d'un classement : assez de présences notées d'abord, puis taux, fiabilité et nombre de présences. */
  const order=(a,b)=>(b.tot>=MIN)-(a.tot>=MIN)||(b.rate??-1)-(a.rate??-1)||(b.fiab??-1)-(a.fiab??-1)||b.oui-a.oui||byName(a.m,b.m);

  /** GdO qui ont eu lieu (jeudis et samedis passés, non annulés, hors semaines masquées) ; celle du jour seulement si elle est déjà notée. */
  function gdoDates(data,from,to){
    const end=to<today()?to:today(), hid=(data.settings||{}).hiddenWeeks||[], out=[];
    let d=from>start()?from:start();
    if(!isDate(d)||!isDate(end))return out;
    for(let i=0;i<800&&d<=end;i++,d=addDays(d,1)){
      if(![4,6].includes(dayOf(d))||cancelled(data,d,'p')||hid.includes(monday(d)))continue;
      if(d<today()||tally(data,{dates:[d],k:'p'}).tot)out.push(d);
    }
    return out;
  }
  /** Tableau de présence d'une équipe un soir de GdO : 'done' (au moins la moitié de l'équipe notée), 'part' ou 'none'. */
  function sheetState(notes,size){return !notes?'none':notes*2>=size?'done':'part'}

  /** Résultat d'une équipe un soir de GdO : sa partie, ou la bataille de son niveau en 25 contre 25. */
  const teamResult=(data,date,t)=>{const r=(data.results||{})[date]||{};return ((r[t]||r['B'+String(t).split('.')[0]])||{}).r||''};
  /** Victoires sur des dates : {won, lost, days, rate} ; rate = moyenne des soirées. */
  function wins(data,dates){
    const o={won:0,lost:0,days:0,rate:null};let sum=0;
    for(const d of dates){
      const l=Object.values((data.results||{})[d]||{}).map(x=>x&&x.r), w=l.filter(x=>x==='gagne').length, p=l.filter(x=>x==='perdu').length;
      if(!w&&!p)continue;
      o.won+=w;o.lost+=p;o.days++;sum+=w/(w+p);
    }
    if(o.days)o.rate=Math.round(sum/o.days*100);
    return o;
  }
  ER2.pres={MIN,DAY,pct,isDate,toDate,iso,addDays,monday,evKey,cancelled,announced,warned,each,tally,group,account,order,gdoDates,sheetState,teamResult,wins};
})();
