'use strict';
// Paramètres du clan (lot L10, écran 10) : sections Camp, Clan et page publique, Calendrier (ancien onglet Réglages,
// drawSettings inchangé), Journal, Diagnostic ; page Plus mobile complétée (cartes en ligne et bouton unique d'enregistrement).
// Classes propres préfixées stg- : les accroches de l'ancien onglet (.settings, .switch, .pill…) restent uniques sur la page.

/* ---------- réglages ---------- */
function drawSettings(v,ctx){
  const me=ctx.me, data=ctx.data;
  const s=data.settings, weekChoices=[...new Set([1,2,3,4,6,8,12,s.weeks])].sort((a,b)=>a-b);
  const hidden=new Set(s.hiddenWeeks), noRite=new Set(s.noRite);
  // Nature du créneau par date : 'rite' | 'veillee' (absent = non précisé) ; « Pas de rite/veillée » reste noRite
  const kind=new Map(Object.entries(s.riteKind&&typeof s.riteKind==='object'?s.riteKind:{}).filter(([,k])=>k==='rite'||k==='veillee'));
  const RK={rite:['Rite','k-rite'],veillee:['Veillée','k-veillee'],none:['Pas de rite/veillée','no'],'':['Rite / Veillée','']};
  const stateOf=dt=>noRite.has(dt)?'none':(kind.get(dt)||'');
  const chip=(dt,off)=>{
    const st=stateOf(dt), [lab,cls]=RK[st];
    return `<button type="button" class="r${cls?' '+cls:''}" data-rite="${esc(dt)}" aria-pressed="${st!=='none'}" title="Clic : Rite, puis Veillée, puis Pas de rite/veillée"${off?' disabled':''}>${esc(lab)}</button>`;
  };
  const pill=(type,name,value,label,checked)=>`<label class="pill"><input type="${type}" name="${name}" value="${value}"${checked?' checked':''}><span>${label}</span></label>`;
  v.innerHTML=`<form class="card settings">
    <section>
      <label class="switch"><input type="checkbox" name="riteOn"${s.riteOn?' checked':''}><span></span><b>On fait des Veillées / Rites</b></label>
      <div data-x="riteDays">
        <h4>Jours de Veillée / Rite</h4>
        <div class="pills week-days">${[1,2,3,4,5,6,0].map(d=>pill('checkbox','day',d,`<abbr title="${JOURS[d]}">${JOURS[d].slice(0,3)}</abbr>`,s.riteDays.includes(d))).join('')}</div>
      </div>
      <p class="hint">La Guerre des ombres reste fixée au jeudi et au samedi.</p>
    </section>
    <section>
      <h4>Les joueurs répondent à l'avance sur</h4>
      <div class="pills">${weekChoices.map(w=>pill('radio','weeks',w,w+' sem.',w===s.weeks)).join('')}</div>
      <p class="hint" data-x="until"></p>
    </section>
    <section>
      <h4>Verrous de saisie</h4>
      <label class="field lock-f"><span>Réponses des joueurs figées</span><select name="lockBefore">${[0,1,2,3].map(n=>`<option value="${n}"${n===(s.lockBefore??1)?' selected':''}>${n?(n===1?'la veille de l\'événement':n+' jours avant l\'événement'):'jamais (toujours modifiables)'}</option>`).join('')}</select></label>
      <p class="hint">Quand les tableaux sont faits, un joueur ne peut plus changer sa réponse ni déclarer une absence dans l'appli : il prévient sur le canal Discord des absences.</p>
      <label class="field lock-f"><span>Saisie des présences fermée</span><select name="lockAfter">${[0,1,2,3,5,7].map(n=>`<option value="${n}"${n===(s.lockAfter??2)?' selected':''}>${n?(n===1?'1 jour après l\'événement':n+' jours après l\'événement'):'jamais'}</option>`).join('')}</select></label>
      <p class="hint">Après ce délai, les chefs de guerre et les membres ne saisissent plus rien (pas de saisie rétroactive). Les officiers gardent la main.</p>
    </section>
    <section>
      <h4>Dates proposées aux joueurs</h4>
      <p class="hint">Masque une semaine pour ne rien demander aux joueurs. Chaque clic sur un jour fait tourner : « Rite », puis « Veillée », puis « Pas de rite/veillée », puis à nouveau « Rite ».</p>
      <div class="wlist" data-x="dates"></div>
    </section>
  </form>`;
  const f=$('form',v);
  const iso=x=>ymd(x.getFullYear(),x.getMonth(),x.getDate());
  const read=()=>({riteOn:f.riteOn.checked,riteDays:$$('input[name=day]:checked',f).map(c=>+c.value),weeks:+$('input[name=weeks]:checked',f).value,
    hiddenWeeks:[...hidden],noRite:[...noRite],riteKind:Object.fromEntries(kind),lockBefore:+f.lockBefore.value,lockAfter:+f.lockAfter.value});
  // Aperçu : même fenêtre que le serveur (semaine en cours + N semaines, jusqu'au dimanche)
  function preview(){
    const {riteOn,riteDays,weeks}=read();
    $('[data-x=riteDays]',v).classList.toggle('off',!riteOn);
    $$('input[name=day]',f).forEach(c=>c.disabled=!riteOn);
    const [y,m,d]=parts(me.today>me.warStart?me.today:me.warStart), day=new Date(y,m-1,d);
    const total=7-(day.getDay()||7)+7*weeks, list=new Map();
    const thisWeek=new Date(y,m-1,d-((day.getDay()+6)%7));
    let last='';
    for(let i=0;i<=total;i++,day.setDate(day.getDate()+1)){
      const dt=iso(day), mon=iso(new Date(day.getFullYear(),day.getMonth(),day.getDate()-((day.getDay()+6)%7)));
      last=dt;
      const g=[4,6].includes(day.getDay()), r=riteOn&&riteDays.includes(day.getDay());
      if(!list.has(mon))list.set(mon,[]);
      if(g||r)list.get(mon).push({dt,g,r});
    }
    const title=mon=>{
      const [a,b,c]=parts(mon), end=new Date(a,b-1,c+6);
      if(mon===iso(thisWeek))return 'Cette semaine';
      return `Du ${c}${b-1!==end.getMonth()?' '+MOIS[b-1]:''} au ${end.getDate()} ${MOIS[end.getMonth()]}`;
    };
    $('[data-x=until]',v).textContent=`La semaine en cours, puis ${weeks} semaine${weeks>1?'s':''} : jusqu'au ${fmt(last)}.`;
    $('[data-x=dates]',v).innerHTML=[...list].map(([mon,days])=>{
      const off=hidden.has(mon);
      return `<div class="wk${off?' off':''}"><div class="wkhead"><b>${title(mon)}</b>
        <button type="button" class="btn small" data-week="${mon}" aria-pressed="${off}">${off?'Masquée · Afficher':'Masquer'}</button></div>
        ${days.map(x=>`<div class="dchip"><b>${fmt(x.dt)}</b>${x.g?'<i class="g">GDO</i>':''}${x.r?chip(x.dt,off):''}</div>`).join('')
          ||'<div class="muted">Aucune date</div>'}</div>`}).join('');
  }
  preview();
  let queue=Promise.resolve(); // enregistrements dans l'ordre des clics
  function store(){
    preview();
    const settings=read();
    queue=queue.then(async()=>{const j=await save('setSettings',settings);if(j){ctx.data=j}});
  }
  f.addEventListener('submit',e=>e.preventDefault());
  f.addEventListener('change',store);
  f.addEventListener('click',e=>{
    const w=e.target.closest('[data-week]'), r=e.target.closest('[data-rite]');
    const toggle=(set,value)=>{set.has(value)?set.delete(value):set.add(value);store()};
    if(w)toggle(hidden,w.dataset.week);
    else if(r){ // Rite → Veillée → Pas de rite/veillée → Rite (non précisé → Rite)
      const dt=r.dataset.rite, st=stateOf(dt);
      if(st==='rite')kind.set(dt,'veillee');
      else if(st==='veillee'){kind.delete(dt);noRite.add(dt)}
      else{noRite.delete(dt);kind.set(dt,'rite')}
      store();
    }
  });
}

ER2.settingsSections.register('calendar',{order:15,title:'Calendrier',wide:true,render:(v,ctx)=>drawSettings(v,ctx)});

/* =====================================================================
   Sections du lot L10
   ===================================================================== */
const STG={};                                         // état de la dernière carte affichée de chaque section
const stgLive=id=>{const s=STG[id];return s&&s.root&&s.root.isConnected?s:null};
const stgPlural=(n,w)=>`${n} ${w}${n>1?'s':''}`;
const STG_TYPES=[['g','Guerre des ombres'],['r','Veillée / Rite'],['vl','Veillée des lames'],['tw','Guerre des tours'],['o','Autre']];
/** Après une écriture : nouvelle vue admin, et nom du clan à jour dans la barre du haut. */
function stgApply(ctx,j){
  ctx.data=j;
  const s=j.settings||{};
  if(ctx.me){ctx.me.clan=Object.assign({},ctx.me.clan||{},{name:s.clanName,alliance:s.alliance,camp:s.camp,allianceShow:s.allianceShow})}
  const b=$('#top .brand b');if(b&&s.clanName)b.textContent=s.clanName;
}
/** Interrupteur (classe propre : .switch reste l'accroche du Calendrier). */
const stgSwitch=(name,label,on,hint)=>`<label class="stg-sw"><input type="checkbox" name="${esc(name)}"${on?' checked':''}><span class="stg-knob"></span><span class="stg-swl"><b>${esc(label)}</b>${hint?`<small>${esc(hint)}</small>`:''}</span></label>`;

/* ---------- Camp du clan ---------- */
function drawCamp(host,ctx){
  const v=document.createElement('div');host.replaceChildren(v); // écouteurs neufs à chaque affichage
  const s=ctx.data.settings, cur=s.camp==='ombre'?'ombre':'immortel', other=cur==='ombre'?'immortel':'ombre';
  const NAME={immortel:'Immortel',ombre:'Ombre'};
  const at=+s.campChangedAt||0, since=Date.now()/1000-at, locked=at>0&&since<7*86400;
  const left=Math.max(1,Math.ceil((7*86400-since)/86400)), ago=Math.floor(since/86400);
  const agoTxt=ago<1?'aujourd\'hui':`il y a ${stgPlural(ago,'jour')}`;
  const info=!at?'Aucun changement de camp enregistré.'
    :`Dernier changement ${agoTxt}. `+(locked?`<span class="l-long">Un nouveau changement sera possible dans ${stgPlural(left,'jour')}.</span><span class="l-short">Prochain possible dans ${stgPlural(left,'jour')}.</span>`:'Un nouveau changement est possible.');
  const last=(ctx.data.campLog||[]).slice(-1)[0];
  v.innerHTML=`<div class="stg-camp" role="group" aria-label="Camp du clan">${['immortel','ombre'].map(c=>`<button type="button" data-camp="${c}" class="${c===cur?'on':''}" aria-pressed="${c===cur}">${NAME[c]}</button>`).join('')}</div>
    <p class="hint stg-campinfo">${info}${last&&last.by?` <span class="stg-by">(${esc(last.by)}${last.forced?', forcé':''})</span>`:''}</p>
    ${locked?`<label class="stg-chk"><input type="checkbox" data-x="force"><span><span class="l-long">C'était une erreur : forcer le changement maintenant</span><span class="l-short">C'était une erreur : forcer</span></span></label>`:''}
    <p class="hint stg-pending" data-x="pending" hidden></p>
    <button type="button" class="btn main stg-full only-desktop" data-x="campGo">Changer de camp</button>`;
  const st=STG.camp={root:v,cur,pick:cur};
  const force=()=>{const c=$('[data-x=force]',v);return !!(c&&c.checked)};
  const paint=()=>{
    $$('[data-camp]',v).forEach(b=>{const on=b.dataset.camp===st.pick;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)});
    const p=$('[data-x=pending]',v);
    p.hidden=st.pick===cur;
    p.textContent=`Le clan passera en ${NAME[st.pick]} à l'enregistrement. Le découpage des parties suit le camp.`;
  };
  v.addEventListener('click',e=>{const b=e.target.closest('[data-camp]');if(b){st.pick=b.dataset.camp;paint()}});
  async function go(to){
    if(!await ui.confirm(`Passer le clan en ${NAME[to]} ?\nLe découpage des parties et l'affichage public suivent le camp.`,{title:'Changer de camp',ok:'Changer de camp'}))throw new Error('Changement de camp annulé');
    const j=await api('setCamp',{camp:to,force:force()});
    stgApply(ctx,j);
    drawCamp(host,ctx);
  }
  st.dirty=()=>st.pick!==cur;
  st.save=()=>go(st.pick);
  $('[data-x=campGo]',v).addEventListener('click',async e=>{
    e.target.disabled=true;
    try{await go(st.pick!==cur?st.pick:other);ui.toast('Camp du clan changé')}
    catch(err){if(err.message!=='Changement de camp annulé')ui.toast(err.message,'err')}
    finally{e.target.disabled=false}
  });
}

/* ---------- Clan et page publique ---------- */
function stgLayoutOpts(cur,blank){
  const vals=['12','1x5','1x8','1x10','1x15','1x20','1x25','1x30','1x40','1x50'];
  if(cur&&!vals.includes(cur))vals.push(cur);
  const lab=x=>x==='12'?'12 parties (8.1 à 1.3)':`1 partie de ${x.slice(2)}`;
  return (blank?`<option value=""${cur?'':' selected'}>${esc(blank)}</option>`:'')+vals.map(x=>`<option value="${x}"${x===cur?' selected':''}>${esc(lab(x))}</option>`).join('');
}
function drawClan(v,ctx){
  const s=ctx.data.settings, L=s.layouts||{}, om=(L.ombre&&!Array.isArray(L.ombre))?L.ombre:{};
  const roles=ER2.settingsSections.get('roles'), strictHere=!roles||roles.soon; // sinon la section Rôles (L6) le présente
  const rec=[['g','GdO'],['r','Rite']];
  v.innerHTML=`<form class="stg-clan" novalidate>
    <div class="stg-cols">
      <label class="field"><span>Nom du clan</span><input name="clanName" maxlength="30" required value="${esc(s.clanName)}"></label>
      <label class="field"><span>Nom de l'alliance</span><input name="alliance" maxlength="40" placeholder="Aucune" value="${esc(s.alliance)}"></label>
    </div>
    <label class="field"><span>Lien de contact Discord</span><input name="contactUrl" maxlength="80" inputmode="url" placeholder="https://discord.gg/…" value="${esc(s.contactUrl)}"></label>
    <p class="hint">Bouton « Nous rejoindre » de la page publique. Laisse vide pour le masquer.</p>
    <div class="stg-sws">
      ${stgSwitch('publicPage','Page publique avec le calendrier',s.publicPage,'Les événements à venir, sans aucun pseudo. Les événements privés restent masqués.')}
      ${stgSwitch('allianceShow','Alliance visible par les membres',s.allianceShow,'Les points agrégés de l\'alliance, sans aucun joueur.')}
      ${strictHere?stgSwitch('strictRanks','Hiérarchie stricte des rangs',s.strictRanks,'Chacun ne donne ou ne retire que les titres inférieurs au sien.'):''}
    </div>
    <h3 class="stg-h">Événements récurrents</h3>
    <div class="stg-rec" role="table" aria-label="Événements récurrents">
      <div class="stg-rh" role="row"><span role="columnheader">Type</span><span role="columnheader">Libellé</span><span role="columnheader">Heure</span><span role="columnheader">Visibilité</span></div>
      ${rec.map(([k,n])=>`<div class="stg-rr" role="row"><b role="cell">${n}</b>
        <label class="stg-c stg-c-lab" role="cell"><span class="stg-ml">Libellé</span><input name="label_${k}" maxlength="40" aria-label="Libellé ${n}" value="${esc(s.labels[k])}"></label>
        <label class="stg-c" role="cell"><span class="stg-ml">Heure</span><input type="time" name="time_${k}" aria-label="Heure ${n}" value="${esc(s.times[k])}"></label>
        <label class="stg-c" role="cell"><span class="stg-ml">Visibilité</span><select name="vis_${k}" aria-label="Visibilité ${n}"><option value="public"${s.vis[k]==='public'?' selected':''}>Public</option><option value="private"${s.vis[k]==='private'?' selected':''}>Privé</option></select></label></div>`).join('')}
    </div>
    <h3 class="stg-h">Découpage en parties</h3>
    <div class="stg-lay" role="table" aria-label="Découpage en parties">
      <div class="stg-rh" role="row"><span role="columnheader">Type</span><span role="columnheader">Camp Immortel</span><span role="columnheader">Camp Ombre</span></div>
      ${STG_TYPES.map(([k,n])=>`<div class="stg-rr" role="row"><b role="cell">${esc(n)}</b>
        <label class="stg-c" role="cell"><span class="stg-ml">Camp Immortel</span><select name="lay_${k}" aria-label="${esc(n)}, camp Immortel">${stgLayoutOpts(L[k])}</select></label>
        <label class="stg-c" role="cell"><span class="stg-ml">Camp Ombre</span><select name="layo_${k}" aria-label="${esc(n)}, camp Ombre">${stgLayoutOpts(om[k]||'','Comme Immortel')}</select></label></div>`).join('')}
    </div>
    <p class="hint">Une partie compte 10 joueurs au plus en découpage « 12 parties ».</p>
    ${ER2.hidden.has('field:retentionDays')?'':`<label class="field stg-ret"><span>Conservation des captures (jours)</span><input type="number" name="retentionDays" min="14" max="180" step="1" value="${+s.retentionDays||60}"></label>`}
    <p class="err" data-x="err"></p>
    <button type="submit" class="btn main stg-full">Enregistrer</button>
  </form>`;
  const f=$('form',v);
  const read=()=>{
    const o={clanName:f.clanName.value.trim(),alliance:f.alliance.value.trim(),contactUrl:f.contactUrl.value.trim(),
      publicPage:f.publicPage.checked,allianceShow:f.allianceShow.checked,
      times:{g:f.time_g.value,r:f.time_r.value},labels:{g:f.label_g.value.trim(),r:f.label_r.value.trim()},vis:{g:f.vis_g.value,r:f.vis_r.value},
      layouts:{ombre:{}}};
    // Champ masqué : réglé dans « Conservation des données », ne pas renvoyer une ancienne valeur
    if(f.retentionDays)o.retentionDays=Math.round(+f.retentionDays.value);
    if(f.strictRanks)o.strictRanks=f.strictRanks.checked;
    for(const [k] of STG_TYPES){o.layouts[k]=f['lay_'+k].value;if(f['layo_'+k].value)o.layouts.ombre[k]=f['layo_'+k].value}
    return o;
  };
  const check=o=>{
    if(!o.clanName)return 'Le nom du clan est obligatoire.';
    if(o.contactUrl&&!/^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,32}$/.test(o.contactUrl))return 'Lien de contact : une invitation Discord (https://discord.gg/…), ou vide.';
    if(!o.labels.g||!o.labels.r)return 'Les libellés ne peuvent pas être vides.';
    if(!o.times.g||!o.times.r)return 'Indique une heure pour chaque événement.';
    if(f.retentionDays&&!(o.retentionDays>=14&&o.retentionDays<=180))return 'Conservation des captures : de 14 à 180 jours.';
    return '';
  };
  const st=STG.clan={root:v,init:JSON.stringify(read())};
  st.dirty=()=>JSON.stringify(read())!==st.init;
  st.save=async()=>{
    const o=read(), bad=check(o);
    $('[data-x=err]',v).textContent=bad;
    if(bad)throw new Error(bad);
    const j=await api('setClanInfo',o);
    stgApply(ctx,j);
    st.init=JSON.stringify(read());
  };
  f.addEventListener('input',()=>{$('[data-x=err]',v).textContent=''});
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const b=$('button[type=submit]',f);b.disabled=true;
    try{await st.save();ui.toast('Informations du clan enregistrées')}
    catch(err){$('[data-x=err]',v).textContent=err.message}
    finally{b.disabled=false}
  });
}

/* ---------- Journal ---------- */
const STG_LOG={'member.add':'Membre ajouté','member.code':'Nouveau code d\'activation','access.ask':'Mot de passe oublié','member.merge':'Fiches réunies','member.loginid':'Mot de passe choisi','member.aka':'Pseudos en jeu modifiés','member.remove':'Départ d\'un membre','rank.set':'Titre changé',
  'camp.set':'Camp changé','camp.force':'Camp forcé','event.create':'Événement créé','event.cancel':'Événement annulé',
  'notify.set':'Notifications réglées','hook.fail':'Échec d\'envoi Discord','cron.run':'Tâche planifiée','mcp.create':'Jeton IA créé',
  'mcp.revoke':'Jeton IA révoqué','mcp.call':'Appel de l\'IA','capture.add':'Capture ajoutée','capture.del':'Capture supprimée',
  'detect.validate':'Présences validées','points.add':'Points saisis','migrate':'Mise à jour des données',
  'report.send':'Remontée d\'un chef','report.read':'Remontée lue','report.reply':'Réponse à un chef','import.history':'Reprise de la V1',
  'draft.apply':'Brouillon d\'équipes appliqué','ally.save':'Joueur allié enregistré','ally.delete':'Joueur allié retiré',
  'retention.set':'Durée de conservation modifiée','archive.edit':'Événement archivé corrigé','archive.delete':'Événement archivé supprimé','import.workbook':'Reprise du classeur Excel',
  'root.login':'Connexion root','root.password':'Mot de passe root changé'};
const STG_KEYS={id:'membre',n:'pseudo',from:'avant',to:'après',key:'événement',event:'événement',type:'type',label:'nom',date:'date',count:'nombre',
  members:'nouveaux membres',presence:'présences',avail:'annonces',results:'résultats',notes:'commentaires',reso:'résonances',conflicts:'conflits',
  ev:'événement',fill:'cases complétées',events:'événements',att:'présences d\'archive',allies:'joueurs alliés',clans:'clans alliés',
  draft:'mouvements de brouillon',name:'nom',clan:'clan',src:'source'};
const stgWhen=ts=>{const d=new Date(ts*1000),p=x=>String(x).padStart(2,'0');return `${p(d.getDate())}/${p(d.getMonth()+1)} ${p(d.getHours())}:${p(d.getMinutes())}`};
/** Types proposés dans le filtre : ceux d'une fonction masquée (ER2.hidden) sont retirés ; leurs libellés restent pour les anciennes entrées. */
const stgTypeShown=k=>!(/^mcp\./.test(k)&&ER2.hidden.has('settings:mcp'))&&!(/^capture\./.test(k)&&ER2.hidden.has('view:captures'));
function drawLog(v){
  v.innerHTML=`<div class="stg-logbar"><label class="field"><span>Type</span><select data-x="type"><option value="">Tous les types</option>${Object.entries(STG_LOG).filter(([k])=>stgTypeShown(k)).map(([k,l])=>`<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></label>
    <button type="button" class="btn small" data-x="reload">Actualiser</button></div>
    <div data-x="list"><div class="skeleton stg-sk"></div></div>`;
  let all=[], open=false;
  const show=()=>{
    const rows=open?all:all.slice(0,25);
    $('[data-x=list]',v).innerHTML=!all.length?'<p class="hint">Aucune entrée.</p>'
      :`<table class="stg-log"><thead><tr><th>Date</th><th>Action</th><th>Par</th><th>Détails</th></tr></thead><tbody>${rows.map(e=>{
        const det=Object.entries(e.data||{}).map(([k,x])=>`${esc(STG_KEYS[k]||k)} : ${esc(x===true?'oui':x===false?'non':x===''?'—':x)}`).join(' · ');
        return `<tr data-type="${esc(e.type)}"><td class="stg-when">${esc(stgWhen(e.ts))}</td><td>${esc(STG_LOG[e.type]||e.type)}</td><td>${esc(e.by||'—')}</td><td class="stg-det">${det||'—'}</td></tr>`}).join('')}</tbody></table>
        ${all.length>rows.length?`<button type="button" class="btn small" data-x="more">Tout afficher (${all.length})</button>`:''}`;
  };
  const load=async()=>{
    try{const j=await api('log',{limit:200,type:$('[data-x=type]',v).value});all=j.entries||[];show()}
    catch(e){$('[data-x=list]',v).innerHTML=`<p class="err">${esc(e.message)}</p>`}
  };
  v.addEventListener('change',e=>{if(e.target.matches('[data-x=type]')){open=false;load()}});
  v.addEventListener('click',e=>{if(e.target.closest('[data-x=more]')){open=true;show()}else if(e.target.closest('[data-x=reload]'))load()});
  return load();
}

/* ---------- Diagnostic ---------- */
const stgBytes=n=>n<1024?n+' o':n<1048576?(n/1024).toFixed(n<10240?1:0).replace('.',',')+' ko':(n/1048576).toFixed(1).replace('.',',')+' Mo';
function stgAgo(ts){
  if(!ts)return 'jamais';
  const m=Math.max(0,Math.round((Date.now()/1000-ts)/60));
  return m<1?'à l\'instant':m<60?`il y a ${m} min`:m<48*60?`il y a ${stgPlural(Math.round(m/60),'heure')}`:`il y a ${stgPlural(Math.round(m/1440),'jour')}`;
}
async function drawDiag(v){
  v.innerHTML='<div class="skeleton stg-sk"></div>';
  let h;
  try{h=await api('health')}catch(e){v.innerHTML=`<p class="err">${esc(e.message)}</p>`;return}
  const ok=(b,yes,no)=>ui.badge(b?(yes||'OK'):(no||'Absente'),b?'ok':'no');
  const late=h.remOn&&(!h.cronLastRun||Date.now()/1000-h.cronLastRun>3*3600);
  const row=(k,val)=>`<div class="stg-dr"><dt>${esc(k)}</dt><dd>${val}</dd></div>`;
  v.innerHTML=`<dl class="stg-diag">
    ${row('Version de PHP',esc(h.php))}
    ${row('Version des données',`${esc(h.dataV)} ${h.dataV===h.codeV?ok(true,'à jour'):ok(false,'','code '+h.codeV)}`)}
    ${row('Extensions',['gd','webp','curl','fileinfo','intl'].map(x=>`<span class="stg-ext">${esc(x)} ${ok(h.ext&&h.ext[x])}</span>`).join(''))}
    ${row('Taille maximale d\'envoi',`${esc(h.upload_max_filesize)} par fichier · ${esc(h.post_max_size)} par requête`)}
    ${row('Base (db.php)',esc(stgBytes(h.dbBytes)))}
    ${row('Index des captures',esc(stgBytes(h.mediaBytes)))}
    ${row('Captures',esc(stgBytes(h.capturesBytes)))}
    ${row('Dernier passage de la tâche planifiée',esc(stgAgo(h.cronLastRun))+(late?' '+ui.badge('En retard','no'):''))}
    ${row('Messages Discord en attente',esc(h.outbox))}
  </dl>
  ${late?'<p class="hint">Les rappels sont activés mais la tâche planifiée ne passe plus : vérifie la tâche OVH (toutes les heures).</p>':''}
  <p class="hint">Lecture seule. Rien n'est modifié ici.</p>`;
}

/* ---------- Reprise des données de la V1 ---------- */
// Aperçu (v1Preview, lecture seule) puis import (v1Import, avec l'empreinte de l'aperçu) : rien d'existant en V2 n'est écrasé,
// sauf les résonances jamais saisies en V2 (encore la valeur d'origine de la V1), listées une à une avant l'import.
const STG_V1_FIELD={'pseudo':'Pseudo','classe':'Classe','équipe':'Équipe','présence au clan':'Présence au clan','résonance':'Résonance','chef d\'équipe':'Chef d\'équipe'};
const STG_V1_KIND={member:'Membre',presence:'Présence',result:'Résultat',note:'Commentaire'};
const stgV1Date=d=>{const p=String(d||'').split('-');return p.length===3?`${p[2]}/${p[1]}/${p[0]}`:String(d||'')};
function drawV1(host,ctx,pre){
  const v=document.createElement('div');host.replaceChildren(v);
  v.className='stg-v1';
  v.innerHTML=`<p class="hint">Ajoute en V2 ce que la V1 contient encore : membres manquants, présences, annonces de la dernière semaine, résultats, commentaires et résonances.
    Rien de ce qui existe déjà en V2 n'est écrasé, sauf les résonances jamais saisies en V2 qui reprennent la valeur plus récente de la V1 (listées avant l'import) ; les autres différences sont listées pour être corrigées à la main.</p>
    <div data-x="out"></div>
    <button type="button" class="btn stg-full" data-x="scan">${pre?'Analyser à nouveau':'Analyser la V1'}</button>`;
  const out=$('[data-x=out]',v);
  const scan=async()=>{
    const b=$('[data-x=scan]',v);b.disabled=true;
    out.innerHTML='<div class="skeleton stg-sk"></div>';
    try{const p=await api('v1Preview');show(p)}
    catch(e){out.innerHTML=`<p class="err">${esc(e.message)}</p>`}
    finally{b.disabled=false;b.textContent='Analyser à nouveau'}
  };
  const list=(title,rows,open)=>rows.length?`<details class="stg-v1d"${open?' open':''}><summary>${esc(title)} <span class="stg-v1n">${rows.length}</span></summary><ul>${rows.join('')}</ul></details>`:'';
  function show(p){
    if(!p||!p.available){
      out.innerHTML='<p class="hint stg-v1calm">Les données de la V1 ne sont pas sur ce serveur (dossier eternalreapers/data). Il n\'y a rien à reprendre.</p>';
      return;
    }
    const c=p.counts, k=(n,l)=>`<div class="stg-v1k"><b>${n}</b><span>${esc(l)}</span></div>`;
    const li=(a,b)=>`<li><b>${esc(a)}</b>${b?` <span>${esc(b)}</span>`:''}</li>`;
    const why=x=>(x.date?stgV1Date(x.date)+' · ':'')+x.why;
    out.innerHTML=`<div class="stg-v1ks">
        ${k(c.matched,'membres reconnus')}${k(c.created,'nouveaux membres')}${k(c.presence,'présences')}
        ${k(c.avail||0,'annonces')}${k(c.results,'résultats')}${k(c.notes,'commentaires')}${k(c.reso,'résonances mises à jour')}
      </div>
      ${p.total?`<p class="hint">À ajouter : ${(p.presenceByDate||[]).map(x=>`${stgV1Date(x.date)} (${x.p} GdO${x.v?`, ${x.v} Veillée`:''})`).join(' · ')||'aucune présence'}.</p>`
        :'<p class="hint stg-v1calm">Tout est déjà repris : rien à importer.</p>'}
      ${(p.availByDate||[]).length?`<p class="hint">Annonces reprises des réponses de la semaine V1 (sans date dans la V1 : rattachées à la dernière semaine notée, là où la présence du membre est notée) : ${p.availByDate.map(x=>`${stgV1Date(x.date)} (${[x.g?`${x.g} GdO`:'',x.r?`${x.r} Veillée`:''].filter(Boolean).join(', ')}${x.non?`, dont ${x.non} « non »`:''})`).join(' · ')}. Sans elles, une absence annoncée dans la V1 compterait comme non prévenue.</p>`:''}
      ${list('Résonances mises à jour (jamais saisies en V2)',(p.reso||[]).map(x=>li(x.n,`${x.old||'vide'} → ${x.r}`)),true)}
      ${list('Nouveaux membres',(p.newMembers||[]).map(m=>li(m.n,[m.c,m.team?'équipe '+m.team:'sans équipe',m.a?'':'ancien',m.note].filter(Boolean).join(' · '))))}
      ${list('Résultats ajoutés',(p.results||[]).map(x=>li(`${stgV1Date(x.date)} · Équipe ${x.t}`,[x.r==='gagne'?'gagné':'perdu',x.c?'chef '+x.c:''].filter(Boolean).join(' · '))))}
      ${list('Commentaires ajoutés',(p.notes||[]).map(x=>li(`${stgV1Date(x.date)} · ${x.k==='clan'?'Adversaire':'Commentaire'}`,x.v.length>80?x.v.slice(0,80)+'…':x.v)))}
      ${list('Reconnus par leur nom',(p.byName||[]).map(m=>li(m.n,`« ${m.v1n} » dans la V1`)))}
      ${list('Conflits : rien n\'est importé pour ces lignes',(p.conflicts||[]).map(x=>li(`${STG_V1_KIND[x.kind]||''} · ${x.n}`,why(x))),true)}
      ${list('Différences gardées comme en V2',(p.diffs||[]).map(x=>li(`${x.n} · ${STG_V1_FIELD[x.field]||x.field}`,`V1 « ${x.v1val} », V2 « ${x.v2val} »`)))}
      ${list('Non importé',(p.skipped||[]).map(x=>li(`${x.label} (${x.count})`,x.why)))}
      ${p.total?'<button type="button" class="btn main stg-full" data-x="go">Importer</button>':''}`;
    const go=$('[data-x=go]',out);
    if(go)go.addEventListener('click',async()=>{
      const parts=[[c.created,'nouveau membre','nouveaux membres'],[c.presence,'présence','présences'],[c.avail||0,'annonce','annonces'],[c.results,'résultat','résultats'],
        [c.notes,'commentaire','commentaires'],[c.reso,'résonance mise à jour','résonances mises à jour']].filter(x=>x[0]).map(([n,a,b])=>`${n} ${n>1?b:a}`);
      if(!await ui.confirm(`Ajouter en V2 : ${parts.join(', ')}.\nRien de ce qui existe déjà en V2 n'est écrasé${c.reso?`, sauf ${c.reso>1?`les ${c.reso} résonances jamais saisies en V2, qui reprennent`:'la résonance jamais saisie en V2, qui reprend'} la valeur plus récente de la V1 (${(p.reso||[]).map(x=>`${x.n} ${x.old||'vide'} → ${x.r}`).join(', ')})`:''}.\nUne sauvegarde de la base est faite avant.`,{title:'Importer les données de la V1',ok:'Importer'}))return;
      go.disabled=true;
      try{
        const j=await api('v1Import',{sig:p.sig});
        ctx.data=j;
        ui.toast(`Données de la V1 importées : ${j.imported} ajout${j.imported>1?'s':''}`);
        drawV1(host,ctx,true);
        $('[data-x=scan]',host).click();
      }catch(e){ui.toast(e.message,'err');go.disabled=false}
    });
  }
  $('[data-x=scan]',v).addEventListener('click',scan);
}

ER2.settingsSections.register('camp',{order:10,title:'Camp du clan',render:drawCamp,
  dirty:()=>{const s=stgLive('camp');return !!(s&&s.dirty())},save:()=>stgLive('camp').save()});
ER2.settingsSections.register('clan',{order:20,title:'Clan et page publique',wide:true,render:drawClan,
  dirty:()=>{const s=stgLive('clan');return !!(s&&s.dirty())},save:()=>stgLive('clan').save()});
ER2.settingsSections.register('log',{order:80,title:'Journal',wide:true,render:drawLog});
ER2.settingsSections.register('v1sync',{order:85,title:'Reprise des données de la V1',wide:true,render:(v,ctx)=>drawV1(v,ctx)});
ER2.settingsSections.register('diag',{order:90,title:'Diagnostic',render:drawDiag});
// Sécurité : visible seulement en session root (ER2.hidden 'settings:security' tant que me.identity.root n'est pas vrai)
ER2.hidden.add('settings:security');
ER2.settingsSections.register('security',{order:95,title:'Sécurité',render:drawSecurity});

/* ---------- Sécurité (session root) ---------- */
function drawSecurity(v){
  v.innerHTML=`<form class="stg-root" autocomplete="off">
    <p class="hint">Tu es connecté avec le mot de passe root. Le changer déconnecte les autres sessions root ; celle-ci reste ouverte.</p>
    <label class="field"><span>Mot de passe root actuel</span><input type="password" name="current" autocomplete="current-password" maxlength="200" required></label>
    <label class="field"><span>Nouveau mot de passe root</span><input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="200" required></label>
    <label class="field"><span>Confirmation</span><input type="password" name="confirm" autocomplete="new-password" minlength="12" maxlength="200" required></label>
    <p class="hint">Au moins 12 caractères, avec au moins une lettre et un chiffre.</p>
    <div class="err" data-x="err"></div>
    <button type="submit" class="btn main">Changer le mot de passe root</button>
  </form>`;
  const f=$('form',v);
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const err=$('[data-x=err]',v), b=$('[type=submit]',f);
    err.textContent='';
    const cur=f.current.value, pw=f.password.value, conf=f.confirm.value;
    if(pw!==conf){err.textContent='Les deux saisies du nouveau mot de passe sont différentes.';return}
    if(pw.length<12||!/\p{L}/u.test(pw)||!/\p{N}/u.test(pw)){err.textContent='Au moins 12 caractères, avec au moins une lettre et un chiffre.';return}
    b.disabled=true;
    try{await api('rootSetPassword',{current:cur,password:pw,confirm:conf});f.reset();ui.toast('Mot de passe root changé')}
    catch(x){err.textContent=x.message}
    finally{b.disabled=false}
  });
}

/* ---------- Bouton global et page Plus (mobile) ---------- */
/** Enregistre les sections modifiées, dans l'ordre (même règle que le pied de page de Paramètres). */
async function stgSaveAll(btn){
  const dirty=ER2.settingsSections.list().filter(s=>s.save&&s.dirty&&s.dirty());
  if(!dirty.length)return ui.toast('Rien à enregistrer : les autres réglages sont enregistrés automatiquement.','info');
  btn.disabled=true;
  try{for(const s of dirty)await s.save();ui.toast('Paramètres enregistrés')}
  catch(err){ui.toast(err.message,'err')}
  finally{btn.disabled=false}
}
// La page Plus (générée par le socle) reçoit les cartes de la maquette (Camp, Notifications) et un bouton unique d'enregistrement.
const STG_INLINE=['camp','notify'];
document.addEventListener('er2:render',e=>{
  if(ER2.page!=='officiers'||!e.detail||e.detail.view!=='plus')return;
  const root=$('#view .v-plus');
  if(!root||$('.stg-plus',root))return;
  const secs=STG_INLINE.map(id=>ER2.settingsSections.get(id)).filter(s=>s&&!s.soon&&!s.fallback);
  const box=document.createElement('div');box.className='stg-plus';
  box.innerHTML=secs.map(s=>`<section class="card sset" data-sec="${esc(s.id)}"><h2 class="ct">${esc(s.title)}</h2><div class="sbody"></div></section>`).join('');
  const bar=$('.vbar',root);
  if(bar)bar.after(box);else root.prepend(box);
  for(const s of secs){
    const b=$(`[data-sec="${CSS.escape(s.id)}"] .sbody`,box);
    try{s.render(b,ER2.ctx)}catch(err){b.innerHTML=`<p class="err">${esc(err.message)}</p>`}
    const link=$(`.plist a[href="#/settings/${CSS.escape(s.id)}"]`,root);
    if(link)link.closest('li').remove();
  }
  // Bouton seulement si une section est affichée en ligne : sinon il n'enregistrerait rien (sections masquées par ER2.hidden)
  if(secs.length&&!$('[data-x=saveAll]',root)){
    const first=$('.plist',root);
    const btn=document.createElement('button');
    btn.type='button';btn.className='btn main stg-full stg-saveall';btn.dataset.x='saveAll';btn.textContent='Enregistrer les paramètres';
    btn.addEventListener('click',()=>stgSaveAll(btn));
    if(first)first.after(btn);else root.appendChild(btn);
  }
});
