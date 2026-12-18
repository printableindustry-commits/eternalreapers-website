'use strict';
// Lot L4 — Officiers > Événements > À venir (écran 5) : liste des événements (GdO, Rite, créés), liens membres,
// menu d'actions (modifier, placement, annuler / rétablir, révoquer, supprimer) et création d'un événement.
// La sous-vue « war » (Suivi des guerres) est montée par la coquille avec warView (war.js).
(()=>{
  const TYPES=[['g','Guerre des ombres'],['r','Rite'],['vl','Veillée des lames'],['tw','Guerre des tours'],['o','Autre (nommé)']];
  const ADHOC_ONLY=['tw','o'];
  const RANGES=[{id:'soon',label:'3 semaines'},{id:'all',label:'Tout'},{id:'past',label:'Passés'}];
  let range='soon';

  const todayIso=()=>{const d=new Date();return ymd(d.getFullYear(),d.getMonth(),d.getDate())};
  const addDays=(dt,n)=>{const [y,m,d]=parts(dt);const x=new Date(y,m-1,d+n);return ymd(x.getFullYear(),x.getMonth(),x.getDate())};
  const linkUrl=tok=>new URL('index.html#e='+encodeURIComponent(tok),location.href).href;
  /** Sous-ligne : « 12 parties · 8.1 à 1.3 » ou « Partie unique · 10 joueurs max » (html : la partie .ev-sx est masquée sur mobile). */
  function partsText(e,html){
    const p=(e.parts||[]).map(x=>x.p), sx=t=>html?`<span class="ev-sx">${esc(t)}</span>`:t;
    if(p.length<=1)return sx('Partie unique · ')+`${e.layout&&e.layout.max||10} joueurs max`;
    return `${p.length} parties`+sx(` · ${p[0]} à ${p[p.length-1]}`)+(e.mode==='adhoc'?' · à la volée':'');
  }
  const visBadge=e=>e.vis==='private'?ui.badge('Privé','neutral'):ui.badge('Public','gold');
  /** Choix à deux cases (Public / Privé, Récurrents / À la volée). */
  const choice=(name,items,cur)=>`<div class="evchoice" role="group" data-x="${name}">${items.map(([v,l])=>`<button type="button" data-v="${v}" class="${v===cur?'on':''}" aria-pressed="${v===cur}">${esc(l)}</button>`).join('')}</div>`;
  function wireChoice(box,onPick){
    box.addEventListener('click',e=>{
      const b=e.target.closest('button[data-v]');if(!b||b.disabled)return;
      setChoice(box,b.dataset.v);if(onPick)onPick(b.dataset.v);
    });
  }
  function setChoice(box,v){$$('button[data-v]',box).forEach(b=>{const on=b.dataset.v===v;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)})}
  const choiceVal=box=>{const b=$('button.on',box);return b?b.dataset.v:''};

  /* ---------- formulaire de création (carte desktop, feuille mobile) ---------- */
  function createForm(host,info,done){
    const today=todayIso(), max=addDays(today,90);
    // Date proposée : le prochain samedi
    let def=addDays(today,1);while(dayOf(def)!==6)def=addDays(def,1);
    host.innerHTML=`<form class="evform" novalidate>
      <label class="field"><span>Type</span><select name="type">${TYPES.map(([k,l])=>`<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
      <label class="field" data-x="nameF" hidden><span>Nom</span><input name="name" maxlength="40" placeholder="Nom de l'événement" autocomplete="off"></label>
      <div class="evrow"><label class="field"><span>Date</span><input type="date" name="date" value="${def}" min="${today}" max="${max}"></label>
        <label class="field"><span>Heure</span><input type="time" name="time" value="20:30"></label></div>
      <div class="field"><span>Visibilité</span>${choice('vis',[['public','Public'],['private','Privé']],'public')}</div>
      <div class="field"><span>Groupes</span>${choice('mode',[['recurring','Récurrents'],['adhoc','Groupe à la volée']],'recurring')}</div>
      <p class="hint evhelp">Le découpage en parties suit le type et le camp du clan : Guerre des tours = une seule partie.</p>
      <p class="err" data-x="err" role="alert"></p>
      <button class="btn main evsubmit" type="submit">Créer et placer les groupes</button>
    </form>`;
    const f=$('form',host), vis=$('[data-x=vis]',f), mode=$('[data-x=mode]',f), err=$('[data-x=err]',f);
    let timeTouched=false, visTouched=false;
    wireChoice(vis,()=>visTouched=true);wireChoice(mode);
    f.time.addEventListener('input',()=>timeTouched=true);
    const onType=()=>{
      const t=f.type.value, only=ADHOC_ONLY.includes(t);
      $('[data-x=nameF]',f).hidden=t!=='o';
      const rec=$('button[data-v=recurring]',mode);
      rec.disabled=only;rec.title=only?'Ce type se joue en groupe à la volée':'';
      if(only)setChoice(mode,'adhoc');
      if(!timeTouched)f.time.value=(info.times&&info.times[t])||'20:30';
      if(!visTouched)setChoice(vis,(info.vis&&info.vis[t])||'public');
    };
    f.type.addEventListener('change',onType);onType();
    f.addEventListener('submit',async e=>{
      e.preventDefault();err.textContent='';
      const body={type:f.type.value,date:f.date.value,time:f.time.value,vis:choiceVal(vis),mode:choiceVal(mode)};
      if(body.type==='o'){body.name=f.name.value.trim();if(!body.name){err.textContent='Donne un nom à l\'événement.';return f.name.focus()}}
      if(!/^\d{4}-\d{2}-\d{2}$/.test(body.date)||body.date<today||body.date>max){err.textContent='Choisis une date entre aujourd\'hui et dans 90 jours.';return f.date.focus()}
      if(!/^\d{2}:\d{2}$/.test(body.time)){err.textContent='Indique une heure.';return f.time.focus()}
      const btn=$('.evsubmit',f);btn.disabled=true;
      try{
        const j=await api('createEvent',body);
        ui.toast(j.existed?'Cet événement existait déjà : ses réglages sont mis à jour.':'Événement créé');
        if(done)done(j);
        ER2.go('placement/'+j.key);
      }catch(x){err.textContent=x.message}
      finally{btn.disabled=false}
    });
    return f;
  }

  /* ---------- feuille « Modifier » ---------- */
  async function editSheet(e,refresh){
    let f;
    const v=await ui.sheet({title:'Modifier : '+e.label,
      html:`<form class="evform" novalidate>
        <p class="hint">${esc(ui.fmtDay(e.date,{year:true}))}</p>
        <label class="field"><span>${e.type==='o'&&e.created?'Nom':'Libellé (facultatif)'}</span><input name="name" maxlength="40" value="${esc(e.name||'')}" placeholder="${esc(e.label)}" autocomplete="off"></label>
        <label class="field"><span>Heure</span><input type="time" name="time" value="${esc(e.time||'')}"></label>
        <div class="field"><span>Visibilité</span>${choice('vis',[['public','Public'],['private','Privé']],e.vis)}</div>
        <div class="field"><span>Groupes</span>${choice('mode',[['recurring','Récurrents'],['adhoc','Groupe à la volée']],e.mode)}</div>
        <p class="hint">Passer en groupe à la volée copie le placement actuel ; revenir aux groupes récurrents vide le placement de cet événement.</p>
      </form>`,
      body:b=>{f=$('form',b);wireChoice($('[data-x=vis]',f));wireChoice($('[data-x=mode]',f));
        if(!e.recurringOk){const r=$('[data-x=mode] button[data-v=recurring]',f);r.disabled=true;r.title='Ce type se joue en groupe à la volée'}
        f.addEventListener('submit',x=>x.preventDefault())},
      actions:[{label:'Annuler',value:false},{label:'Enregistrer',value:true,kind:'main'}]}).done;
    if(v!==true)return;
    const body={event:e.key}, name=f.name.value.trim(), time=f.time.value, vis=choiceVal($('[data-x=vis]',f)), mode=choiceVal($('[data-x=mode]',f));
    if(name!==(e.name||''))body.name=name;
    if(time&&time!==e.time)body.time=time;
    if(vis&&vis!==e.vis)body.vis=vis;
    if(mode&&mode!==e.mode){
      body.mode=mode;
      if(mode==='recurring'){
        if(!await ui.confirm('Le placement à la volée de cet événement sera vidé : les équipes permanentes s\'appliqueront.',{title:'Revenir aux groupes récurrents',ok:'Vider le placement',danger:true}))return;
        body.confirm=true;
      }
    }
    if(Object.keys(body).length===1)return;
    try{await api('updateEvent',body);ui.toast('Événement modifié');refresh()}
    catch(x){ui.toast(x.message,'err')}
  }

  /* ---------- menu d'actions (⋯) ---------- */
  async function actionsMenu(e,refresh){
    const items=[['edit','Modifier']];
    items.push(['place','Ouvrir le placement']);
    items.push(e.cancelled?['restore','Rétablir l\'événement']:['cancel','Annuler l\'événement']);
    if(e.hasTok)items.push(['revoke','Révoquer le lien']);
    if(e.created&&e.deletable)items.push(['delete','Supprimer']);
    const a=await ui.sheet({title:e.label,
      html:`<p class="hint evmenu-when">${esc(ui.fmtEvent(e))}</p><ul class="plist evmenu">${items.map(([k,l])=>`<li><button type="button" class="chev${k==='delete'||k==='cancel'?' danger':''}" data-act="${k}">${esc(l)}</button></li>`).join('')}</ul>`,
      body:(b,close)=>b.addEventListener('click',x=>{const t=x.target.closest('[data-act]');if(t)close(t.dataset.act)})}).done;
    if(!a)return;
    try{
      if(a==='edit')return editSheet(e,refresh);
      if(a==='place')return ER2.go('placement/'+e.key);
      if(a==='cancel'){
        if(!await ui.confirm(`Annuler « ${e.label} » du ${ui.fmtDay(e.date)} ? Les membres le verront annulé ; tu pourras le rétablir.`,{title:'Annuler l\'événement',ok:'Annuler l\'événement',cancel:'Retour',danger:true}))return;
        await api('cancelEvent',{event:e.key});ui.toast('Événement annulé');
      }
      if(a==='restore'){await api('restoreEvent',{event:e.key});ui.toast('Événement rétabli')}
      if(a==='revoke'){
        if(!await ui.confirm('L\'ancien lien ne fonctionnera plus. Un nouveau lien pourra être généré.',{title:'Révoquer le lien',ok:'Révoquer',cancel:'Retour',danger:true}))return;
        await api('revokeLink',{event:e.key});ui.toast('Lien révoqué');
      }
      if(a==='delete'){
        if(!await ui.confirm(`Supprimer définitivement « ${e.label} » ?`,{title:'Supprimer',ok:'Supprimer',cancel:'Retour',danger:true}))return;
        await api('deleteEvent',{event:e.key});ui.toast('Événement supprimé');
      }
      refresh();
    }catch(x){ui.toast(x.message,'err')}
  }

  /* ---------- liste ---------- */
  function rowHtml(e,today){
    const when=ui.fmtEvent(e), past=e.date<today;
    const link=e.cancelled?'<span class="muted">—</span>'
      :e.hasTok?`<button type="button" class="btn evlink" data-a="copy">Copier le lien</button>`
      :`<button type="button" class="btn main evlink" data-a="gen">Générer le lien</button>`;
    return `<tr data-ev="${esc(e.key)}" class="evrow-t${e.cancelled?' cancelled':''}${past?' past':''}">
      <td class="ev-n"><b class="ev-t">${esc(e.label)}</b><span class="ev-s"><span class="ev-sd">${esc(when)} · </span>${partsText(e,true)}</span></td>
      <td class="ev-d">${esc(when)}</td>
      <td class="ev-v">${visBadge(e)}${e.cancelled?ui.badge('Annulé','no'):''}</td>
      <td class="ev-l">${link}</td>
      <td class="ev-a"><button type="button" class="evmore" data-a="menu" aria-haspopup="dialog" aria-label="Actions : ${esc(e.label)} ${esc(when)}" title="Actions">${ui.icon('dots')}</button></td>
    </tr>`;
  }

  async function upcoming(root,ctx){
    root.innerHTML='<div class="skel-page" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>';
    let info;
    try{info=await api('eventsAdmin')}
    catch(x){root.innerHTML=`<div class="card err">${esc(x.message)}</div>`;return}
    const camp=info.camp==='ombre'?'ombre':'immortel';
    // Badge du camp à côté du titre « Événements »
    const title=ctx.head&&$('.vtitle',ctx.head);
    if(title&&!$('.evcamp',title))title.insertAdjacentHTML('beforeend',`<span class="evcamp">${camp==='ombre'?ui.badge('Clan Ombre','ombre','Ombre'):ui.badge('Clan Immortel','neutral','Immortel')}</span>`);
    const unread=ER2.navCount?ER2.navCount('stats/reports'):0;
    root.innerHTML=`${unread?`<a class="rp-banner" href="#/stats/reports">${unread} remontée${unread>1?'s':''} des chefs à lire<span aria-hidden="true">›</span></a>`:''}<div class="cols evcols">
      <section class="card evlist" aria-label="Événements">
        <div class="evhead"><span class="eyebrow" data-x="count"></span><span data-x="range"></span></div>
        <div class="evtblwrap"><table class="evtbl">
          <thead><tr><th>Événement</th><th class="ev-d">Date</th><th>Visibilité</th><th>Lien</th><th class="ev-a"><span class="sr">Actions</span></th></tr></thead>
          <tbody data-x="rows"></tbody></table></div>
        <p class="hint evempty" data-x="empty" hidden></p>
      </section>
      <section class="card evcreate only-desktop" aria-labelledby="evcreateT"><h2 class="ct" id="evcreateT">Créer un événement</h2><div data-x="form"></div></section>
    </div>
    <button type="button" class="btn main evnew only-mobile" data-x="new">Créer un événement</button>`;
    const x=n=>$(`[data-x=${n}]`,root);
    const today=info.today||todayIso();
    let list=info.events;
    const shown=()=>{
      if(range==='past')return list.filter(e=>e.date<today).reverse();
      if(range==='all')return list.filter(e=>e.date>=today);
      return list.filter(e=>e.date>=today&&e.date<=addDays(today,21));
    };
    x('range').replaceWith(ui.seg(RANGES,range,{attr:'data-range',label:'Période',onPick:id=>{range=id;draw()}}));
    function draw(){
      const rows=shown();
      x('rows').innerHTML=rows.map(e=>rowHtml(e,today)).join('');
      x('empty').hidden=rows.length>0;
      x('empty').textContent=range==='past'?'Aucun événement ces 7 derniers jours.':'Aucun événement prévu sur cette période. Crée-en un.';
      const n=rows.filter(e=>!e.cancelled).length;
      x('count').textContent=`${n} événement${n>1?'s':''}${range==='past'?' passé'+(n>1?'s':''):' à venir'}`;
    }
    async function refresh(){
      try{const j=await api('eventsAdmin');list=j.events;draw()}catch(e){ui.toast(e.message,'err')}
    }
    draw();
    createForm(x('form'),info);
    x('new').addEventListener('click',()=>{
      const s=ui.sheet({title:'Créer un événement',body:(b,close)=>createForm(b,info,()=>close(true))});
      s.el.classList.add('evsheet');
    });
    x('rows').addEventListener('click',async ev=>{
      const b=ev.target.closest('[data-a]');if(!b)return;
      const e=list.find(a=>a.key===b.closest('tr[data-ev]').dataset.ev);if(!e)return;
      if(b.dataset.a==='menu')return actionsMenu(e,refresh);
      if(b.dataset.a==='copy')return copyText(linkUrl(e.tok),'Lien copié');
      if(b.dataset.a==='gen'){
        b.disabled=true;
        try{const j=await api('genLink',{event:e.key});e.tok=j.tok;e.hasTok=true;draw();await copyText(linkUrl(j.tok),'Lien créé et copié')}
        catch(x){ui.toast(x.message,'err');b.disabled=false}
      }
    });
  }

  /* ---------- Remontées des chefs (remarques envoyées après une GdO ou un Rite) ---------- */
  let repFilter=null;   // 'unread' | 'all' ; null : non lues s'il y en a, sinon toutes
  let repMode='list';   // 'list' (par GdO) | 'stats'
  // Lignes produites par la relecture des captures (actions/group.php) : comptées par type dans les statistiques
  const REP_KINDS=[
    {k:'group',label:'Pas dans le bon groupe',re:/^(.+?) n'est pas dans le bon groupe$/},
    {k:'unknown',label:'Pseudo non reconnu',re:/^« (.+?) » : pseudo non reconnu/},
  ];
  /** Lignes d'une remarque : [{k, who}] ; une ligne libre compte comme « autre ». */
  function repLines(r){
    return String(r.text||'').split('\n').map(l=>l.trim()).filter(l=>l&&!/^Capture .+ :$/.test(l)).map(l=>{
      for(const t of REP_KINDS){const m=l.match(t.re);if(m)return{k:t.k,who:m[1].replace(/ \(pas dans le clan\)$/,'').trim()}}
      return{k:'other',who:''};
    });
  }
  const plural=(n,w)=>`${n} ${w}${n>1?'s':''}`;
  /** Statistiques sur les remontées (toutes, lues ou non). */
  function repStats(list){
    if(!list.length)return'<p class="hint rp-empty">Aucune remarque des chefs pour le moment.</p>';
    const byDate=new Map(), byTeam=new Map(), who=new Map(), kinds={group:0,unknown:0,other:0};
    const nTeams=(ER2.ctx&&ER2.ctx.data&&(ER2.ctx.data.teams||[]).length)||0;
    for(const r of list){
      const d=byDate.get(repEvKey(r))||{n:0,unread:0,teams:new Set(),lines:0,date:r.date,kind:repKind(r)};
      d.n++;if(!r.read)d.unread++;d.teams.add(r.t);
      const t=byTeam.get(r.t)||{n:0,dates:new Set(),last:'',chief:r.n||'',teamName:r.teamName||''};
      t.n++;t.dates.add(repEvKey(r));if(r.date>=t.last){t.last=r.date;t.chief=r.n||t.chief}
      for(const l of repLines(r)){
        kinds[l.k]++;d.lines++;
        if(l.who){const w=who.get(l.who.toLowerCase())||{n:l.who,c:0,dates:new Set(),k:l.k};w.c++;w.dates.add(repEvKey(r));who.set(l.who.toLowerCase(),w)}
      }
      byDate.set(repEvKey(r),d);byTeam.set(r.t,t);
    }
    const dates=[...byDate.entries()].sort((a,b)=>b[1].date.localeCompare(a[1].date)||a[1].kind.localeCompare(b[1].kind));
    const teams=[...byTeam.entries()].sort((a,b)=>b[1].n-a[1].n||a[0].localeCompare(b[0],'fr',{numeric:true}));
    const players=[...who.values()].sort((a,b)=>b.dates.size-a.dates.size||b.c-a.c||a.n.localeCompare(b.n,'fr'));
    const kpi=(l,v,cls)=>`<div class="kpi${cls?' '+cls:''}"><span class="kl">${l}</span><span class="kv">${v}</span></div>`;
    return `<div class="kpis rp-kpis">
        ${kpi('Remontées',list.length)}${kpi('Événements concernés',dates.length,'cream')}
        ${kpi('Équipes ayant remonté',byTeam.size+(nTeams?` <em>/ ${nTeams}</em>`:''),'cream')}${kpi('Joueurs signalés',players.length)}
      </div>
      <h3 class="rp-h">Par GdO / Rite</h3>
      <div class="tblwrap"><table class="grid rp-st"><thead><tr><th>Événement</th><th class="num">Remontées</th><th class="num">Équipes</th><th class="num">Non lues</th><th class="opt">Équipes concernées</th></tr></thead><tbody>
        ${dates.map(([k,d])=>`<tr><td>${d.kind} · ${esc(ui.fmtDay(d.date))}</td><td class="num">${d.n}</td><td class="num">${d.teams.size}${nTeams?`<span class="muted"> / ${nTeams}</span>`:''}</td><td class="num">${d.unread||'<span class="muted">0</span>'}</td><td class="opt">${[...d.teams].sort((a,b)=>a.localeCompare(b,'fr',{numeric:true})).map(esc).join(', ')}</td></tr>`).join('')}
      </tbody></table></div>
      <h3 class="rp-h">Types de remarques</h3>
      <div class="rp-kinds">${[['group','Pas dans le bon groupe'],['unknown','Pseudo non reconnu'],['other','Remarque libre']].map(([k,l])=>`<span class="rp-kind"><b>${kinds[k]}</b> ${l}</span>`).join('')}</div>
      <h3 class="rp-h">Par équipe</h3>
      <div class="tblwrap"><table class="grid rp-st"><thead><tr><th>Équipe</th><th class="num">Remontées</th><th class="num">Événements</th><th>Dernière</th><th class="opt">Chef</th></tr></thead><tbody>
        ${teams.map(([t,o])=>`<tr><td>${esc(t)}${o.teamName?` <span class="muted">· ${esc(o.teamName)}</span>`:''}</td><td class="num">${o.n}</td><td class="num">${o.dates.size}</td><td>${esc(ui.fmtDay(o.last))}</td><td class="opt">${esc(o.chief||'—')}</td></tr>`).join('')}
      </tbody></table></div>
      <h3 class="rp-h">Joueurs signalés</h3>
      ${players.length?`<p class="hint rp-help">Nommés dans les remarques (relecture des captures), le plus souvent signalés d'abord.</p>
      <div class="tblwrap"><table class="grid rp-st"><thead><tr><th>Joueur</th><th>Motif</th><th class="num">Événements</th><th class="num">Fois</th></tr></thead><tbody>
        ${players.map(w=>`<tr><td><b>${esc(w.n)}</b></td><td>${w.k==='unknown'?'Pseudo non reconnu':'Pas dans le bon groupe'}</td><td class="num">${w.dates.size}</td><td class="num">${w.c}</td></tr>`).join('')}
      </tbody></table></div>`:'<p class="hint">Aucun joueur nommé dans les remarques.</p>'}`;
  }
  const repWhen=ts=>{const d=new Date(ts*1000),p=x=>String(x).padStart(2,'0');return `${p(d.getDate())}/${p(d.getMonth()+1)} à ${p(d.getHours())}:${p(d.getMinutes())}`};
  const repDay=dt=>{const s=ui.fmtDay(dt);return s.charAt(0).toLowerCase()+s.slice(1)};
  // Événement d'une remontée : GdO ou Rite (anciennes remontées sans type : GdO)
  const repKind=r=>r&&r.type==='r'?'Rite':'GdO';
  const repEvKey=r=>r.event||('g-'+r.date);
  /** Nombre de non lues : vue admin (badge des onglets), mis à jour après chaque action. */
  const setUnread=n=>{const c=ER2.ctx;if(c&&c.data)c.data.reportsUnread=n;ER2.drawChrome()};
  // Pastille des non lues : onglet Statistiques et sous-onglet « Remontées » (Événements quand il est affiché)
  // Membres : joueurs qui ont oublié leur mot de passe (accès à redonner)
  ER2.navCount=id=>(id==='members'||id==='members/list')?((ER2.ctx&&ER2.ctx.data&&ER2.ctx.data.recov)||[]).length
    :(id==='stats'||id==='stats/reports'||(id==='events'&&!ER2.hidden.has('view:events')))&&ER2.ctx&&ER2.ctx.data?(+ER2.ctx.data.reportsUnread||0):0;

  function repItem(r){
    const team=`Équipe ${r.t}${r.teamName?' · '+r.teamName:''}`;
    return `<li class="rp-item${r.read?'':' unread'}" data-id="${esc(r.id)}">
      <div class="rp-head"><div class="rp-who"><b>${esc(team)}</b><span>Chef : ${esc(r.n||'?')} · ${repKind(r)} du ${esc(repDay(r.date))}</span></div>
        ${r.read?ui.badge('Lue','line'):ui.badge('Non lue','gold')}</div>
      <p class="rp-txt">${esc(r.text)}</p>
      <p class="rp-meta">Envoyée le ${esc(repWhen(r.ts))}${r.read&&r.readBy?` · lue par ${esc(r.readBy)}`:''}</p>
      ${r.reply?`<div class="rp-reply"><span>Réponse${r.replyBy?' de '+esc(r.replyBy):''}</span><p>${esc(r.reply)}</p></div>`:''}
      <div class="rp-acts">${r.read?'<button type="button" class="btn small" data-a="unread">Marquer non lue</button>':'<button type="button" class="btn small main" data-a="read">Marquer comme lue</button>'}
        <button type="button" class="btn small" data-a="reply">${r.reply?'Modifier la réponse':'Répondre'}</button>
        ${(ER2.ctx&&ER2.ctx.data&&(ER2.ctx.data.teams||[]).some(x=>x.t===r.t))?`<a class="btn small rp-go" href="#/members/groups?focus=${encodeURIComponent(r.t)}" title="Ouvrir le groupe ${esc(r.t)} dans Membres et groupes"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 9h6.5M17.5 6l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Voir le groupe ${esc(r.t)}</a>`:''}</div>
    </li>`;
  }

  async function reportsView(root){
    root.innerHTML='<div class="skel-page" aria-busy="true"><div class="skeleton"></div></div>';
    let list;
    try{const j=await api('reportsList',{});list=j.reports;setUnread(j.unread)}
    catch(x){root.innerHTML=`<div class="card err">${esc(x.message)}</div>`;return}
    if(repFilter===null)repFilter=list.some(r=>!r.read)?'unread':'all';
    root.innerHTML=`<section class="card rp-card" aria-label="Remontées des chefs">
      <div class="rp-bar"><div><h2 class="ct">Remontées des chefs</h2><p class="hint rp-help">Remarques des chefs d'équipe après une GdO ou un Rite. Elles restent visibles par leur auteur, avec l'état « Lue ».</p></div><div class="rp-tools"><span data-x="mode"></span><span data-x="filter"></span></div></div>
      <p class="eyebrow" data-x="count"></p>
      <ul class="rp-list" data-x="list"></ul>
      <div class="rp-stats" data-x="stats" hidden></div>
      <p class="hint rp-empty" data-x="empty" hidden></p>
    </section>`;
    const x=n=>$(`[data-x=${n}]`,root);
    const filt=ui.seg([{id:'unread',label:'Non lues'},{id:'all',label:'Toutes'}],repFilter,{attr:'data-filter',label:'Filtre',onPick:id=>{repFilter=id;draw()}});
    x('filter').replaceWith(filt);
    x('mode').replaceWith(ui.seg([{id:'list',label:'Par événement',short:'Liste'},{id:'stats',label:'Statistiques',short:'Stats'}],repMode,{attr:'data-mode',label:'Affichage',onPick:id=>{repMode=id;draw()}}));
    function draw(){
      const unread=list.filter(r=>!r.read).length;
      const stats=repMode==='stats';
      filt.hidden=stats;x('list').hidden=stats;x('stats').hidden=!stats;
      x('count').textContent=`${unread} non lue${unread>1?'s':''} · ${list.length} au total`;
      if(stats){x('stats').innerHTML=repStats(list);x('empty').hidden=true;return}
      // Rangées par GdO / Rite (le plus récent d'abord) ; dans un événement, non lues puis plus récentes
      const rows=(repFilter==='unread'?list.filter(r=>!r.read):list.slice()).sort((a,b)=>String(b.date).localeCompare(String(a.date))||repKind(a).localeCompare(repKind(b))||repEvKey(a).localeCompare(repEvKey(b))||(a.read-b.read)||(b.ts-a.ts));
      let html='',cur=null;
      for(const r of rows){
        if(repEvKey(r)!==cur){
          cur=repEvKey(r);
          const same=rows.filter(o=>repEvKey(o)===cur), un=same.filter(o=>!o.read).length;
          html+=`<li class="rp-day"><h3>${repKind(r)} du ${esc(repDay(r.date))}</h3><span>${plural(same.length,'remontée')}${un?` · ${un} non lue${un>1?'s':''}`:''}</span></li>`;
        }
        html+=repItem(r);
      }
      x('list').innerHTML=html;
      x('empty').hidden=rows.length>0;
      x('empty').textContent=repFilter==='unread'&&list.length?'Tout est lu. Choisis « Toutes » pour revoir les remarques.':'Aucune remarque des chefs pour le moment.';
    }
    const update=j=>{const i=list.findIndex(r=>r.id===j.report.id);if(i>=0)list[i]=j.report;setUnread(j.unread);draw()};
    draw();
    x('list').addEventListener('click',async ev=>{
      const b=ev.target.closest('[data-a]');if(!b)return;
      const r=list.find(a=>a.id===b.closest('[data-id]').dataset.id);if(!r)return;
      if(b.dataset.a==='reply'){
        let ta;
        const v=await ui.sheet({title:'Répondre au chef',
          html:`<p class="hint">${esc('Équipe '+r.t+' · '+(r.n||'?'))}</p><p class="rp-txt rp-quote">${esc(r.text)}</p>
            <label class="field"><span>Ta réponse (visible par le chef)</span><textarea rows="3" maxlength="300" class="rp-ta"></textarea></label>`,
          body:bd=>{ta=$('textarea',bd);ta.value=r.reply||'';ta.focus()},
          actions:[{label:'Annuler',value:false},{label:'Envoyer la réponse',value:true,kind:'main'}]}).done;
        if(v!==true)return;
        try{update(await api('reportReply',{id:r.id,text:ta.value}));ui.toast(ta.value.trim()?'Réponse envoyée':'Réponse effacée')}
        catch(x){ui.toast(x.message,'err')}
        return;
      }
      b.disabled=true;
      try{update(await api('reportMark',{id:r.id,read:b.dataset.a==='read'}));ui.toast(b.dataset.a==='read'?'Remarque marquée comme lue':'Remarque marquée non lue')}
      catch(x){b.disabled=false;ui.toast(x.message,'err')}
    });
  }

  ER2.subs.register('events','upcoming',{label:'À venir',order:10,render:upcoming});
  ER2.subs.register('stats','reports',{label:'Remontées des chefs',short:'Remontées',order:15,render:reportsView});
  ER2.eventsPartsText=partsText;
})();
