'use strict';
// Officiers > Placement : écran « Membres & équipes » de la V1, en équipes PERMANENTES, dans le style V2.
// À gauche, les membres du clan (ajout d'un joueur, recherche, filtre, anciens membres) ; à droite, la grille des équipes.
// Glisser-déposer par la poignée ⠿ (souris) ou menu d'équipe de chaque ligne (téléphone). Tout s'enregistre aussitôt.
// Actions serveur existantes seulement (droits officiers) :
//   ajout → addMember · équipe (menu, glisser, ✕, liste « Ajouter un membre sans équipe ») → move
//   ♛ → setLeader (un seul chef par équipe : teams[t].leader) ; ♛ sur le chef actuel → setChief {chief:false}
//   pseudo, classe → updateMember · 🗑 → removeMember (historique conservé) · Réintégrer → restoreMember
// Le placement PAR ÉVÉNEMENT (plus bas dans ce fichier, sous-vue « event ») est masqué, code conservé :
// ER2.hidden.add('sub:placement:event') dans officiers.js. Retirer cette ligne le réaffiche (onglet « Événement »).

const PLV={q:'',f:'all',fold:null}; // recherche, filtre et liste repliée (téléphone), gardés d'un affichage à l'autre
const plvMobile=()=>matchMedia('(max-width:759px)').matches;

function placementTeams(v,ctx){
  if(PLV.fold===null)PLV.fold=plvMobile();
  // Ancienne adresse d'un placement d'événement (#/placement/<clé>, #/placement/event/…) : on affiche les équipes
  const p0=(ER2.route.param||'').split('/')[0];
  if(ER2.route.view==='placement'&&p0&&p0!=='teams')history.replaceState(null,'',location.pathname+location.search+'#/placement');

  const D=()=>ctx.data;
  const get=id=>D().members.find(m=>m.id===id);
  const act=()=>D().members.filter(m=>m.a);
  const teams=()=>D().teams;
  const inTeam=t=>act().filter(m=>m.team===t);
  /** Chef de l'équipe t (teams[t].leader), seulement s'il est actif et dans l'équipe. */
  const lead=t=>{const x=teams().find(y=>y.t===t), m=x&&x.leader&&get(x.leader);return m&&m.a&&m.team===t?m.id:null};
  const matches=(m,q)=>!q||[m.n,m.o,m.k].some(s=>norm(s).includes(q));

  /* ---------- gabarits ---------- */
  const teamOpts=cur=>`<option value=""${cur?'':' selected'}>Aucune</option>`+teams().map(x=>
    `<option value="${esc(x.t)}"${x.t===cur?' selected':''}>${esc(x.t)} (${inTeam(x.t).length})</option>`).join('');
  const grip=m=>`<span class="grip" draggable="true" data-drag="${esc(m.id)}" title="Glisser pour déplacer" aria-hidden="true">⠿</span>`;
  // Écriture en jeu (o) ou ancien pseudo (k) sous le pseudo, quand elle diffère
  const alias=m=>{const a=[m.o,m.k].find(s=>s&&s!==m.n);return a?`<span class="alias" title="Écriture en jeu">${esc(a)}</span>`:''};
  const nameCell=m=>`<div class="nm"><span class="nm-l">${ER2.classIcon(m.c)}<input type="text" data-f="n" value="${esc(m.n)}" maxlength="30" aria-label="Pseudo de ${esc(m.n)}" autocomplete="off" spellcheck="false"></span>${alias(m)}</div>`;
  const fields=m=>`<select data-f="c" aria-label="Classe de ${esc(m.n)}">${CLASSES[m.c]?'':'<option value="" selected>—</option>'}${classOpts(m.c)}</select>`+
    `<select data-f="t" aria-label="Équipe de ${esc(m.n)}" title="Déplacer vers une équipe">${teamOpts(m.team)}</select>`;
  const teamLabel=x=>`Équipe ${esc(x.t)}${x.name?' · '+esc(x.name):''}`;

  v.innerHTML=`<p class="hint plv-hint"><span class="l-long">Glisse un membre par la poignée ⠿ vers une équipe (ou vers la liste pour le retirer du groupe), ou utilise le menu d'équipe sur sa ligne.</span><span class="l-short">Choisis l'équipe d'un membre dans le menu de sa ligne.</span> ✕ = retirer du groupe · 🗑 = retirer du clan (l'historique est conservé) · ♛ = chef. Tout est enregistré automatiquement.</p>
    <div class="plv">
      <aside class="card plv-list" data-drop="" aria-label="Membres du clan">
        <h2 class="ct plv-lh"><button type="button" class="plv-fold" data-x="fold" aria-expanded="true"><span>Membres du clan</span><small class="plv-lc" data-x="hcount"></small><span class="plv-chev" aria-hidden="true">▾</span></button></h2>
        <div class="plv-lbody">
          <form class="plv-new" data-x="new" novalidate>
            <strong>＋ Ajouter un joueur</strong>
            <input type="text" name="n" placeholder="Pseudo du joueur" maxlength="30" aria-label="Pseudo du nouveau joueur" autocomplete="off" spellcheck="false">
            <select name="c" aria-label="Classe du nouveau joueur">${classOpts('B')}</select>
            <select name="team" aria-label="Équipe du nouveau joueur"></select>
            <button class="btn main" type="submit">Ajouter</button>
          </form>
          <div class="plv-tools">
            <input type="search" data-x="q" placeholder="Rechercher un membre…" aria-label="Rechercher un membre" autocomplete="off" value="${esc(PLV.q)}">
            <select data-x="f" aria-label="Filtrer la liste"></select>
            <span class="plv-count" data-x="count" aria-live="polite"></span>
          </div>
          <div class="plv-mlist" data-x="mlist"></div>
        </div>
      </aside>
      <div class="plv-main"><p class="hint plv-25" data-x="intro">Guerre des ombres en <b>25 contre 25</b> dès le 24 décembre : chaque bataille réunit trois équipes de 8, plus son chef de bataille (le 25<sup>e</sup>).</p>
      <div class="plv-grid" data-x="teams"></div></div>
    </div>`;
  const list=$('.plv-list',v), mlist=$('[data-x=mlist]',v), grid=$('[data-x=teams]',v), form=$('[data-x=new]',v);

  /* ---------- dessin ---------- */
  function drawSelects(){
    const tl=teams(), fs=$('[data-x=f]',v), nt=form.team, t0=nt.value;
    if(PLV.f.startsWith('t:')&&!tl.some(x=>'t:'+x.t===PLV.f))PLV.f='all';
    fs.innerHTML='<option value="all">Tous les membres</option><option value="none">Sans équipe</option><option value="in">En équipe</option>'+
      tl.map(x=>`<option value="t:${esc(x.t)}">${teamLabel(x)}</option>`).join('')+'<option value="ex">Anciens membres</option>';
    fs.value=PLV.f;
    nt.innerHTML='<option value="">Sans équipe</option>'+tl.map(x=>`<option value="${esc(x.t)}">${teamLabel(x)} (${inTeam(x.t).length})</option>`).join('');
    nt.value=tl.some(x=>x.t===t0)?t0:'';
  }
  function drawList(){
    const all=D().members, a=all.filter(m=>m.a), ex=all.filter(m=>!m.a), f=PLV.f, q=norm(PLV.q.trim());
    const keep=m=>f==='all'||f==='ex'||(f==='none'&&!m.team)||(f==='in'&&!!m.team)||f==='t:'+m.team;
    const rows=(f==='ex'?ex:a).filter(m=>keep(m)&&matches(m,q)).sort(byName);
    // En recherche, les anciens membres correspondants sont aussi proposés (pour les réintégrer)
    const old=f!=='ex'&&q?ex.filter(m=>matches(m,q)).sort(byName):[];
    const former=m=>`<div class="plv-former" data-id="${esc(m.id)}"><span>${ER2.classIcon(m.c,{deco:1})}<b>${esc(m.n)}</b> · ${esc(CLASSES[m.c]||'')} · ancien${m.x?' depuis le '+esc(String(m.x).split('-').reverse().join('/')):''}</span>
      <button type="button" class="btn small" data-a="restore">Réintégrer</button></div>`;
    const row=m=>`<div class="plv-row" data-id="${esc(m.id)}">${grip(m)}${nameCell(m)}${fields(m)}
      <button type="button" class="btn danger small plv-del" data-a="remove" title="Retirer du clan (l'historique est conservé)" aria-label="Retirer ${esc(m.n)} du clan">🗑</button></div>`;
    mlist.innerHTML=(f==='ex'?rows.map(former):rows.map(row)).concat(old.map(former)).join('')||'<div class="empty">Aucun membre trouvé.</div>';
    const none=a.filter(m=>!m.team).length;
    $('[data-x=count]',v).textContent=`${rows.length} affiché${rows.length>1?'s':''} · ${a.length} membre${a.length>1?'s':''}, dont ${none} sans équipe`;
    $('[data-x=hcount]',v).textContent=`${a.length} · ${none} sans équipe`;
  }
  /** En-tête d'un bloc de 25 : effectif et chef de bataille, choisi parmi les joueurs des trois équipes. */
  function battleHead(x){
    const ms=act().filter(m=>(m.team||'').startsWith(x.b+'.')).sort((a,b)=>a.team.localeCompare(b.team)||byName(a,b)), n=ms.length;
    return `<header class="plv-bh"><h2 class="ct">Bataille ${esc(x.b)}</h2><small class="plv-cnt${n<25?' low':n>25?' high':''}" title="25 joueurs par bataille">${n}/25</small>
      <label class="plv-b"><span>Chef de bataille</span><select data-bat="${esc(x.b)}" aria-label="Chef de la bataille ${esc(x.b)}"><option value="">Pas de chef</option>${ms.map(m=>`<option value="${esc(m.id)}"${m.id===x.leader?' selected':''}>${esc(m.n)} · ${esc(m.team)}</option>`).join('')}</select></label></header>`;
  }
  function drawBoard(){
    const q=norm(PLV.q.trim()), free=act().filter(m=>!m.team).sort(byName);
    const card=x=>{
      const l=lead(x.t), ms=inTeam(x.t).sort((a,b)=>(b.id===l)-(a.id===l)||byName(a,b)), n=ms.length, sz=ER2.teamSize(D(),x.t);
      return `<section class="team plv-team" data-t="${esc(x.t)}" data-drop="${esc(x.t)}">
        <h3><span class="plv-tn">Équipe ${esc(x.t)}${x.name?`<span class="plv-gn">${esc(x.name)}</span>`:''}</span><small class="plv-cnt${n<sz?' low':n>sz?' high':''}" title="${sz===8?'8 joueurs par équipe':'8 joueurs et le chef de bataille'}">${n}/${sz}</small><button type="button" class="plv-edit" data-a="editTeam" title="Modifier le nom et le chef" aria-label="Modifier l'équipe ${esc(x.t)}">✎</button></h3>
        ${ms.map(m=>{const on=m.id===l;return `<div class="plv-row${on?' lead':''}${q&&matches(m,q)?' hit':''}" data-id="${esc(m.id)}">${grip(m)}
          <button type="button" class="star${on?' on':''}" data-a="leader" aria-pressed="${on}" title="${on?'Chef d\'équipe (clique pour retirer le rôle)':'Nommer chef d\'équipe'}" aria-label="${on?'Retirer le rôle de chef à':'Nommer chef'} ${esc(m.n)}">♛</button>
          ${nameCell(m)}${fields(m)}
          <button type="button" class="btn small xb plv-x" data-a="unassign" title="Retirer du groupe" aria-label="Retirer ${esc(m.n)} du groupe">✕</button></div>`}).join('')||'<div class="empty">Glisse un membre ici</div>'}
        <div class="plv-add"><select data-add aria-label="Ajouter un membre à l'équipe ${esc(x.t)}"${free.length?'':' disabled'}>
          <option value="">${free.length?'＋ Ajouter un membre sans équipe…':'Aucun membre sans équipe'}</option>
          ${free.map(m=>`<option value="${esc(m.id)}">${esc(m.n)} – ${esc(CLASSES[m.c]||'')}</option>`).join('')}</select></div>
      </section>`;
    };
    // Format 25 contre 25 : un bloc par bataille (8, 4, 2, 1), ses trois équipes dedans
    const battles=D().battles||[], of=x=>battles.find(b=>x.t.startsWith(b.b+'.'));
    const rest=teams().filter(x=>!of(x));
    $('[data-x=intro]',v).hidden=!battles.length;
    grid.innerHTML=battles.map(b=>{const l=teams().filter(x=>of(x)===b);
      return l.length?`<section class="plv-battle" data-b="${esc(b.b)}" aria-label="Bataille ${esc(b.b)}">${battleHead(b)}<div class="plv-bteams">${l.map(card).join('')}</div></section>`:''}).join('')
      +(rest.length?`<div class="plv-bteams">${rest.map(card).join('')}</div>`:'');
  }
  const applyFold=()=>{list.classList.toggle('folded',!!PLV.fold);$('[data-x=fold]',v).setAttribute('aria-expanded',String(!PLV.fold))};
  /** Redessine sans perdre le défilement de la liste ni le champ en cours de saisie (src : champ qui vient d'être enregistré). */
  function draw(src){
    const a=document.activeElement, host=a&&v.contains(a)&&a.dataset.f&&a.closest('[data-id]');
    const keep=host?{zone:a.closest('.plv-list')?'.plv-list':'.plv-grid',id:host.dataset.id,f:a.dataset.f,val:a!==src&&a.tagName==='INPUT'?a.value:null}:null;
    const top=mlist.scrollTop;
    drawSelects();drawList();drawBoard();
    mlist.scrollTop=top;
    if(keep){
      const el=$(`${keep.zone} [data-id="${CSS.escape(keep.id)}"] [data-f="${keep.f}"]`,v);
      if(el){if(keep.val!==null)el.value=keep.val;el.focus({preventScroll:true})}
    }
  }

  /* ---------- enregistrement (une écriture à la fois) ---------- */
  let chain=Promise.resolve();
  const op=(action,payload,src)=>chain=chain.then(async()=>{
    setStatus('Enregistrement…');
    let j=null;
    try{j=await api(action,payload);setStatus('✓ Enregistré','ok')}
    catch(e){setStatus('⚠ '+e.message,'err');ui.toast(e.message,'err')}
    // Réponse = vue officiers complète (sauf « move ») ; sinon, ou après une erreur, on relit pour afficher l'état réel
    try{if(j&&Array.isArray(j.members))ctx.data=j;else await ctx.reload()}catch(e){}
    if(v.isConnected)draw(src);
    return j;
  });
  /** Nom d'affichage, nom technique et chef (feuille de off-members.js), envoyés à leur tour dans la file d'écriture. */
  const editTeam=t=>offGroupSheet(ctx,t,(...a)=>{const r=chain.then(()=>api(...a));chain=r.catch(()=>{});return r},j=>{
    ctx.data=j;ui.toast('Groupe enregistré');
    if(!v.isConnected)return;
    draw();
    const b=$(`.plv-team[data-t="${CSS.escape(t)}"] .plv-edit`,v);if(b)b.focus({preventScroll:true});
  });
  const move=(id,team)=>{const m=get(id);if(m&&m.a&&m.team!==team)op('move',{id,team})};

  /* ---------- événements ---------- */
  v.addEventListener('click',async e=>{
    if(e.target.closest('[data-x=fold]')){if(plvMobile()){PLV.fold=!PLV.fold;applyFold()}return}
    const b=e.target.closest('button[data-a]');if(!b)return;
    if(b.dataset.a==='editTeam')return editTeam(b.closest('[data-t]').dataset.t);
    const host=b.closest('[data-id]'), m=host&&get(host.dataset.id), a=b.dataset.a;if(!m)return;
    if(a==='unassign')move(m.id,'');
    else if(a==='leader'){if(lead(m.team)===m.id)op('setChief',{id:m.id,chief:false});else op('setLeader',{id:m.id})}
    else if(a==='remove'){
      if(await ui.confirm(`Retirer ${m.n} du clan ?\nSon accès est coupé tout de suite. Son historique de présence est conservé, et tu pourras le réintégrer.`,{title:'Retirer du clan',ok:'Retirer du clan',danger:true}))op('removeMember',{id:m.id});
    }
    else if(a==='restore')op('restoreMember',{id:m.id});
  });
  v.addEventListener('change',e=>{
    const el=e.target;
    if(el.matches('[data-x=f]')){PLV.f=el.value;drawList();return}
    if(el.matches('[data-bat]')){op('setBattleLeader',{battle:el.dataset.bat,id:el.value||null});return}
    if(el.matches('[data-add]')){if(el.value)move(el.value,el.closest('[data-t]').dataset.t);return}
    const f=el.dataset.f, host=f&&el.closest('[data-id]'), m=host&&get(host.dataset.id);if(!m)return;
    if(f==='t')return move(m.id,el.value);
    if(f==='n'){const n=el.value.trim();if(!n||n===m.n){el.value=m.n;return}return op('updateMember',{id:m.id,n},el)}
    if(f==='c'&&el.value)op('updateMember',{id:m.id,c:el.value},el);
  });
  v.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input[data-f=n]')){e.preventDefault();e.target.blur()}});
  v.addEventListener('input',e=>{if(e.target.matches('[data-x=q]')){PLV.q=e.target.value;drawList();drawBoard()}});
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const n=form.n.value.trim();if(!n)return form.n.focus();
    if(D().members.some(m=>!m.a&&norm(m.n)===norm(n))&&!await ui.confirm(`Un ancien membre « ${n} » existe déjà : tu peux le réintégrer avec son historique (filtre « Anciens membres »). Créer quand même un nouveau joueur ?`,{title:'Pseudo déjà connu',ok:'Créer quand même'}))return;
    const j=await op('addMember',{n,c:form.c.value,team:form.team.value});
    if(j)form.n.value='';
    form.n.focus();
  });

  /* glisser-déposer : poignée ⠿ vers une équipe, ou vers la liste pour retirer du groupe */
  let dragId=null;
  const clearOver=()=>$$('.over',v).forEach(x=>x.classList.remove('over'));
  v.addEventListener('dragstart',e=>{
    const g=e.target.closest&&e.target.closest('[data-drag]');if(!g)return;
    dragId=g.dataset.drag;
    const row=g.closest('.plv-row');
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('text/plain',dragId);
    if(row){e.dataTransfer.setDragImage(row,12,12);setTimeout(()=>row.classList.add('dragging'),0)}
  });
  v.addEventListener('dragover',e=>{
    const z=e.target.closest&&e.target.closest('[data-drop]');if(!dragId||!z)return;
    e.preventDefault();
    if(!z.classList.contains('over')){clearOver();z.classList.add('over')}
  });
  v.addEventListener('dragleave',e=>{const z=e.target.closest&&e.target.closest('[data-drop]');if(z&&!z.contains(e.relatedTarget))z.classList.remove('over')});
  v.addEventListener('drop',e=>{
    const z=e.target.closest&&e.target.closest('[data-drop]');if(!dragId||!z)return;
    e.preventDefault();clearOver();
    const id=dragId;dragId=null;move(id,z.dataset.drop);
  });
  v.addEventListener('dragend',()=>{dragId=null;clearOver();$$('.dragging',v).forEach(x=>x.classList.remove('dragging'))});

  applyFold();
  draw();
}

// Sous-vue unique visible : la vue « Placement » n'affiche alors pas d'onglets (titre « Placement »).
ER2.subs.register('placement','teams',{label:'Équipes permanentes',short:'Équipes',order:20,wide:true,render:(v,ctx)=>placementTeams(v,ctx)});


/* =====================================================================
   Placement d'un événement (écran 6, lot L5) : grille des parties, non placés, glisser-déposer, feuilles mobiles.
   Routes : #/placement/event[/<clé>] et #/placement/<clé> (lien « Ouvrir le placement » des événements).
   Toutes les données viennent de l'action « placement » (officiers) ; tout texte passe par esc().
   MASQUÉ à la demande du propriétaire (retour au fonctionnement de la V1, équipes permanentes) : ER2.hidden.add('sub:placement:event')
   dans officiers.js. Le code, les actions serveur (placement, place, assignPart, addPart, removePart, setPartLeader, placementMode,
   genLink) et les données (events.over[…].assign, placements à la volée) sont conservés ; « Où aller » et chef.html les lisent toujours.
   ===================================================================== */
const PL_ROWS=4; // mobile : membres affichés avant « Voir tout »

/** Clé d'événement demandée par la route, ou '' (le serveur choisit alors le prochain). */
function plRouteKey(){
  const r=ER2.route, s=(r.param||'').split('/');
  const k=s[0]==='event'?(s[1]||''):(s[0]==='teams'?'':s[0]);
  return k||r.query.ev||'';
}
const plPts=c=>c+' point'+(c>1?'s':'');
const plN=n=>n+' membre'+(n>1?'s':'');
/** Membres d'une partie, chef en tête puis par nom. */
const plSorted=p=>p.members.slice().sort((a,b)=>((p.leader&&p.leader.id===b.id)-(p.leader&&p.leader.id===a.id))||byName(a,b));
/** Cartes de la grille dans l'ordre des lignes (8.1, 4.1, 2.1, 1.1, 8.2…) : les lignes restent alignées. [[partie|null, colonne]] */
function plRowMajor(cols,byCol){
  const out=[], n=Math.max(0,...cols.map(c=>(byCol[c]||[]).length));
  for(let i=0;i<n;i++)for(const c of cols)out.push([(byCol[c]||[])[i]||null,c]);
  return out;
}
/** Colonne (8, 4, 2, 1) d'une partie du découpage en 12, sinon null. */
const plColOf=(p,cols)=>{const m=/^(\d+)\./.exec(p);return m&&cols.includes(+m[1])?+m[1]:null};

async function placementView(root,ctx){
  const st={root,ctx,D:null,open:new Set(),all:new Set(),acc:null,col:null,perm:new Set(),q:'',busy:false};
  root.innerHTML='<div class="skel-page" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>';
  try{st.D=await api('placement',{event:plRouteKey()})}
  catch(e){root.innerHTML=`<div class="card err">${esc(e.message)}</div>`;return}
  plBind(st);
  plDraw(st);
}

/** Titre de la vue : sur-titre date · heure, « {Libellé} : placement » (mobile : « {Libellé} »). */
function plHead(st){
  const h=st.ctx.head;if(!h)return;
  const vt=$('.vt',h), box=$('.vtitle',h), ev=st.D.event;
  if(!vt||!box)return;
  box.classList.add('pl-vtitle');
  let eb=$('.eyebrow',box);
  if(!eb){eb=document.createElement('p');eb.className='eyebrow';box.prepend(eb)}
  eb.textContent=ev?ui.fmtEvent(ev):'';
  eb.hidden=!ev;
  vt.innerHTML=ev?`<span class="l-long">${esc(ev.label)} : placement</span><span class="l-short">${esc(ev.label)}</span>`:'Placement';
}

function plDraw(st){
  const {root,D}=st;
  plHead(st);
  if(!D.event){
    root.innerHTML=`<div class="soon">${ui.badge('Aucun événement','neutral')}<h2>Rien à placer</h2><p>Aucun événement à venir. Crée-en un dans l'onglet Événements.</p><p><a class="btn" href="#/events/upcoming">Événements</a></p></div>`;
    return;
  }
  const ev=D.event, rec=D.mode==='recurring', cols=(D.layout&&D.layout.cols)||[], grid=cols.length>0, max=D.layout.max;
  const byCol={}, free=[];
  for(const p of D.parts){const c=grid?plColOf(p.p,cols):null;if(c===null)free.push(p);else(byCol[c]=byCol[c]||[]).push(p)}
  if(grid&&!cols.includes(+st.col))st.col=String(cols[0]);
  const shown=grid?(byCol[st.col]||[]).concat(free):D.parts;
  if(!st.acc||!shown.some(p=>p.p===st.acc))st.acc=shown.length?shown[0].p:null;
  const multi=D.parts.length>1;
  const chip=(m,lead)=>`<button type="button" class="pchip${lead?' lead':''}" draggable="true" data-id="${esc(m.id)}" title="${lead?'Chef · ':''}${esc(CLASSES[m.c]||'')}${m.r?' · '+esc(m.r):''}">${esc(m.n)}${m.abs?'<i class="pabs">absent</i>':''}</button>`;
  const row=(m,lead,i)=>`<li class="prow${lead?' lead':''}${i>=PL_ROWS?' extra':''}" data-id="${esc(m.id)}" draggable="true">
      <span class="pr-n"><b>${esc(m.n)}</b>${m.abs?' <i class="pabs">absent</i>':''}<small>${esc(CLASSES[m.c]||'')}</small></span>
      <button type="button" class="pr-k${lead?' on':''}" data-x="lead" title="${lead?'Retirer le rôle de chef':'Nommer chef de la partie'}" aria-label="${lead?'Retirer le rôle de chef à':'Nommer chef'} ${esc(m.n)}" aria-pressed="${lead}">♛</button>
      <button type="button" class="btn small pr-mv" data-x="move">Déplacer</button></li>`;
  const card=(p,col)=>{
    const ms=plSorted(p), n=ms.length, lim=grid?2:Infinity, open=st.open.has(p.p), all=st.all.has(p.p);
    const isLead=m=>!!(p.leader&&p.leader.id===m.id);
    const chips=ms.slice(0,lim).map(m=>chip(m,isLead(m))).join('')+(n>lim?`<button type="button" class="pchip pmore" data-x="more" aria-label="Voir les ${n} membres">+${n-lim}</button>`:'');
    const removable=!rec&&multi&&n===0;
    return `<section class="pcard${open?' open':''}${st.acc===p.p?' acc':''}${all?' all':''}${col?'':' free'}"${col?` data-col="${col}"`:''} data-part="${esc(p.p)}" data-drop="${esc(p.p)}"${rec&&p.team?` draggable="true" data-team="${esc(p.team)}"`:''}>
      <header class="pc-h" data-x="acc"><b class="pc-n${/^\d/.test(p.label)?'':' txt'}">${esc(p.label)}</b>${p.name?`<span class="pc-g">${esc(p.name)}</span>`:''}<span class="pc-c${n>max?' cap-over':''}">${plN(n)}</span>${removable?`<button type="button" class="pc-x xb" data-x="rmPart" title="Retirer cette partie" aria-label="Retirer la partie ${esc(p.label)}">✕</button>`:''}</header>
      <div class="pc-l">${p.leader?'Chef : '+esc(p.leader.n):'<span class="faint">Sans chef</span>'}</div>
      <div class="pc-chips">${n?chips:'<span class="pc-empty">Glisse un membre ici</span>'}</div>
      ${n?`<ul class="pc-rows">${ms.map((m,i)=>row(m,isLead(m),i)).join('')}</ul>`:'<p class="pc-none">Aucun membre. Touche « Non placés » pour en ajouter.</p>'}
      ${n>PL_ROWS?`<div class="pc-more"><span>+ ${n-PL_ROWS} autre${n-PL_ROWS>1?'s':''} membre${n-PL_ROWS>1?'s':''}</span><button type="button" class="lnk" data-x="all">Voir tout</button></div>`:''}
      ${open&&n>lim?'<button type="button" class="lnk pc-less" data-x="less">Réduire</button>':''}
    </section>`;
  };
  const un=D.unplaced, q=norm(st.q);
  const unChip=m=>chip(m,false).replace('class="pchip','class="pchip'+(q&&!norm(m.n).includes(q)?' hid':''));
  const opts=(D.events||[]).map(e=>`<option value="${esc(e.key)}"${e.key===ev.key?' selected':''}>${esc(ui.fmtEvent(e))} · ${esc(e.label)}${e.cancelled?' (annulé)':''}</option>`).join('');
  const backRec=!rec&&!['tw','o'].includes(ev.type);
  root.innerHTML=`<div class="pl${rec?' rec':' adhoc'}">
    <div class="pl-bar">
      <label class="pl-sel"><span class="pl-lab">Événement</span><select data-x="ev" aria-label="Événement à placer">${opts||`<option>${esc(ev.label)}</option>`}</select></label>
      <div class="pl-acts">
        ${!rec?'<button type="button" class="btn" data-x="addPart">Ajouter un groupe</button>':''}
        ${rec?'<button type="button" class="btn" data-x="swap">Échanger des parties</button>':''}
        <button type="button" class="btn main" data-x="link">Copier le lien membres</button>
      </div>
    </div>
    ${ev.cancelled?`<p class="pl-note">${ui.badge('Annulé','no')} Cet événement est annulé : le placement reste modifiable.</p>`:''}
    ${rec?`<div class="pl-warn" data-x="warn" role="note"><span><span class="l-long">Mode récurrent : déplacer un joueur modifie son <b>équipe permanente</b>.</span><span class="l-short">Déplacer un joueur change son <b>équipe permanente</b>.</span></span><button type="button" class="btn small" data-x="toAdhoc">Pour cet événement seulement</button></div>`
      :`<div class="pl-warn info" role="note"><span>Groupes à la volée : ce placement ne vaut que pour cet événement${grid?'':` (${plN(max).replace('membre','joueur')} max par partie)`}.</span>${backRec?'<button type="button" class="btn small" data-x="toRec">Revenir aux équipes permanentes</button>':''}</div>`}
    ${grid?'<div class="pl-seg"></div>':''}
    <div class="pl-main">
      <div class="pl-board">
        ${grid?`<div class="pl-cols" data-show="${esc(st.col)}">${cols.map(c=>`<h3 class="pl-ch" data-col="${c}">${plPts(c)}</h3>`).join('')}${plRowMajor(cols,byCol).map(([p,c])=>p?card(p,c):`<div class="pcard-gap" data-col="${c}"></div>`).join('')}</div>`:''}
        ${free.length?`<div class="pl-free${grid?' extra':''}">${grid?'<h3 class="pl-ch">Groupes ajoutés</h3>':''}${free.map(p=>card(p,null)).join('')}</div>`:''}
      </div>
      <aside class="card pl-un" data-drop="" aria-label="Non placés">
        <h2 class="ct">Non placés <small class="pl-cnt">${un.length}</small></h2>
        <p class="hint">Glisse un membre sur une partie, ou touche-le pour choisir sa partie.</p>
        ${un.length>12?`<input type="search" data-x="unq" placeholder="Rechercher un membre" aria-label="Rechercher un membre non placé" value="${esc(st.q)}">`:''}
        <div class="pc-chips un-chips">${un.map(unChip).join('')||'<span class="pc-empty">Tout le monde est placé.</span>'}</div>
        <p class="pl-rappel">Rappel : un joueur n'est que dans une seule partie.</p>
        <button type="button" class="btn pl-out" data-x="out">Retirer un membre</button>
      </aside>
    </div>
    <div class="pl-mfoot">
      <button type="button" class="btn main pl-unbtn" data-x="unSheet">Non placés (${un.length})</button>
      <div class="pl-macts">
        ${!rec?'<button type="button" class="btn" data-x="addPart">Ajouter un groupe</button>':'<button type="button" class="btn" data-x="swap">Échanger des parties</button>'}
        <button type="button" class="btn" data-x="link"><span class="l-long">Copier le lien membres</span><span class="l-short">Copier le lien</span></button>
      </div>
    </div>
  </div>`;
  if(grid){
    const items=cols.map(c=>({id:String(c),label:c+(c>1?' pts':' pt')}));
    $('.pl-seg',root).appendChild(ui.seg(items,st.col,{attr:'data-col',full:true,label:'Colonne de points',onPick:c=>{st.col=c;st.acc=null;plDraw(st)}}));
  }
}

/** Appel d'écriture : la réponse est la nouvelle vue de placement ; erreurs en toast (ex. « Partie complète (10) »). */
async function plCall(st,action,data,okText){
  if(st.busy)return null;
  st.busy=true;st.root.classList.add('busy');
  try{
    const j=await api(action,Object.assign({event:st.D.event.key},data||{}));
    if(j&&j.parts){const events=st.D.events;st.D=Object.assign({},j);if(!st.D.events)st.D.events=events}
    plDraw(st);
    if(okText)ui.toast(okText);
    return j;
  }catch(e){ui.toast(e.message,'err');return null}
  finally{st.busy=false;st.root.classList.remove('busy')}
}

const plFind=(st,id)=>{
  for(const p of st.D.parts){const m=p.members.find(x=>x.id===id);if(m)return {m,part:p.p}}
  const m=st.D.unplaced.find(x=>x.id===id);return m?{m,part:null}:null;
};
const plPartName=(st,part)=>{const p=st.D.parts.find(x=>x.p===part);return p?p.label+(p.name?' · '+p.name:''):'Non placés'};

/**
 * Déplace un membre (part : partie, ou null pour « Non placés »).
 * En mode récurrent, la première fois pour cet événement : « Ceci modifie son équipe permanente. [Pour cet événement seulement] ».
 */
async function plPlace(st,id,part){
  const f=plFind(st,id);if(!f)return;
  if(f.part===part)return;
  if(st.D.mode==='recurring'&&!st.perm.has(st.D.event.key)){
    const c=await ui.sheet({title:'Équipe permanente',
      html:`<p class="pl-wtxt"><b>Ceci modifie son équipe permanente.</b></p><p class="hint">${esc(f.m.n)} ira ${part?'dans le groupe qui joue la partie '+esc(plPartName(st,part)):'en « Non placés » (sans équipe)'} pour tous les prochains événements récurrents. S'il était chef de groupe, il perd ce rôle ♛.</p>`,
      actions:[{label:'Annuler',value:null},{label:'Pour cet événement seulement',value:'adhoc'},{label:'Modifier l\'équipe',value:'perm',kind:'main'}]}).done;
    if(!c)return;
    if(c==='adhoc'){if(!await plCall(st,'placementMode',{mode:'adhoc'}))return}
    else st.perm.add(st.D.event.key);
  }
  await plCall(st,'place',{id,part:part||null},part?`${f.m.n} → ${plPartName(st,part)}`:`${f.m.n} retiré de la partie`);
}

/** Feuille « Choisir sa partie » (toucher, bouton Déplacer, clic sur une puce). */
async function plPick(st,id){
  const f=plFind(st,id);if(!f)return;
  const list=st.D.parts.map(p=>({id:p.p,label:p.label+(p.name?' · '+p.name:''),sub:plN(p.members.length)+(p.members.length>=st.D.layout.max?' · complète':'')}));
  if(f.part)list.push({id:'',label:'Non placés',sub:'retirer de la partie'});
  const v=await ui.pickPart(list,{title:'Choisir sa partie',current:f.part||undefined});
  if(v===null||v===undefined)return;
  await plPlace(st,id,v||null);
}

/** Feuille de recherche dans une liste de membres ; renvoie l'id choisi. */
function plPickMember(title,list,o){
  o=o||{};
  return ui.sheet({title,html:`<input type="search" class="pl-q" placeholder="Rechercher" aria-label="Rechercher">${o.intro?`<p class="hint">${esc(o.intro)}</p>`:''}<ul class="plist pl-mlist">${list.map(x=>`<li data-n="${esc(norm(x.n))}"><button type="button" class="chev" data-id="${esc(x.id)}"><span>${esc(x.n)}${x.abs?' <i class="pabs">absent</i>':''} <small class="muted">${esc(x.sub||'')}</small></span></button></li>`).join('')||'<li class="pitem muted">Personne.</li>'}</ul>`,
    body:(b,close)=>{
      const q=$('.pl-q',b);
      q.addEventListener('input',()=>{const v=norm(q.value);$$('li[data-n]',b).forEach(li=>li.hidden=!!v&&!li.dataset.n.includes(v))});
      b.addEventListener('click',e=>{const x=e.target.closest('[data-id]');if(x)close(x.dataset.id)});
    }}).done;
}

async function plSwap(st){
  const D=st.D;
  const teams=D.teams.filter(t=>t.part);
  const r=await ui.sheet({title:'Échanger des parties',
    html:`<p class="hint">Pour cet événement seulement : le groupe choisi joue la partie choisie, et le groupe qui l'occupait prend sa place.</p>
      <label class="field"><span>Le groupe</span><select data-x="team">${teams.map(t=>`<option value="${esc(t.t)}">${esc(t.t)}${t.name?' · '+esc(t.name):''} (joue ${esc(t.part)})</option>`).join('')}</select></label>
      <label class="field"><span>joue la partie</span><select data-x="part">${D.parts.map(p=>`<option value="${esc(p.p)}">${esc(p.label)}</option>`).join('')}</select></label>`,
    actions:[{label:'Annuler',value:null},{label:'Échanger',value:'ok',kind:'main'}],
    body:b=>{const s=$('[data-x=team]',b),p=$('[data-x=part]',b);const sync=()=>{const t=teams.find(x=>x.t===s.value);if(t)p.value=t.part};s.addEventListener('change',sync);sync();st._swap=()=>({team:s.value,part:p.value})}}).done;
  if(r!=='ok'||!st._swap)return;
  const v=st._swap();
  await plCall(st,'assignPart',v,`Le groupe ${v.team} joue la partie ${v.part}`);
}

async function plLink(st){
  const base=new URL('index.html',location.href).href;
  let tok=st.D.event.tok;
  if(!tok){try{const j=await api('genLink',{event:st.D.event.key});tok=j.tok||'';st.D.event.tok=tok}catch(e){tok=''}}
  if(tok)return copyText(base+'#e='+tok,'Lien membres copié');
  await copyText(base+'#/evenements','Lien de l\'espace membre copié');
  ui.toast('Pas encore de lien pour cet événement : le lien de l\'espace membre a été copié.','info');
}

/** Écouteurs posés une fois sur la racine (le contenu est redessiné à chaque réponse). */
function plBind(st){
  const root=st.root;
  root.addEventListener('change',async e=>{
    if(e.target.matches('[data-x=ev]')){
      const key=e.target.value;
      history.replaceState(null,'','#/placement/event/'+encodeURIComponent(key));
      ER2.route.param='event/'+key;
      try{const j=await api('placement',{event:key});st.D=j;st.open.clear();st.all.clear();st.acc=null;st.q='';plDraw(st)}
      catch(err){ui.toast(err.message,'err')}
    }
  });
  root.addEventListener('input',e=>{
    if(!e.target.matches('[data-x=unq]'))return;
    st.q=e.target.value;const q=norm(st.q);
    $$('.un-chips .pchip',root).forEach(c=>c.classList.toggle('hid',!!q&&!norm(c.textContent).includes(q)));
  });
  root.addEventListener('click',async e=>{
    const t=e.target, x=t.closest('[data-x]'), card=t.closest('.pcard'), k=x&&x.dataset.x;
    if(k==='addPart'){const j=await plCall(st,'addPart',{},'Groupe ajouté');if(j&&j.added)st.acc=j.added;return}
    if(k==='swap')return plSwap(st);
    if(k==='link')return plLink(st);
    if(k==='toAdhoc'){
      if(await ui.confirm('Le placement actuel (équipes et échanges) est copié pour cet événement seulement. Les équipes permanentes ne changent plus quand tu déplaces un joueur.',{title:'Pour cet événement seulement',ok:'Passer à la volée'}))
        plCall(st,'placementMode',{mode:'adhoc'},'Placement pour cet événement seulement');
      return;
    }
    if(k==='toRec'){
      if(await ui.confirm('Le placement à la volée de cet événement sera effacé : on revient aux équipes permanentes.',{title:'Équipes permanentes',ok:'Revenir',danger:true}))
        plCall(st,'placementMode',{mode:'recurring',confirm:true},'Retour aux équipes permanentes');
      return;
    }
    if(k==='rmPart'&&card)return plCall(st,'removePart',{part:card.dataset.part},'Partie retirée');
    if(k==='more'&&card){st.open.add(card.dataset.part);return plDraw(st)}
    if(k==='less'&&card){st.open.delete(card.dataset.part);return plDraw(st)}
    if(k==='all'&&card){st.all.add(card.dataset.part);return plDraw(st)}
    if(k==='acc'&&card){st.acc=st.acc===card.dataset.part?'':card.dataset.part;return plDraw(st)}
    if(k==='lead'&&card){
      const id=t.closest('[data-id]').dataset.id, p=st.D.parts.find(z=>z.p===card.dataset.part), on=!!(p.leader&&p.leader.id===id);
      if(st.D.mode==='recurring'&&!on&&!await ui.confirm('Il devient chef de son groupe permanent (♛), pas seulement pour cet événement.',{title:'Chef de groupe',ok:'Nommer chef'}))return;
      return plCall(st,'setPartLeader',{part:card.dataset.part,id:on?null:id},on?'Rôle de chef retiré':'Chef nommé');
    }
    if(k==='move'){const r=t.closest('[data-id]');if(r)plPick(st,r.dataset.id);return}
    if(k==='out'){
      const list=[];for(const p of st.D.parts)for(const m of plSorted(p))list.push({id:m.id,n:m.n,abs:m.abs,sub:p.label});
      const id=await plPickMember('Retirer un membre',list,{intro:'Il passera dans « Non placés ».'});
      if(id)plPlace(st,id,null);
      return;
    }
    if(k==='unSheet'){
      const id=await plPickMember(`Non placés (${st.D.unplaced.length})`,st.D.unplaced.map(m=>({id:m.id,n:m.n,abs:m.abs,sub:CLASSES[m.c]||''})),{intro:'Touche un membre pour choisir sa partie. Rappel : un joueur n\'est que dans une seule partie.'});
      if(id)plPick(st,id);
      return;
    }
    const c=t.closest('.pchip[data-id]');
    if(c)plPick(st,c.dataset.id);
  });
  // Glisser-déposer HTML5 (souris) : puce → carte, puce → Non placés, carte → carte (échange, mode récurrent).
  // Au toucher, le clic ouvre la feuille « Choisir sa partie » (repli).
  let drag=null;
  const clear=()=>$$('.over',root).forEach(z=>z.classList.remove('over'));
  root.addEventListener('dragstart',e=>{
    const m=e.target.closest&&e.target.closest('[data-id]');
    const c=!m&&e.target.closest&&e.target.closest('.pcard[data-team]');
    if(!m&&!c)return;
    drag=m?{id:m.dataset.id}:{card:c.dataset.part,team:c.dataset.team};
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',drag.id||drag.card);
  });
  root.addEventListener('dragover',e=>{
    const z=e.target.closest('[data-drop]');if(!drag||!z)return;
    if(drag.card&&(!z.classList.contains('pcard')||z.dataset.part===drag.card))return;
    e.preventDefault();if(!z.classList.contains('over')){clear();z.classList.add('over')}
  });
  root.addEventListener('dragleave',e=>{const z=e.target.closest('[data-drop]');if(z&&!z.contains(e.relatedTarget))z.classList.remove('over')});
  root.addEventListener('drop',async e=>{
    const z=e.target.closest('[data-drop]');if(!drag||!z)return;
    e.preventDefault();clear();const d=drag;drag=null;
    if(d.id)return plPlace(st,d.id,z.dataset.drop||null);
    if(d.card&&z.classList.contains('pcard')&&z.dataset.part!==d.card)return plCall(st,'assignPart',{team:d.team,part:z.dataset.part},`Le groupe ${d.team} joue la partie ${z.dataset.part}`);
  });
  root.addEventListener('dragend',()=>{drag=null;clear()});
}

ER2.subs.register('placement','event',{label:'Événement',order:10,wide:true,render:(v,ctx)=>placementView(v,ctx)});
