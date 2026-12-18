'use strict';
// Publication Discord : modèles de message dans lesquels les chiffres du clan se remplissent seuls.
const PUB_DEFAULTS=[
  {name:'Bilan de GDO',text:'⚔️ **Bilan GDO – {periode}**\nAdversaire : {adversaire}\n\n🏆 Victoires : {victoires} · Défaites : {defaites}\n✅ Présence : {presence_gdo}\n\n📅 Prochaine GDO {prochaine_gdo} : pensez à répondre !'},
  {name:'Rappel des disponibilités',text:'📣 **Prochaine GDO : {prochaine_gdo}**\n{reponses}\n\nRépondez sur votre page : {lien}'}
];
// [variable, libellé, bloc ajouté au message, cite des joueurs]
const PUB_METRICS=[
  ['Guerre',[
    ['periode','Période','🗓️ {periode}'],
    ['adversaire','Clan affronté','Adversaire : {adversaire}'],
    ['victoires','Victoires','🏆 Victoires : {victoires}'],
    ['defaites','Défaites','❌ Défaites : {defaites}'],
    ['resultats','Résultats par équipe ou bataille','📋 **Résultats**\n{resultats}'],
    ['commentaire','Commentaire des officiers','📝 {commentaire}']]],
  ['Présence',[
    ['presence_gdo','Présence GDO','✅ Présence GDO : {presence_gdo}'],
    ['presence_rite','Présence Veillée / Rite','🕯️ Présence Veillée / Rite : {presence_rite}'],
    ['equipes_gdo','Présence GDO par équipe','👥 **Présence GDO par équipe**\n{equipes_gdo}'],
    ['equipes_rite','Présence Rite par équipe','👥 **Présence Veillée / Rite par équipe**\n{equipes_rite}']]],
  ['Prochaine GDO',[
    ['prochaine_gdo','Date','📅 Prochaine GDO : {prochaine_gdo}'],
    ['reponses','Réponses reçues','📊 {reponses}'],
    ['lien','Lien de la page membre','🔗 {lien}']]],
  ['Joueurs',[
    ['top3','Top 3 des présences','👑 **Les plus assidus**\n{top3}',true],
    ['top10','Top 10 des présences','👑 **Top 10 des présences**\n{top10}',true],
    ['absents','Absents en GDO','🚫 Absents : {absents}',true],
    ['sans_reponse','Sans réponse (prochaine GDO)','⏳ Sans réponse : {sans_reponse}',true]]],
  // Lot L7 : points du dernier relevé et lien membres du prochain événement (garder « Joueurs » en 4e position)
  ['Points',[
    ['points_immortel','Points Immortel (dernier relevé)','🔶 Points Immortel : {points_immortel}'],
    ['points_ombre','Points Ombre (dernier relevé)','🔷 Points Ombre : {points_ombre}']]],
  ['Prochain événement',[
    ['lien_prochain','Lien membres du prochain événement','🔗 {lien_prochain}']]]
];
const pubState={index:0,period:'last',draft:null,recap:false,recapDate:''}; // conservé quand on change d'onglet ; recap : modèle automatique « Récap de la GdO » (recap.js)

function publicationView(root,data,me,apply){
  const f=pubState;
  let settings=data.settings;
  // Prochain événement et son lien membres (statsInfo, chargé en arrière-plan)
  let info=null;
  if(ER2.statsInfo)ER2.statsInfo().then(i=>{info=i;if(root.isConnected&&root.querySelector('.publi'))update()});
  const copyOf=list=>list.map(m=>({name:m.name,text:m.text}));
  const saved=()=>copyOf(settings.publications&&settings.publications.length?settings.publications:PUB_DEFAULTS);
  const models=()=>f.draft||saved();
  const current=()=>{const l=models();f.index=Math.min(f.index,l.length-1);return l[f.index]};
  const change=fn=>{const l=copyOf(models());fn(l);f.draft=JSON.stringify(l)===JSON.stringify(saved())?null:l};

  const monday=dt=>{const [y,m,d]=parts(dt),x=new Date(y,m-1,d);x.setDate(x.getDate()-(x.getDay()+6)%7);return ymd(x.getFullYear(),x.getMonth(),x.getDate())};
  const addDays=(dt,n)=>{const [y,m,d]=parts(dt),x=new Date(y,m-1,d+n);return ymd(x.getFullYear(),x.getMonth(),x.getDate())};
  const gdo=recordedDates(data,'p'), rite=recordedDates(data,'v'), results=dateKeys(data.results);
  const all=[...new Set([...gdo,...rite,...results,...dateKeys(data.notes)])].sort();
  // Dernière GDO saisie jusqu'à aujourd'hui ; à défaut, la plus récente saisie
  const lastGdo=()=>{const l=[...new Set([...gdo,...results])].filter(d=>[4,6].includes(dayOf(d))).sort();return l.filter(d=>d<=me.today).pop()||l.pop()};
  if(!['last','week','lastweek','all'].includes(f.period)&&!all.includes(f.period))f.period='last';

  /** Dates de la période choisie et son intitulé. */
  function period(){
    if(f.period==='all')return {dates:all,label:all.length?'depuis le '+fmt(all[0]).replace(/^\S+ /,''):'—'};
    if(f.period==='week'||f.period==='lastweek'){
      const from=addDays(monday(me.today),f.period==='week'?0:-7), to=addDays(from,6);
      const [,m1,d1]=parts(from),[,m2,d2]=parts(to);
      return {dates:all.filter(d=>d>=from&&d<=to),label:`semaine du ${d1}${m1!==m2?' '+MOIS[m1-1]:''} au ${d2} ${MOIS[m2-1]}`};
    }
    const date=f.period==='last'?lastGdo():f.period;
    return {dates:date?[date]:[],label:date?fmt(date):'—'};
  }
  // Un pseudo ne doit pas déclencher de mise en forme Discord
  const who=n=>n.replace(/([*_~|`\\])/g,'\\$1');

  function values(){
    const {dates,label}=period(), inP=list=>list.filter(d=>dates.includes(d));
    const g=presenceTally(data,inP(gdo),'p'), r=presenceTally(data,inP(rite),'v');
    const rate=t=>t.total?`${Math.round(t.clan.oui/t.total*100)} % (${t.clan.oui}/${t.total})`:'—';   // sur les présences notées (presence.js)
    const byTeam=t=>data.teams.map(({t:id})=>[id,t.teams[id]]).filter(([,s])=>s.total).map(([id,s])=>`Équipe ${id} : ${Math.round(s.oui/s.total*100)} % (${s.oui}/${s.total})`).join('\n')||'—';
    const resDates=inP(results);
    let won=0,lost=0;
    const perTeam={};
    resDates.forEach(d=>Object.entries(data.results[d]).forEach(([t,x])=>{
      const s=perTeam[t]=perTeam[t]||{v:0,d:0,last:''};
      if(x.r==='gagne'){won++;s.v++}else if(x.r==='perdu'){lost++;s.d++}
      s.last=x.r;
    }));
    // 25 contre 25 : une ligne par bataille, et l'issue de la guerre si la période n'en compte qu'une
    const rd=resDates.length===1?ER2.round(data,resDates[0]):null;
    const codes=data.teams.map(({t})=>({t,l:'Équipe '+t})).concat(['8','4','2','1'].map(b=>({t:'B'+b,l:'Bataille '+b})));
    const resultats=codes.filter(({t})=>perTeam[t]).map(({t,l})=>{const s=perTeam[t];
      return resDates.length===1?`${l} : ${s.last==='gagne'?'✅ Gagné':'❌ Perdu'}`:`${l} : ${s.v} V · ${s.d} D`}).concat(rd&&rd.state?[`🏁 ${ER2.ROUND[rd.state]} (${rd.won}-${rd.lost})`]:[]).join('\n')||'—';
    const scores=data.members.filter(m=>m.a).map(m=>{
      const e=data.presence[m.id]||{};
      return {n:m.n,s:inP(gdo).filter(d=>e[d]&&e[d].p==='oui').length+inP(rite).filter(d=>e[d]&&e[d].v==='oui').length};
    }).filter(x=>x.s).sort((a,b)=>b.s-a.s||byName(a,b));
    const top=n=>scores.slice(0,n).map(x=>{const rank=scores.findIndex(y=>y.s===x.s)+1;return `${['🥇','🥈','🥉'][rank-1]||rank+'.'} ${who(x.n)} (${x.s})`}).join('\n')||'—';
    const names=list=>list.map(m=>who(m.n)).join(', ')||'—';
    const absents=data.members.filter(m=>m.a&&inP(gdo).some(d=>((data.presence[m.id]||{})[d]||{}).p==='non')).sort(byName);
    const next=nextGdoDate(data,me), squad=data.members.filter(m=>m.a&&m.team).sort(byName);
    const said=m=>((data.avail[m.id]||{})[next]||{}).g||'';
    const n=v=>squad.filter(m=>said(m)===v).length;
    const text=k=>[...new Set(dates.map(d=>(data.notes[d]||{})[k]).filter(Boolean))];
    const P=ER2.pts, lastPts=P?P.last(data.points):null, num=v=>P?P.num(v):String(v);
    const nx=info&&info.next;
    return {periode:label,adversaire:text('clan').join(', ')||'—',commentaire:text('note').join('\n')||'—',
      victoires:resDates.length?String(won):'—',defaites:resDates.length?String(lost):'—',resultats,
      presence_gdo:rate(g),presence_rite:rate(r),equipes_gdo:byTeam(g),equipes_rite:byTeam(r),
      prochaine_gdo:next?fmt(next):'—',
      reponses:next?`${n('oui')} présents · ${n('non')} absents · ${n('pas_sur')} pas sûrs · ${n('')} sans réponse`:'—',
      lien:new URL('./',location.href).href,
      top3:top(3),top10:top(10),absents:names(absents),sans_reponse:next?names(squad.filter(m=>!said(m))):'—',
      points_immortel:lastPts?num(lastPts.im):'—',points_ombre:lastPts?num(lastPts.om):'—',
      lien_prochain:nx&&nx.tok?new URL('index.html#e='+encodeURIComponent(nx.tok),location.href).href:'—'};
  }
  const render=(text,v)=>text.replace(/\{(\w+)\}/g,(all_,k)=>Object.prototype.hasOwnProperty.call(v,k)?v[k]:all_);

  const periodOpts=[['last','Dernière GDO'],['week','Cette semaine'],['lastweek','La semaine dernière'],['all','Tout l\'historique'],...all.slice().reverse().map(d=>[d,fmt(d,true)])];
  root.innerHTML=`<div class="publi">
    <section class="card">
      <label class="field"><span>Modèle</span><select data-x="model"></select></label>
      <div class="recap-ctl" data-x="recapCtl" hidden>
        <label class="field"><span>GdO</span><select data-x="recapDate"></select></label>
        <p class="hint">Présences notées, résultats, remplaçants et remarques des chefs de cette GdO. Rien n'est envoyé : copie le message puis colle-le dans Discord.</p>
      </div>
      <div data-x="tplCtl">
      <label class="field"><span>Nom du modèle</span><input data-x="name" maxlength="40"></label>
      <div class="savebar"><button type="button" class="btn small" data-x="new">＋ Nouveau</button><button type="button" class="btn small danger" data-x="del">Supprimer</button></div>
      <label class="field"><span>Période des chiffres</span><select data-x="period">${periodOpts.map(([k,l])=>`<option value="${k}"${k===f.period?' selected':''}>${esc(l)}</option>`).join('')}</select></label>
      <p class="hint">Clique sur une donnée pour l'ajouter au message ou l'en retirer.</p>
      <div data-x="metrics"></div>
      </div>
    </section>
    <section class="card" data-x="msgCard">
      <h3>Message</h3>${mdToolbar()}
      <textarea data-x="tpl" maxlength="2000" rows="16" aria-label="Message à publier"></textarea>
      <div class="savebar"><button type="button" class="btn main" data-x="save">💾 Enregistrer les modèles</button><button type="button" class="btn" data-x="cancel">Annuler les changements</button><span data-x="state" role="status"></span></div>
    </section>
    <section class="card">
      <h3>Aperçu Discord</h3><div class="preview discord" data-x="prev"></div>
      <div class="copybar"><button type="button" class="btn main" data-x="copy">📋 Copier pour Discord</button><span data-x="chars"></span></div>
      <div class="err" data-x="warn"></div>
    </section></div>`;
  const x=n=>$(`[data-x=${n}]`,root), tpl=x('tpl');

  /* ---------- modèle automatique « Récap de la GdO » (recap.js) ---------- */
  const recapOk=!!ER2.gdoRecap, recapDates=recapOk?ER2.gdoRecap.dates(data,me.today,10):[];
  let reps=null; // remontées des chefs (lecture seule), chargées au premier affichage du récap
  const recapText=()=>{
    if(!recapOk||!recapDates.length)return '';
    if(!recapDates.includes(f.recapDate))f.recapDate=recapDates[0];
    return ER2.gdoRecap.build(data,f.recapDate,reps||[]).text;
  };
  const modelOpts=l=>l.map((o,i)=>`<option value="${i}"${!f.recap&&i===f.index?' selected':''}>${esc(o.name||'Sans nom')}</option>`).join('')
    +(recapOk?`<optgroup label="Automatique"><option value="recap"${f.recap?' selected':''}>Récap de la GdO</option></optgroup>`:'');
  function updateRecap(){
    if(reps===null){reps=[];api('reportsList',{}).then(j=>{reps=j.reports||[];if(root.isConnected&&f.recap)update()}).catch(()=>{})}
    const out=recapText();
    x('model').innerHTML=modelOpts(models());
    x('recapDate').innerHTML=recapDates.length?recapDates.map(d=>`<option value="${d}"${d===f.recapDate?' selected':''}>${esc(fmt(d,true))}</option>`).join(''):'<option value="">Aucune GdO notée</option>';
    x('recapDate').disabled=!recapDates.length;
    x('prev').innerHTML=out?discordHtml(out):'<span class="muted">Aucune GdO notée pour l\'instant : le récap apparaîtra après la première saisie des présences.</span>';
    x('chars').textContent=`${out.length} / 2000 caractères`;
    x('warn').textContent=out.length>2000?'⚠ Discord limite un message à 2000 caractères : raccourcis-le après l\'avoir collé.':'';
    x('copy').disabled=!out;
  }

  function update(){
    root.querySelector('.publi').classList.toggle('is-recap',f.recap);
    x('recapCtl').hidden=!f.recap;x('tplCtl').hidden=x('msgCard').hidden=f.recap;
    if(f.recap)return updateRecap();
    const l=models(), m=current(), v=values(), out=render(m.text,v), dirty=!!f.draft;
    x('model').innerHTML=modelOpts(l);
    if(document.activeElement!==x('name'))x('name').value=m.name;
    if(tpl.value!==m.text)tpl.value=m.text;
    x('metrics').innerHTML=PUB_METRICS.map(([group,list])=>`<h4>${group}${group==='Joueurs'?' <small>👤 cite des pseudos</small>':''}</h4>${list.map(([k,label,,named])=>{
      const on=m.text.includes(`{${k}}`);
      return `<button type="button" class="metric${on?' on':''}" data-metric="${k}" aria-pressed="${on}"><i>${on?'✓':'＋'}</i><span>${named?'👤 ':''}${label}<small>${esc(v[k].split('\n')[0])}</small></span></button>`}).join('')}`).join('');
    x('prev').innerHTML=out.trim()?discordHtml(out):'<span class="muted">Le message est vide.</span>';
    x('chars').textContent=`${out.length} / 2000 caractères`;
    const unknown=[...new Set((out.match(/\{\w+\}/g)||[]))];
    x('warn').textContent=[out.length>2000?'⚠ Discord limite un message à 2000 caractères : retire un bloc.':'',
      unknown.length?'⚠ Donnée inconnue : '+unknown.join(' '):'',
      PUB_METRICS[3][1].some(([k])=>m.text.includes(`{${k}}`))?'👤 Ce message cite des pseudos : vérifie le salon où tu le colles.':''].filter(Boolean).join(' ');
    x('save').disabled=x('cancel').disabled=!dirty;
    x('copy').disabled=!out.trim();
    x('state').textContent=dirty?'● Changements non enregistrés':'✓ Modèles enregistrés';
    x('state').className=dirty?'dirty':'clean';
  }
  const setText=text=>{change(l=>l[f.index].text=text);update()};
  function toggle(key){
    const block=PUB_METRICS.flatMap(g=>g[1]).find(a=>a[0]===key)[2], text=current().text;
    if(!text.includes(`{${key}}`)){
      const next=(text.trim()?text.replace(/\s+$/,'')+'\n\n':'')+block;
      if(next.length>2000)return setStatus('⚠ Message trop long (2000 caractères maximum)','err');
      return setText(next);
    }
    // Retire le bloc entier s'il n'a pas été retouché, sinon seulement la donnée
    const out=text.includes(block)?text.replace(block,''):text.split(`{${key}}`).join('');
    setText(out.replace(/\n{3,}/g,'\n\n').trim());
  }
  async function store(){
    if(!f.draft)return;
    if(f.draft.some(m=>!m.name.trim()))return setStatus('⚠ Chaque modèle doit avoir un nom.','err');
    const j=await save('setPublications',{publications:f.draft});
    if(j){apply(j);settings=j.settings;f.draft=null}
    update();
  }

  wireMarkdown(root,tpl,{max:2000,settings:()=>settings,apply:j=>{apply(j);settings=j.settings},changed:()=>setText(tpl.value)});
  tpl.addEventListener('input',()=>setText(tpl.value));
  tpl.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();store()}});
  x('name').addEventListener('input',e=>{change(l=>l[f.index].name=e.target.value);update()});
  x('model').addEventListener('change',e=>{if(e.target.value==='recap')f.recap=true;else{f.recap=false;f.index=+e.target.value}update()});
  x('recapDate').addEventListener('change',e=>{f.recapDate=e.target.value;update()});
  x('period').addEventListener('change',e=>{f.period=e.target.value;update()});
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.metric){toggle(b.dataset.metric);$(`[data-metric="${b.dataset.metric}"]`,root).focus()}
    else if(b.dataset.x==='new'){
      if(models().length>=10)return setStatus('⚠ 10 modèles maximum','err');
      change(l=>l.push({name:'Nouveau modèle',text:''}));f.index=models().length-1;update();x('name').select();
    }
    else if(b.dataset.x==='del'){
      if(models().length<2)return setStatus('⚠ Garde au moins un modèle.','err');
      if(confirm(`Supprimer le modèle « ${current().name} » ? Il faudra ensuite enregistrer.`)){change(l=>l.splice(f.index,1));f.index=0;update()}
    }
    else if(b.dataset.x==='save')store();
    else if(b.dataset.x==='cancel'){f.draft=null;update()}
    else if(b.dataset.x==='copy')copyText(f.recap?recapText():render(current().text,values()),'Message copié, colle-le dans Discord');
  });
  update();
}
addEventListener('beforeunload',e=>{if(pubState.draft){e.preventDefault();e.returnValue=''}});
