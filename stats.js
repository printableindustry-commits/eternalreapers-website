'use strict';
// Statistiques de présence (espace officiers). Un seul filtre en haut s'applique à tout l'écran.
const statsState={day:'all',date:'all',team:'p',sort:{k:'tot',dir:-1},q:'',full:false};

/* ---------- calculs partagés avec les publications Discord ---------- */
/** Dates ayant au moins une saisie (key : 'p' = GDO, 'v' = Veillée/Rite). */
function recordedDates(data,key){
  // Seulement les GdO / Rites déjà passés depuis la mise en ligne (26/11) : jamais une date future (saisie anticipée)
  const me=ER2.me||{}, from=me.warStart||'', to=me.today||'9999-12-31';
  const s=new Set();
  Object.values(data.presence).forEach(r=>Object.entries(r).forEach(([dt,e])=>{if(e[key]&&dt>=from&&dt<=to)s.add(dt)}));
  return [...s];
}
/** Présent / absent / non renseigné ; un ancien ou un joueur sans équipe ne compte que s'il a une saisie. */
function presenceTally(data,dates,key){
  const clan={oui:0,non:0,vide:0}, teams={};
  data.teams.forEach(t=>teams[t.t]={oui:0,total:0});
  dates.forEach(d=>data.members.forEach(m=>{
    const e=(data.presence[m.id]||{})[d]||{};
    if(!(m.a&&m.team)&&!e[key])return;
    const v=e[key]==='oui'?'oui':e[key]==='non'?'non':'vide';
    clan[v]++;
    const t=teams[e.t||m.team||m.lt];
    if(t){t.total++;if(v==='oui')t.oui++}
  }));
  return {clan,teams,total:clan.oui+clan.non+clan.vide,dates:dates.length};
}
/** Prochaine date de GDO ouverte (aujourd'hui compris), hors semaines masquées. */
function nextGdoDate(data,me){
  const start=me.today>me.warStart?me.today:me.warStart, [y,mo,d]=parts(start), day=new Date(y,mo-1,d);
  for(let i=0;i<90;i++,day.setDate(day.getDate()+1)){
    const monday=new Date(day.getFullYear(),day.getMonth(),day.getDate()-((day.getDay()+6)%7));
    const week=ymd(monday.getFullYear(),monday.getMonth(),monday.getDate());
    if([4,6].includes(day.getDay())&&!(data.settings.hiddenWeeks||[]).includes(week))return ymd(day.getFullYear(),day.getMonth(),day.getDate());
  }
  return null;
}

function statsView(root,data,me){
  const f=statsState, ms=data.members;
  const entry=(id,dt)=>(data.presence[id]||{})[dt]||{};
  const pct=(a,b)=>b?Math.round(a/b*100):0;
  const plural=(n,mot)=>`${n} ${mot}${n>1?'s':''}`;
  const gdoAll=recordedDates(data,'p'), riteAll=recordedDates(data,'v'), resAll=dateKeys(data.results);
  const allDates=[...new Set([...gdoAll,...riteAll,...resAll])].sort().reverse();
  if(f.date!=='all'&&!allDates.includes(f.date))f.date='all';

  const pill=(name,value,label,on)=>`<label class="pill"><input type="radio" name="${name}" value="${value}"${on?' checked':''}><span>${label}</span></label>`;
  root.innerHTML=`<div class="stats">
    <div class="filters" role="group" aria-label="Filtrer les statistiques">
      <div class="pills">${pill('sday','all','Tout',f.day==='all')}${pill('sday','4','Jeudis',f.day==='4')}${pill('sday','6','Samedis',f.day==='6')}</div>
      <select data-x="date" aria-label="Date"><option value="all">Toutes les dates saisies</option>${allDates.map(d=>`<option value="${d}"${d===f.date?' selected':''}>${fmt(d,true)}</option>`).join('')}</select>
    </div>
    <div class="kpis" data-x="kpis"></div>
    <div class="duo"><section class="card"><h3>Guerre des ombres</h3><div data-x="pg"></div></section><section class="card"><h3>Veillée / Rite</h3><div data-x="pr"></div></section></div>
    <section class="card"><div class="cardhead"><h3>Présence par équipe</h3><div class="pills small">${pill('steam','p','GDO',f.team==='p')}${pill('steam','v','Veillée/Rite',f.team==='v')}</div></div><div data-x="teams"></div></section>
    <section class="card"><div class="cardhead"><h3>Classement des présences</h3><input type="search" data-x="q" placeholder="Rechercher un joueur…" value="${esc(f.q)}" aria-label="Rechercher dans le classement"></div>
      <p class="hint" data-x="hint"></p><div class="tblwrap"><table class="grid rank" data-x="rank"></table></div><div class="more" data-x="more"></div></section>
    <div class="tip" data-x="tip" role="tooltip" hidden></div></div>`;
  const x=n=>$(`[data-x=${n}]`,root);
  const inScope=dt=>f.date!=='all'?dt===f.date:f.day==='all'||String(dayOf(dt))===f.day;

  const tally=(dates,key)=>presenceTally(data,dates,key);

  function donut(t,label){
    if(!t.total)return '<p class="nodata">Aucune présence saisie pour ce filtre.</p>';
    const parts_=[['Présent','✓',t.clan.oui,'yes'],['Absent','✗',t.clan.non,'no'],['Non renseigné','–',t.clan.vide,'none']];
    const R=70, C=2*Math.PI*R, GAP=3;
    let at=0;
    const arcs=parts_.filter(p=>p[2]).map(([l,,v,c])=>{
      const len=v/t.total*C, draw=Math.max(len-(v===t.total?0:GAP),1);
      const a=`<circle class="seg ${c}" cx="90" cy="90" r="${R}" stroke-dasharray="${draw} ${C-draw}" stroke-dashoffset="${-at}" tabindex="0" data-tip="${l} : ${v} (${pct(v,t.total)} %)"/>`;
      at+=len;return a;
    }).join('');
    return `<div class="donut"><svg viewBox="0 0 180 180" role="img" aria-label="${label} : ${pct(t.clan.oui,t.total)} % de présence">
      <g transform="rotate(-90 90 90)">${arcs}</g><text x="90" y="92" class="big">${pct(t.clan.oui,t.total)} %</text><text x="90" y="114" class="sub">de présence</text></svg>
      <ul class="keys">${parts_.map(([l,i,v,c])=>`<li><i class="${c}">${i}</i><span>${l}</span><b>${v}</b><small>${pct(v,t.total)} %</small></li>`).join('')}</ul></div>`;
  }

  function tile(label,value,detail,meter){
    return `<div class="tile"><span class="tl">${label}</span><strong>${value}</strong>${meter===undefined?'':`<div class="meter" aria-hidden="true"><i style="width:${meter}%"></i></div>`}<span class="td">${detail}</span></div>`;
  }

  function update(){
    const gdo=tally(gdoAll.filter(inScope),'p'), rite=tally(riteAll.filter(inScope),'v');
    let won=0,lost=0;
    resAll.filter(inScope).forEach(d=>Object.values(data.results[d]).forEach(r=>{if(r.r==='gagne')won++;else if(r.r==='perdu')lost++}));
    const next=nextGdoDate(data,me), squad=ms.filter(m=>m.a&&m.team);
    const said=v=>squad.filter(m=>(((data.avail[m.id]||{})[next]||{}).g||'')===v).length;
    x('kpis').innerHTML=
      tile('Présence GDO',gdo.total?pct(gdo.clan.oui,gdo.total)+' %':'—',gdo.total?`${plural(gdo.clan.oui,'présence')} sur ${gdo.total} · ${plural(gdo.dates,'date')}`:'Aucune saisie',gdo.total?pct(gdo.clan.oui,gdo.total):0)+
      tile('Présence Veillée / Rite',rite.total?pct(rite.clan.oui,rite.total)+' %':'—',rite.total?`${plural(rite.clan.oui,'présence')} sur ${rite.total} · ${plural(rite.dates,'date')}`:'Aucune saisie',rite.total?pct(rite.clan.oui,rite.total):0)+
      tile('Victoires',won+lost?pct(won,won+lost)+' %':'—',won+lost?`${plural(won,'victoire')} · ${plural(lost,'défaite')}`:'Aucun résultat noté',pct(won,won+lost))+
      (next?tile('Prochaine GDO',`${said('oui')} <em>/ ${squad.length}</em>`,`annoncés présents ${fmt(next)} · ${said('')} sans réponse`,pct(said('oui'),squad.length)):tile('Prochaine GDO','—','Aucune date ouverte'));
    x('pg').innerHTML=donut(gdo,'Guerre des ombres');
    x('pr').innerHTML=donut(rite,'Veillée ou Rite');

    const src=f.team==='p'?gdo:rite;
    x('teams').innerHTML=src.total?`<ul class="bars">${data.teams.map(({t})=>{
      const s=src.teams[t], p=pct(s.oui,s.total);
      return `<li tabindex="0" data-tip="Équipe ${esc(t)} : ${plural(s.oui,'présence')} sur ${s.total} (${p} %)"><span class="lab">Équipe ${esc(t)}</span><span class="track"><i style="width:${p}%"></i></span><b>${s.total?p+' %':'—'}</b><small>${s.oui}/${s.total}</small></li>`}).join('')}</ul>`
      :'<p class="nodata">Aucune présence saisie pour ce filtre.</p>';
    ranking();
  }

  function ranking(){
    const gd=gdoAll.filter(inScope), rd=riteAll.filter(inScope);
    const nThu=gd.filter(d=>dayOf(d)===4).length, nSat=gd.filter(d=>dayOf(d)===6).length, nR=rd.length, max=nThu+nSat+nR;
    const rows0=ms.map(m=>{
      let thu=0,sat=0;gd.forEach(d=>{if(entry(m.id,d).p==='oui')dayOf(d)===4?thu++:sat++});
      const r=rd.filter(d=>entry(m.id,d).v==='oui').length;
      return {m,n:m.n,t:m.team,thu,sat,rite:r,tot:thu+sat+r};
    }).filter(r=>r.m.a||r.tot);   // un ancien membre sans présence sur ce filtre n'a rien à faire dans le classement
    // Un compte = personnage principal + rerolls (champ « main ») : une ligne par compte (totaux additionnés), rerolls en dessous
    const byId=Object.fromEntries(rows0.map(r=>[r.m.id,r]));
    const kids={};
    rows0.forEach(r=>{const mm=r.m.main;if(mm&&byId[mm]&&!byId[mm].m.main)(kids[mm]=kids[mm]||[]).push(r)});
    const rows=rows0.filter(r=>!(r.m.main&&byId[r.m.main]&&!byId[r.m.main].m.main)).map(r=>{
      const ch=(kids[r.m.id]||[]).sort((a,b)=>b.tot-a.tot||byName(a,b));
      if(!ch.length)return r;
      const s=k=>r[k]+ch.reduce((x,c)=>x+c[k],0);
      return Object.assign({},r,{own:r,ch,thu:s('thu'),sat:s('sat'),rite:s('rite'),tot:s('tot')});
    });
    // Le rang suit le total (ex æquo au même rang), quel que soit le tri affiché
    const totals=rows.map(r=>r.tot).sort((a,b)=>b-a);
    rows.forEach(r=>r.rank=totals.indexOf(r.tot)+1);
    rows.sort((a,b)=>{
      const p=a[f.sort.k],q=b[f.sort.k], d=typeof p==='string'?p.localeCompare(q,'fr',{numeric:true}):p-q;
      return d*f.sort.dir||b.tot-a.tot||byName(a,b);
    });
    const q=norm(f.q), found=rows.filter(r=>!q||norm(r.n).includes(q)||(r.ch||[]).some(c=>norm(c.n).includes(q))), shown=f.full||q?found:found.slice(0,15);
    x('hint').textContent=`Sur ce filtre : ${nThu} GDO du jeudi, ${nSat} du samedi, ${nR} Veillée/Rite. Total = présences GDO + Veillée/Rite.`;
    // Rang et Total trient sur la même valeur : seul Total porte la flèche
    const th=(k,l,c)=>{const on=f.sort.k===k&&l!=='Rang';return `<th class="${c||''}" aria-sort="${on?(f.sort.dir>0?'ascending':'descending'):'none'}"><button type="button" data-s="${k}">${l}<i>${on?(f.sort.dir>0?'▲':'▼'):''}</i></button></th>`};
    // Ligne d'un compte (principal + rerolls additionnés) : le total seul, « / N » n'a de sens que pour un personnage
    const cell=(v,n,acc)=>`<td class="c num opt">${v?`<b>${v}</b>`:'<span class="muted">0</span>'}${acc?'':`<span class="muted"> / ${n}</span>`}</td>`;
    const who=r=>`<button type="button" class="st-lnk" data-fiche="${esc(r.m.id)}" title="Voir ses présences">${esc(r.n)}</button>`;
    const medal=r=>r.tot&&r.rank<=3?['🥇','🥈','🥉'][r.rank-1]:r.tot?r.rank:'–';
    x('rank').innerHTML=`<thead><tr>${th('tot','Rang','c')}${th('n','Joueur')}${th('t','Équipe','c opt')}${th('thu','Jeudi','c opt')}${th('sat','Samedi','c opt')}${th('rite','Rite','c opt')}${th('tot','Total')}</tr></thead>
      <tbody>${shown.map(r=>`<tr class="${r.m.a?'':'ex'}${r.ch?' acc':''}"><td class="c medal">${medal(r)}</td><td class="pl">${who(r)}${r.m.a?'':' <i>(ancien)</i>'}<small>${CLASSES[r.m.c]||''}${r.ch?` · ${r.ch.length} reroll${r.ch.length>1?'s':''}`:''}</small></td><td class="c opt">${esc(r.t||'—')}</td>
        ${cell(r.thu,nThu,r.ch)}${cell(r.sat,nSat,r.ch)}${cell(r.rite,nR,r.ch)}
        <td class="total"><span class="track" aria-hidden="true"><i style="width:${Math.min(100,pct(r.tot,max))}%"></i></span><b>${r.tot}</b></td></tr>${(r.ch?[r.own].concat(r.ch):[]).map((c,i)=>`<tr class="rr${c.m.a?'':' ex'}"><td></td><td class="pl"><span class="rr-n">${i?'↳ ':'• '}${who(c)}</span><small>${i?'reroll · ':'principal · '}${CLASSES[c.m.c]||''}</small></td><td class="c opt">${esc(c.t||'—')}</td>
        ${cell(c.thu,nThu)}${cell(c.sat,nSat)}${cell(c.rite,nR)}<td class="total"><b>${c.tot}</b></td></tr>`).join('')}`).join('')||'<tr><td colspan="7" class="nodata">Aucun joueur trouvé.</td></tr>'}</tbody>`;
    x('more').innerHTML=!q&&found.length>15?`<button type="button" class="btn" data-x="all">${f.full?'Réduire au top 15':`Afficher les ${found.length} joueurs`}</button>`:'';
  }

  root.addEventListener('change',e=>{
    if(e.target.name==='sday'){f.day=e.target.value;f.date='all';x('date').value='all'}
    else if(e.target.name==='steam')f.team=e.target.value;
    else if(e.target===x('date'))f.date=e.target.value;
    else return;
    update();
  });
  x('q').addEventListener('input',e=>{f.q=e.target.value;ranking()});
  root.addEventListener('click',e=>{
    const s=e.target.closest('button[data-s]'), fi=e.target.closest('[data-fiche]');
    if(fi)ER2.statsFiche(ER2.ctx,fi.dataset.fiche);
    else if(s){const k=s.dataset.s, i=$$('button[data-s]',root).indexOf(s);Object.assign(f.sort,f.sort.k===k?{dir:-f.sort.dir}:{k,dir:['n','t'].includes(k)?1:-1});ranking();$$('button[data-s]',root)[i].focus()}
    else if(e.target.closest('[data-x=all]')){f.full=!f.full;ranking()}
  });
  // Info-bulle au survol et au clavier
  const tip=x('tip');
  const show=(el,px,py)=>{tip.textContent=el.dataset.tip;tip.hidden=false;
    tip.style.left=Math.min(px+12,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=Math.max(py-tip.offsetHeight-10,8)+'px'};
  root.addEventListener('pointermove',e=>{const el=e.target.closest('[data-tip]');el?show(el,e.clientX,e.clientY):tip.hidden=true});
  root.addEventListener('pointerleave',()=>tip.hidden=true);
  root.addEventListener('focusin',e=>{const el=e.target.closest('[data-tip]');if(el){const r=el.getBoundingClientRect();show(el,r.left+r.width/2,r.top)}});
  root.addEventListener('focusout',()=>tip.hidden=true);
  update();
}

/* =====================================================================
   Écran 8 (lot L7) : Clan, Par joueur, Par compte. Le détail existant (statsView) reste dans la sous-vue « Détail ».
   Présence sur 8 semaines : toutes les clés de présence (p, v, eN), lues via ER2.slots ;
   taux = présents / présences saisies (présent + absent). Une semaine sans saisie vaut null (affichée « — »).
   ===================================================================== */
(()=>{
  const WEEKS=8, DAY=86400000;
  const toDate=s=>{const [y,m,d]=parts(s);return new Date(y,m-1,d)};
  const iso=d=>ymd(d.getFullYear(),d.getMonth(),d.getDate());
  const mondayOf=s=>{const d=toDate(s);d.setDate(d.getDate()-(d.getDay()+6)%7);return iso(d)};
  const addDays=(s,n)=>{const d=toDate(s);d.setDate(d.getDate()+n);return iso(d)};
  const pct=(a,b)=>b?Math.round(a/b*100):null;
  const presKeys=cell=>Object.entries(ER2.slots(cell)).filter(([k])=>k!=='g'&&k!=='r'); // présence : p, v, eN

  /**
   * Calculs de l'écran 8 sur la vue admin. today : AAAA-MM-JJ.
   * → {weeks:[{n,from,to,oui,tot,rate,cur}], avg:{oui,tot,rate}, from, to, players:[{m,oui,tot,rate}], accounts:[{m,chars,oui,tot,rate}], per:{id:{oui,tot}}}
   */
  function calc(data,today){
    const cur=mondayOf(today), from=addDays(cur,-7*(WEEKS-1)), to=addDays(cur,6);
    const weeks=[...Array(WEEKS)].map((_,i)=>{const f=addDays(from,7*i);return {n:'S'+(i+1),from:f,to:addDays(f,6),oui:0,tot:0,rate:null,cur:i===WEEKS-1}});
    const per={};
    for(const [id,dates] of Object.entries(data.presence||{})){
      for(const [dt,cell] of Object.entries(dates||{})){
        if(dt<from||dt>to||!/^\d{4}-\d{2}-\d{2}$/.test(dt))continue;
        const w=weeks[Math.floor(Math.round((toDate(dt)-toDate(from))/DAY)/7)];
        if(!w)continue;
        for(const [,v] of presKeys(cell)){
          if(v!=='oui'&&v!=='non')continue;
          const p=per[id]=per[id]||{oui:0,tot:0};
          w.tot++;p.tot++;if(v==='oui'){w.oui++;p.oui++}
        }
      }
    }
    weeks.forEach(w=>w.rate=pct(w.oui,w.tot));
    const avg=weeks.reduce((a,w)=>{a.oui+=w.oui;a.tot+=w.tot;return a},{oui:0,tot:0});
    avg.rate=pct(avg.oui,avg.tot);
    const order=(a,b)=>(b.rate??-1)-(a.rate??-1)||b.oui-a.oui||byName(a.m,b.m);
    const active=(data.members||[]).filter(m=>m.a);
    const players=active.map(m=>{const p=per[m.id]||{oui:0,tot:0};return {m,oui:p.oui,tot:p.tot,rate:pct(p.oui,p.tot)}}).sort(order);
    // Comptes : un joueur principal et ses rerolls (champ main), regroupés
    const ids=new Set(active.map(m=>m.id)), groups={};
    for(const m of active){const k=m.main&&ids.has(m.main)&&m.main!==m.id?m.main:m.id;(groups[k]=groups[k]||[]).push(m)}
    const accounts=Object.entries(groups).map(([k,chars])=>{
      const main=active.find(m=>m.id===k);
      chars.sort((a,b)=>(a.id===k?-1:b.id===k?1:byName(a,b)));
      const oui=chars.reduce((s,c)=>s+((per[c.id]||{}).oui||0),0), tot=chars.reduce((s,c)=>s+((per[c.id]||{}).tot||0),0);
      return {m:main,chars,oui,tot,rate:pct(oui,tot)};
    }).sort(order);
    return {weeks,avg,from,to,players,accounts,per};
  }
  ER2.statsCalc=calc;

  /* ---------- données complémentaires (libellés des événements créés, prochain événement) ---------- */
  let infoP=null, infoAt=0;
  ER2.statsInfo=fresh=>{
    if(fresh||!infoP||Date.now()-infoAt>60000){infoAt=Date.now();infoP=api('statsInfo').catch(()=>({events:{},next:null,labels:{}}))}
    return infoP;
  };

  /** Annonce effective (même règle que le serveur, §4.5) : {v, abs} */
  function announced(data,id,date,slot){
    const cell=((data.avail||{})[id]||{})[date]||{}, a=cell[slot]||'', tk=cell.tk||{}, ts=tk[slot]!==undefined?(+tk[slot]||0):(+cell.ts||0);
    let abs=null;
    for(const x of ((data.absences||{})[id]||[]))if(x&&x.from<=date&&date<=x.to&&(!abs||(+x.ts||0)>(+abs.ts||0)))abs=x;
    if(abs&&(a===''||ts<(+abs.ts||0)))return {v:'non',abs:true};
    return {v:a,abs:!!abs};
  }
  const ANN={oui:['Présent','ok'],non:['Absent','no'],pas_sur:['Pas sûr','neutral'],'':['Sans réponse','line']};

  /** Fiche d'un joueur : compteur, taux sur 8 semaines, dernières dates (annonce et présence réelle). */
  let opening=false;   // double clic : une seule fiche
  async function fiche(ctx,id){
    const data=ctx.data, m=ctx.get(id);if(!m||opening)return;
    const c=calc(data,ctx.me.today), p=c.per[id]||{oui:0,tot:0};
    const count={gdo:0,rite:0,other:0};
    for(const cell of Object.values((data.presence||{})[id]||{}))for(const [k,v] of presKeys(cell))if(v==='oui'){if(k==='p')count.gdo++;else if(k==='v')count.rite++;else count.other++}
    opening=true;
    const info=await ER2.statsInfo().finally(()=>{opening=false});
    const labels=(data.settings||{}).labels||{};
    const lab=k=>k==='g'?labels.g||'Guerre des ombres':k==='r'?labels.r||'Veillée / Rite':((info.events||{})[k]||{}).label||'Événement';
    // Dates passées (aujourd'hui compris) ayant une réponse ou une présence ; une ligne par événement
    const rows=[], A=(data.avail||{})[id]||{}, P=(data.presence||{})[id]||{};
    const dates=[...new Set([...Object.keys(A),...Object.keys(P)])].filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<=ctx.me.today).sort().reverse();
    for(const d of dates){
      const slots=new Set();
      for(const k of Object.keys(ER2.slots(A[d])))slots.add(k==='p'?'g':k==='v'?'r':k);
      for(const [k] of presKeys(P[d]))slots.add(k==='p'?'g':k==='v'?'r':k);
      for(const s of slots){const real=((P[d]||{})[s==='g'?'p':s==='r'?'v':s])||'';rows.push({d,s,ann:announced(data,id,d,s),real})}
      if(rows.length>=12)break;
    }
    const team=m.team?(((data.teams.find(t=>t.t===m.team)||{}).name||'')||'Équipe '+m.team):'Sans équipe';
    ui.sheet({title:m.n,html:`<div class="st-fiche" data-x="fiche">
      <p class="muted"><span class="ci-gap">${ER2.classIcon(m.c,{deco:1})}</span>${esc(CLASSES[m.c]||'')} · ${esc(team)}</p>
      <div class="st-fk">
        <div><span>Présence, 8 semaines</span><b>${p.tot?pct(p.oui,p.tot)+' %':'—'}</b><small>${p.oui} / ${p.tot} saisies</small></div>
        <div><span>Présences constatées</span><b data-x="fcount">${count.gdo+count.rite+count.other}</b><small>GdO ${count.gdo} · Rite ${count.rite}${count.other?' · Autres '+count.other:''}</small></div>
      </div>
      <h3>Dernières dates</h3>
      ${rows.length?`<table class="st-ft"><thead><tr><th>Date</th><th>Événement</th><th>Annoncé</th><th>Réel</th></tr></thead><tbody>${rows.map(r=>{
        const a=ANN[r.ann.v]||ANN[''];
        return `<tr><td>${esc(ui.fmtDay(r.d))}</td><td>${esc(lab(r.s))}</td><td>${ui.badge(a[0]+(r.ann.abs&&r.ann.v==='non'?' (déclaré)':''),a[1])}</td><td>${r.real==='oui'?ui.badge('Présent','ok'):r.real==='non'?ui.badge('Absent','no'):'<span class="muted">—</span>'}</td></tr>`}).join('')}</tbody></table>`
        :'<p class="muted">Aucune réponse ni présence enregistrée.</p>'}
    </div>`});
  }
  ER2.statsFiche=fiche;

  const fmtN=n=>ER2.pts?ER2.pts.num(n):String(n);
  const rateTxt=r=>r===null||r===undefined?'—':r+' %';
  /** Lignes « joueur + barre + % » (tableau : une ligne cliquable par joueur ou compte). */
  const barRows=(list,opts)=>list.map(x=>`<tr data-id="${esc(x.m.id)}" tabindex="0" title="${esc(x.m.n)} : ${x.oui} présent${x.oui>1?'s':''} sur ${x.tot} saisie${x.tot>1?'s':''}">
      <th scope="row"><span class="pn">${esc(x.m.n)}</span>${opts&&opts.sub?opts.sub(x):''}</th>
      <td class="trk"><span class="st-track"><i style="width:${x.rate||0}%"></i></span></td><td class="pc">${rateTxt(x.rate)}</td></tr>`).join('');
  const onRow=(root,ctx)=>{
    root.addEventListener('click',e=>{const tr=e.target.closest('tr[data-id]');if(tr&&!e.target.closest('button'))fiche(ctx,tr.dataset.id)});
    root.addEventListener('keydown',e=>{const tr=e.target.closest('tr[data-id]');if(tr&&(e.key==='Enter'||e.key===' ')){e.preventDefault();fiche(ctx,tr.dataset.id)}});
  };

  /* ---------- Clan ---------- */
  let showAll=false, showHist=false;
  function clanView(root,ctx){
    const data=ctx.data, c=calc(data,ctx.me.today), P=ER2.pts;
    const pts=P.sort(data.points), last=P.last(pts);
    const ranked=c.players.filter(x=>x.tot);
    const shown=showAll?ranked:ranked.slice(0,10);
    const wTip=w=>`Semaine du ${ui.fmtDay(w.from)} : ${w.rate===null?'aucune saisie':w.rate+' % ('+w.oui+' / '+w.tot+')'}`;
    const hist=showHist?pts.slice().reverse():pts.slice(-5).reverse();
    const when=last?'Relevé du '+ui.fmtDay(last.d,{year:true}):'Aucun relevé';
    root.innerHTML=`<div class="st8 st-clan">
      <div class="st-kpis">
        <div class="kpi" data-x="kIm" title="${esc(when)}"><span class="kl"><span class="l-long">Points Immortel (dernier relevé)</span><span class="l-short">Points Immortel</span></span><span class="kv">${last?esc(fmtN(last.im)):'—'}</span><button type="button" class="btn small kpi-edit" data-x="addPts" data-focus="im" aria-label="Saisir les points Immortel">Saisir</button></div>
        <div class="kpi ombre" data-x="kOm" title="${esc(when)}"><span class="kl"><span class="l-long">Points Ombre (dernier relevé)</span><span class="l-short">Points Ombre</span></span><span class="kv">${last?esc(fmtN(last.om)):'—'}</span><button type="button" class="btn small kpi-edit" data-x="addPts" data-focus="om" aria-label="Saisir les points Ombre">Saisir</button></div>
        <div class="kpi cream only-desktop" data-x="kAvg"><span class="kl">Présence moyenne, 8 dernières semaines</span><span class="kv">${rateTxt(c.avg.rate)}</span></div>
      </div>
      <div class="st-duo">
        <section class="card st-weeks">
          <div class="st-ch"><h2 class="ct">Présence par semaine</h2><span class="st-avg only-mobile">Moy. ${rateTxt(c.avg.rate)}</span></div>
          <div class="wchart" role="img" aria-label="Présence par semaine sur 8 semaines, moyenne ${rateTxt(c.avg.rate)}">
            <div class="wplot">
              <span class="gl" style="bottom:100%"><em>100 %</em></span><span class="gl" style="bottom:50%"><em>50 %</em></span><span class="gl" style="bottom:0"><em>0</em></span>
              <div class="wbars" data-x="weeks">${c.weeks.map(w=>`<div class="wcol${w.cur?' cur':''}${w.rate===null?' wk-none':''}" data-week="${w.from}" title="${esc(wTip(w))}"><i style="height:${w.rate||0}%"></i>${w.rate===null?'<span class="wnone">—</span>':''}<span class="wv">${rateTxt(w.rate)}</span></div>`).join('')}</div>
            </div>
            <div class="wx">${c.weeks.map(w=>`<b class="${w.cur?'cur':''}">${w.n}</b>`).join('')}</div>
          </div>
        </section>
        <section class="card st-players">
          <h2 class="ct">Présence par joueur</h2>
          <table class="st-pb" data-x="rank"><tbody>${ranked.length?barRows(shown):'<tr class="none"><td colspan="3" class="nodata">Aucune présence saisie sur les 8 dernières semaines.</td></tr>'}</tbody></table>
          ${ranked.length>10?`<button type="button" class="btn small st-more" data-x="seeAll">${showAll?'Voir le top 10':'Voir tout ('+ranked.length+')'}</button>`:''}
          <p class="st-note">Vue « Par compte » : un joueur et ses reroll regroupés.</p>
        </section>
      </div>
      <section class="card st-pts">
        <div class="st-ch"><h2 class="ct">Relevés de points</h2><button type="button" class="btn main" data-x="addPts">Saisir un relevé</button></div>
        ${pts.length?`<div class="tblwrap"><table class="st-ptab" data-x="ptsHist"><thead><tr><th>Date</th><th class="num">Immortel</th><th class="num">Ombre</th><th class="opt">Saisi par</th><th class="act"><span class="sr">Supprimer</span></th></tr></thead>
          <tbody>${hist.map(p=>`<tr data-pid="${esc(p.id)}"><td><span class="l-long">${esc(ui.fmtDay(p.d,{year:true}))}</span><span class="l-short">${esc(ui.fmtDay(p.d))}</span></td><td class="num im">${esc(fmtN(p.im))}</td><td class="num om">${esc(fmtN(p.om))}</td><td class="opt muted">${esc(p.by||'')}</td><td class="act"><button type="button" class="btn small danger xb" data-x="pdel" data-id="${esc(p.id)}" aria-label="Supprimer le relevé du ${esc(p.d)}">✕</button></td></tr>`).join('')}</tbody></table></div>
          ${pts.length>5?`<button type="button" class="btn small st-more" data-x="allHist">${showHist?'Voir les 5 derniers':'Tout l\'historique ('+pts.length+')'}</button>`:''}`
          :'<p class="muted">Aucun relevé. Saisis les points Immortel et Ombre après chaque relevé en jeu.</p>'}
      </section></div>`;
    root.addEventListener('click',async e=>{
      const b=e.target.closest('button[data-x]');if(!b)return;
      if(b.dataset.x==='seeAll'){showAll=!showAll;return ctx.render()}
      if(b.dataset.x==='allHist'){showHist=!showHist;return ctx.render()}
      if(b.dataset.x==='addPts'){
        // Pré-rempli avec le dernier relevé : on ne change que la valeur qui a bougé (ex. les points Ombre)
        const ok=await P.sheet({title:'Saisir un relevé',sub:'Points de notre clan au dernier relevé en jeu.',im:last?last.im:undefined,om:last?last.om:undefined,focus:b.dataset.focus,submit:v=>P.write('addPoints',v,j=>{ctx.data=j})});
        if(ok){ui.toast('Relevé enregistré');ctx.render()}
        return;
      }
      if(b.dataset.x==='pdel'){
        const p=pts.find(x=>x.id===b.dataset.id);
        if(!p||!await ui.confirm(`Supprimer le relevé du ${ui.fmtDay(p.d,{year:true})} (Immortel ${fmtN(p.im)}, Ombre ${fmtN(p.om)}) ?`,{title:'Supprimer un relevé',ok:'Supprimer',danger:true}))return;
        const w=await P.write('deletePoints',{id:p.id},j=>{ctx.data=j});
        if(w===true){ui.toast('Relevé supprimé');ctx.render()}else ui.toast(w,'err');
      }
    });
    onRow(root,ctx);
  }

  /* ---------- Par joueur ---------- */
  let pq='';
  function playerView(root,ctx){
    const data=ctx.data, c=calc(data,ctx.me.today);
    const teamName=t=>t?((data.teams.find(x=>x.t===t)||{}).name||t):'—';
    root.innerHTML=`<div class="st8 st-player"><section class="card">
      <div class="st-ch"><h2 class="ct">Classement sur 8 semaines</h2><input type="search" data-x="pq" placeholder="Rechercher un joueur…" aria-label="Rechercher un joueur" value="${esc(pq)}"></div>
      <p class="hint">Du ${esc(ui.fmtDay(c.from))} au ${esc(ui.fmtDay(c.to))} · taux = présences constatées sur présences saisies. Touche un joueur pour voir sa fiche.</p>
      <div class="tblwrap"><table class="st-rk" data-x="players"><thead><tr><th class="c">#</th><th>Joueur</th><th class="opt">Classe</th><th class="opt">Groupe</th><th class="num">Présent</th><th class="num opt">Saisies</th><th class="trkh">Taux</th></tr></thead><tbody></tbody></table></div>
    </section></div>`;
    const body=$('[data-x=players] tbody',root);
    const draw=()=>{
      const q=norm(pq), list=c.players.filter(x=>!q||norm(x.m.n).includes(q));
      let rank=0,prev=null;
      body.innerHTML=list.map((x,i)=>{const key=x.rate+'|'+x.oui;if(key!==prev){rank=i+1;prev=key}
        return `<tr data-id="${esc(x.m.id)}" tabindex="0"><td class="c muted">${x.tot?rank:'–'}</td><th scope="row"><span class="ci-nm">${ER2.classIcon(x.m.c)}<span class="pn">${esc(x.m.n)}</span></span></th><td class="opt muted">${esc(CLASSES[x.m.c]||'')}</td><td class="opt muted">${esc(teamName(x.m.team))}</td><td class="num">${x.oui}</td><td class="num opt muted">${x.tot}</td><td class="trk"><span class="st-track"><i style="width:${x.rate||0}%"></i></span><b>${rateTxt(x.rate)}</b></td></tr>`}).join('')
        ||'<tr><td colspan="7" class="nodata">Aucun joueur trouvé.</td></tr>';
    };
    draw();
    $('[data-x=pq]',root).addEventListener('input',e=>{pq=e.target.value;draw()});
    onRow(root,ctx);
  }

  /* ---------- Par compte ---------- */
  function accountView(root,ctx){
    const c=calc(ctx.data,ctx.me.today);
    const multi=c.accounts.filter(a=>a.chars.length>1).length;
    const list=c.accounts.filter(a=>a.chars.length>1);   // seulement les membres qui ont des rerolls (les autres sont dans Détail)
    const sub=a=>a.chars.length>1?`<small class="st-rr">+ ${a.chars.length-1} reroll : ${a.chars.slice(1).map(x=>esc(x.n)).join(', ')}</small>`:'';
    root.innerHTML=`<div class="st8 st-account"><section class="card">
      <h2 class="ct">Présence par compte</h2>
      <p class="hint">Un joueur et ses rerolls sont regroupés (champ « Reroll de » de la fiche membre). ${multi?`${multi} compte${multi>1?'s':''} avec des rerolls.`:'Aucun reroll déclaré pour l\'instant.'}</p>
      ${list.length?`<table class="st-pb st-acc" data-x="accounts"><tbody>${barRows(list,{sub})}</tbody></table>`:'<p class="nodata">Aucun membre n’a de reroll déclaré.</p>'}
    </section></div>`;
    onRow(root,ctx);
  }

  if(ER2.page==='officiers'){
    ER2.subs.register('stats','clan',{label:'Clan',order:10,render:clanView});
    ER2.subs.register('stats','player',{label:'Par joueur',short:'Joueur',order:20,render:playerView});
    ER2.subs.register('stats','account',{label:'Par compte',short:'Compte',order:30,render:accountView});
  }
})();
