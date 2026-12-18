'use strict';
// Suivi des guerres : partagé entre la page chef de guerre (ses équipes) et la page officiers (toutes).
// Officiers (lot L4) : les événements créés (Guerre des tours, Veillée des lames, Autre…) d'une date se choisissent
// au-dessus du tableau ; leurs réponses, présences, résultats et notes utilisent la clé de l'événement (eN).
function warView(root,me){
  const START=me.warStart, rite=me.settings.riteDays, officer=me.user.role==='admin';
  const isRite=dt=>me.settings.riteOn!==false&&rite.includes(dayOf(dt))&&!(me.settings.noRite||[]).includes(dt);
  const isWarDay=dt=>dt>=START&&([4,6].includes(dayOf(dt))||isRite(dt));
  let sel=null,y,m,data=null,dates=new Set(),filter='',request=0,evKey='';
  // Événements créés par date (officiers seulement) : {date: [{key,label,time,cancelled}]}
  const created={};
  const isDay=dt=>isWarDay(dt)||!!created[dt];
  const AV={oui:'✓',non:'✗',pas_sur:'?'};
  const yesNo=v=>[['','—'],['oui','Oui'],['non','Non']].map(([o,l])=>`<option value="${o}"${o===v?' selected':''}>${l}</option>`).join('');

  root.innerHTML=`<div class="warpick" data-x="pick" role="group" aria-label="Événement du jour" hidden></div>
    <div class="warhead"><div class="when" data-x="when"></div><div class="sum" data-x="sum"></div></div>
    <div class="wartop${officer?'':' two'}">
      <div class="card"><div class="calhead"><button type="button" data-x="prev" aria-label="Mois précédent">‹</button><span data-x="title"></span><button type="button" data-x="next" aria-label="Mois suivant">›</button></div><div class="calgrid" data-x="cal"></div></div>
      <div class="card"><h3>Résultats</h3><div class="tblwrap"><table class="grid"><thead><tr><th data-x="resHead">Équipe</th><th>Chef</th><th class="c">Résultat</th></tr></thead><tbody data-x="res"></tbody></table></div></div>
      ${officer?`<div class="card warnotes"><label for="wClan">Clan affronté</label><input id="wClan" data-n="clan" maxlength="60" placeholder="Nom du clan adverse" autocomplete="off">
        <label for="wNote">Commentaire</label><textarea id="wNote" data-n="note" maxlength="2000" placeholder="Notes sur cette guerre…"></textarea></div>`:''}
    </div>
    <div class="toolbar"><select data-x="filter" aria-label="Filtrer par équipe"${officer?'':' hidden'}></select><span class="muted">Annoncé = réponse du joueur · Présent = ce que tu constates</span></div>
    <div class="tblwrap"><table class="grid wartable" data-x="tbl"></table></div>`;
  const x=n=>$(`[data-x=${n}]`,root);
  const other=()=>!!(data&&data.other);
  /** Lignes du tableau des résultats : batailles (GdO en 25 contre 25), sinon équipes ou parties. */
  const resList=()=>data.battles||data.teams;

  function drawCal(){
    x('title').textContent=MOIS[m]+' '+y;
    x('prev').disabled=ymd(y,m,1)<=START.slice(0,8)+'01';
    const off=(new Date(y,m,1).getDay()+6)%7, nb=new Date(y,m+1,0).getDate();
    let h=['L','M','M','J','V','S','D'].map(d=>`<div class="dow">${d}</div>`).join('')+'<div></div>'.repeat(off);
    for(let d=1;d<=nb;d++){
      const dt=ymd(y,m,d);
      h+=isDay(dt)||dates.has(dt)?`<button type="button" class="${dt===sel?'sel':''}${dates.has(dt)?' has':''}${created[dt]&&!isWarDay(dt)?' ev':''}" data-date="${dt}">${d}</button>`:`<div>${d}</div>`;
    }
    x('cal').innerHTML=h;
  }
  /** Choix de l'événement du jour : guerre ou Rite récurrents de la date, puis les événements créés. */
  function drawPick(){
    const list=created[sel]||[];
    const box=x('pick');
    box.hidden=!list.length;
    if(!list.length){box.innerHTML='';return}
    const base=[];
    if(isWarDay(sel))base.push({key:'',label:[[4,6].includes(dayOf(sel))?'Guerre des ombres':'',isRite(sel)?'Rite':''].filter(Boolean).join(' et ')});
    box.innerHTML=base.concat(list).map(e=>`<button type="button" data-ev="${esc(e.key)}" class="${e.key===evKey?'on':''}" aria-pressed="${e.key===evKey}">${esc(e.label)}${e.time?' · '+esc(e.time):''}${e.cancelled?' (annulé)':''}</button>`).join('');
  }
  function sum(){
    const rows=data.rows.filter(r=>!filter||r.team===filter), cur=rows.filter(r=>!r.ex);
    const n=(k,v)=>rows.filter(r=>r[k]===v).length;
    const bits=[];
    if(other())bits.push(`${esc(data.label)} : <b>${n('ae','oui')}</b> annoncés, <b>${n('pe','oui')}</b>/${cur.length} présents`);
    if(data.gdo)bits.push(`GDO : <b>${n('ag','oui')}</b> annoncés, <b>${n('p','oui')}</b>/${cur.length} présents`);
    if(data.rite)bits.push(`Rite : <b>${n('ar','oui')}</b> annoncés, <b>${n('v','oui')}</b>/${cur.length} présents`);
    bits.push(`${data.battles?'Batailles gagnées':'Victoires'} <b>${resList().filter(t=>t.res==='gagne').length}</b> · ${data.battles?'perdues':'Défaites'} <b>${resList().filter(t=>t.res==='perdu').length}</b>`);
    x('sum').innerHTML=bits.join(' &nbsp;|&nbsp; ');
  }
  function drawRows(){
    const order=data.teams.map(t=>t.t), pos=t=>{const i=order.indexOf(t);return i<0?order.length:i};
    const rows=data.rows.filter(r=>!filter||r.team===filter).sort((a,b)=>pos(a.team)-pos(b.team)||b.lead-a.lead||byName(a,b));
    const e=other(), g=!e&&(data.gdo||rows.some(r=>r.p||r.ag)), v=!e&&(data.rite||rows.some(r=>r.v||r.ar));
    const av=a=>`<td class="c"><span class="av ${a||'none'}" title="${a==='oui'?'Présent':a==='non'?'Absent':a==='pas_sur'?'Pas sûr':'Pas de réponse'}">${AV[a]||'—'}</span></td>`;
    const pr=(r,k,label)=>`<td class="c"><select data-k="${k}" class="${r[k]}" aria-label="${label} ${esc(r.n)}">${yesNo(r[k])}</select></td>`;
    x('tbl').classList.toggle('one-team',!e&&new Set(rows.map(r=>r.team)).size<=1);
    x('tbl').innerHTML=`<thead><tr><th class="tm">${e?'Partie':'Équipe'}</th><th>Joueur</th><th class="cls">Classe</th>${e?'<th class="c">Annoncé</th><th class="c">Présent</th>':''}${g?'<th class="c">GDO annoncé</th><th class="c">Présent GDO</th>':''}${v?'<th class="c">Rite annoncé</th><th class="c">Présent Rite</th>':''}</tr></thead>
      <tbody>${rows.map(r=>`<tr class="${r.lead?'leader':''}${r.ex?' ex':''}" data-id="${esc(r.id)}"><td class="tm">${esc(r.team||'—')}</td><td class="pl">${esc(r.n)}${r.lead?' ♛':''}${r.ex?' <i>(ancien)</i>':''}</td><td class="cls">${esc(CLASSES[r.c]||'')}</td>
        ${e?av(r.ae)+pr(r,'pe','Présent'):''}${g?av(r.ag)+pr(r,'p','Présent GDO'):''}${v?av(r.ar)+pr(r,'v','Présent Rite'):''}</tr>`).join('')||'<tr><td colspan="7" class="muted">Aucun joueur.</td></tr>'}</tbody>`;
    ER2.tblMore();   // tableau rempli après l'affichage de la page : fondu « il reste des colonnes » recalculé
  }
  function draw(){
    x('when').textContent=fmt(sel,true)+(other()?' · '+data.label:'');
    x('resHead').textContent=data.battles?'Bataille':other()?'Partie':'Équipe';
    x('res').innerHTML=resList().map(t=>`<tr data-team="${esc(t.t)}"><td class="tm">${esc(data.battles?t.t.slice(1):t.t)}</td><td class="pl">${esc(t.chef||'—')}</td><td class="c">
      <select class="${t.res==='gagne'?'oui':t.res==='perdu'?'non':''}" aria-label="Résultat ${esc(t.label||t.t)}">${[['','—'],['gagne','Gagné'],['perdu','Perdu']].map(([o,l])=>`<option value="${o}"${o===t.res?' selected':''}>${l}</option>`).join('')}</select></td></tr>`).join('');
    x('filter').innerHTML=`<option value="">${other()?'Toutes les parties':'Toutes les équipes'}</option>`+data.teams.map(t=>`<option value="${esc(t.t)}"${t.t===filter?' selected':''}>${other()?'Partie':'Équipe'} ${esc(t.t)}</option>`).join('');
    if(officer){$('#wClan',root).value=data.note.clan||'';$('#wNote',root).value=data.note.note||''}
    drawRows();sum();
  }
  /** Charge une date (guerre ou Rite récurrents) ou, avec key, un événement créé de cette date. */
  async function load(date,key){
    flush();
    if(date!==sel||key!==undefined){evKey=key||'';filter=''}
    sel=date;drawCal();drawPick();
    // Une date sans guerre ni Rite mais avec des événements créés : on ouvre le premier
    if(!evKey&&!isWarDay(date)&&created[date]&&created[date].length){evKey=created[date][0].key;drawPick()}
    const mine=++request;
    // Pendant le chargement, rien n'est modifiable : une saisie ne peut pas partir sur la mauvaise date
    root.inert=false;
    $$('.wartop>.card:not(:first-child),[data-x=tbl]',root).forEach(el=>el.inert=true);
    try{
      const j=await api('war',evKey?{event:evKey}:{date});
      if(mine!==request)return;
      data=j;data.note=Array.isArray(j.note)?{}:j.note;
      if(!j.other)dates=new Set(j.dates);
      $$('[inert]',root).forEach(el=>el.inert=false);
      drawCal();draw();
    }catch(e){if(mine===request)setStatus('⚠ '+e.message,'err')}
  }
  /** Paramètres d'une saisie : événement créé (event) ou date. */
  const target=()=>other()?{event:data.event}:{date:data.date};

  // Clan et commentaire : enregistrés pendant la frappe, avec la date (ou l'événement) figés au moment de la saisie
  const pending={};
  function queue(el){
    const tgt=target(),k=el.dataset.n,v=el.value,key=(tgt.event||tgt.date)+k;
    if(data)data.note[k]=v;
    if(pending[key])clearTimeout(pending[key].t);
    const send=()=>{delete pending[key];save('setNote',Object.assign({},tgt,{[k]:v}),{keepalive:true})};
    pending[key]={t:setTimeout(send,800),send};
  }
  function flush(){Object.values(pending).forEach(p=>{clearTimeout(p.t);p.send()})}
  $$('[data-n]',root).forEach(el=>{el.addEventListener('input',()=>queue(el));el.addEventListener('change',flush)});
  addEventListener('pagehide',flush);

  x('cal').addEventListener('click',e=>{const b=e.target.closest('button[data-date]');if(b)load(b.dataset.date,'')});
  x('pick').addEventListener('click',e=>{const b=e.target.closest('button[data-ev]');if(b&&b.dataset.ev!==evKey)load(sel,b.dataset.ev)});
  x('prev').onclick=()=>{if(--m<0){m=11;y--}drawCal()};
  x('next').onclick=()=>{if(++m>11){m=0;y++}drawCal()};
  x('filter').onchange=e=>{filter=e.target.value;drawRows();sum()};
  x('res').addEventListener('change',async e=>{
    const tr=e.target.closest('tr'), t=resList().find(a=>a.t===tr.dataset.team), res=e.target.value;
    const body=other()?{event:data.event,part:t.t,team:t.t,result:res}:{date:data.date,team:t.t,result:res};
    if(await save('setResult',body)){t.res=res;if(res&&!other())dates.add(data.date);drawCal()}
    draw();
  });
  x('tbl').addEventListener('change',async e=>{
    const tr=e.target.closest('tr[data-id]');if(!tr)return;
    const r=data.rows.find(a=>a.id===tr.dataset.id), k=e.target.dataset.k, v=e.target.value;
    e.target.className=v;
    const body=other()?{id:r.id,event:data.event,v}:{id:r.id,date:data.date,k,v};
    if(await save('setPresence',body)){r[k]=v;if(v&&!other()){dates.add(data.date);drawCal()}}
    else{e.target.value=r[k];e.target.className=r[k]}
    sum();
  });

  // Date affichée à l'ouverture : la dernière guerre jusqu'à aujourd'hui, sinon la prochaine
  const [ty,tm,td]=parts(me.today<START?START:me.today);
  const d=new Date(ty,tm-1,td);
  for(let i=0;i<14&&!isWarDay(ymd(d.getFullYear(),d.getMonth(),d.getDate()));i++)d.setDate(d.getDate()-1);
  let first=ymd(d.getFullYear(),d.getMonth(),d.getDate());
  if(!isWarDay(first)){first=START}
  [y,m]=[parts(first)[0],parts(first)[1]-1];
  load(first);

  // Officiers : événements créés (de la mise en service jusqu'à 90 jours), pour le calendrier et le choix du jour
  if(officer){
    const day=n=>{const t=new Date();t.setDate(t.getDate()+n);return ymd(t.getFullYear(),t.getMonth(),t.getDate())};
    const from=day(-300)<START?START:day(-300);
    api('eventsAdmin',{from,to:day(90)}).then(j=>{
      for(const e of j.events||[])if(e.created)(created[e.date]=created[e.date]||[]).push({key:e.key,label:e.label,time:e.time,cancelled:e.cancelled});
      drawCal();drawPick();
    }).catch(()=>{});
  }
}
