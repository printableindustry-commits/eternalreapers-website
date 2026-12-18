'use strict';
// Officiers > Membres et groupes (écran 7, lot L6). Sous-vues : list (tableau des membres et panneau des groupes en desktop),
// groups (nom d'affichage, nom technique et chef de chaque groupe), invite (éditeur existant, invite.js).
// Accroches conservées : .member [data-a=edit], .member [data-a=invite], #dlg input[name=chief], #dlg code, .toolbar select.
const offMembersFilters={q:'',f:'all'};
let offGroupSel=null; // groupe ouvert dans le panneau « Modifier »
const OFF_RANK_LABEL={chef_clan:'Chef',chef_adjoint:'Chef adjoint',officier:'Officier'};
/** Rangs d'Ombre, du plus bas au plus haut (valeur enregistrée : 1 = Novice I … 32 = Murmure IV). */
const OMBRE_RANKS=['Novice','Adepte','Vigie','Traque-Lumière','Lame','Fantôme','Invisible','Murmure'].flatMap(n=>['I','II','III','IV'].map(r=>n+' '+r));
const ombreOpts=cur=>`<option value="">—</option>`+OMBRE_RANKS.map((l,i)=>`<option value="${i+1}"${+cur===i+1?' selected':''}>${l}</option>`).join('');
/** Repère privé des officiers (oflag) : libellé et couleur du badge. Jamais montré aux membres ni aux chefs. */
const OFF_FLAGS={surveiller:['À surveiller','gold'],degager:['À dégager','no'],virer:['À virer','no']};
const offDate=s=>s?String(s).split('-').reverse().join('/'):'';
/** Valeurs déjà saisies (suggestions des listes) : clans de Guerre des tours, clans des prêts. */
const offUsed=(ctx,f)=>[...new Set(ctx.data.members.map(f).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr',{sensitivity:'base'}));
function offLoanClans(ctx){
  const s=ctx.data.settings&&Array.isArray(ctx.data.settings.allianceClans)?ctx.data.settings.allianceClans:[];
  const l=[...s,...(ctx.data.allianceClans||[])].map(c=>typeof c==='string'?c:c&&c.name).concat(offUsed(ctx,m=>m.loan&&m.loan.clan));
  return [...new Set(l.filter(Boolean).map(String))];
}
/** Badges de la ligne : repère des officiers, prêt à un clan allié. */
function offMarks(m){
  const fl=OFF_FLAGS[m.oflag], out=[];
  if(fl)out.push(ui.badge(fl[0],fl[1]));
  if(m.loan&&m.loan.clan){
    // Prêt en cours : sans date de fin, ou fin aujourd'hui ou plus tard (date locale) ; sinon « Ancien prêt », plus discret
    const t=new Date(), today=`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
    const live=!m.loan.to||String(m.loan.to)>=today;
    const tip=(live?'Prêté à ':'Ancien prêt à ')+m.loan.clan+(m.loan.from?' du '+offDate(m.loan.from):'')+(m.loan.to?' au '+offDate(m.loan.to):'');
    out.push(live?`<span class="bdg bdg-neutral mloan" title="${esc(tip)}">Prêté · ${esc(m.loan.clan)}</span>`
      :`<span class="bdg bdg-line mloan mloan-old" title="${esc(tip)}">Ancien prêt · ${esc(m.loan.clan)}</span>`);
  }
  return out.length?`<span class="mmarks">${out.join('')}</span>`:'';
}

/* ---------- aides ---------- */
const offTeam=(ctx,t)=>ctx.data.teams.find(x=>x.t===t)||{t,name:'',tech:'',leader:null};
/** Nom affiché d'un groupe : son nom, sinon « Partie 8.1 ». */
const offTeamName=(ctx,t)=>offTeam(ctx,t).name||'Partie '+t;
const offRerolls=(ctx,id)=>ctx.data.members.filter(o=>o.a&&o.main===id);
/** Options d'équipe avec le nom du groupe (les valeurs restent les clés). */
function offTeamOptions(ctx,cur,none){
  return `<option value="">${esc(none||'Sans équipe')}</option>`+ctx.data.teams.map(tm=>`<option value="${esc(tm.t)}"${tm.t===cur?' selected':''}>${esc(tm.t)}${tm.name?' · '+esc(tm.name):''}</option>`).join('');
}
/** Badge de rôle : titre (chef, chef adjoint, officier), sinon chef de groupe, sinon membre. rank=true : classe rank-badge (une seule par ligne). */
function offRoleBadge(ctx,m,withRankClass){
  if(OFF_RANK_LABEL[m.rank])return `<span class="bdg bdg-gold${withRankClass?' rank-badge':''} r-${esc(m.rank)}">${esc(OFF_RANK_LABEL[m.rank])}</span>`;
  if(ctx.leads(m.id).length)return ui.badge('Chef groupe','gold');
  return ui.badge('Membre','neutral');
}
/** Sous-ligne : groupe (ou « Chef 8.1 » pour son chef), rerolls, compte principal. */
function offSubline(ctx,m){
  const out=[];
  if(m.team){
    const tm=offTeam(ctx,m.team);
    out.push(ctx.leads(m.id).length?`Chef ${m.team}${tm.name?' · '+tm.name:''}`:`Groupe ${tm.name||m.team}`);
  }
  const n=offRerolls(ctx,m.id).length;
  if(n)out.push(`+ ${n} reroll`);
  if(m.main){const p=ctx.get(m.main);if(p)out.push('Reroll de '+p.n+(p.a?'':' (parti du clan)'))}
  return out;
}

function offInvite(ctx,m){
  const code=ctx.codeOf(m);
  if(!code)return setStatus('Ce joueur n\'a pas de code.','err');
  // C'est toujours le message enregistré qui est copié
  const chief=!!inviteChiefTeam(ctx.data,m);
  copyText(inviteFor(ctx.data,m,code),
    (chief?inviteDraftChef:inviteDraft)===null?(chief?'Message de chef de guerre copié, envoie-le en message privé':'Invitation copiée, envoie-la en message privé'):'Invitation copiée (version enregistrée, tes changements ne le sont pas)');
}

/* ---------- accès : code d'activation (pin) puis Mot de passe choisi par la personne (lidOn, jamais montré) ---------- */
/** Confirmation avant de régénérer un code d'activation (le mot de passe est effacé, toutes les sessions coupées). */
function offConfirmNewCode(m){
  return ui.confirm(`Régénérer un code d'activation pour ${m.n} ?\n${m.lidOn?'Son mot de passe ne marchera plus. ':''}${m.pin?'L\'ancien code ne marchera plus. ':''}Tous ses appareils seront déconnectés : la personne devra choisir un nouveau mot de passe.`,
    {title:'Régénérer un code d\'activation',ok:'Régénérer le code',danger:true});
}
const OFF_NEWCODE_MSG='Nouveau code d\'activation créé. Envoie-le au joueur : la personne devra choisir un nouveau mot de passe.';

/* ---------- menu « Code actif » / « Mot de passe choisi » : copier, inviter, régénérer, ouvrir la fiche ---------- */
let offAccClose=null;
function offAccessMenu(ctx,m,btn){
  if(offAccClose)offAccClose();
  const menu=document.createElement('div');
  menu.className='accmenu';menu.setAttribute('role','menu');
  menu.innerHTML=(m.pin?`<div class="amh"><b>${esc(m.n)}</b><code>${esc(ctx.codeOf(m))}</code></div>
    <button type="button" role="menuitem" data-m="copy">Copier le code</button>
    <button type="button" role="menuitem" data-m="invite">Copier l'invitation</button>`
    :`<div class="amh"><b>${esc(m.n)}</b><small>Mot de passe choisi${m.lidTs?' le '+esc(offDate(m.lidTs)):''}</small></div>`)+`
    <button type="button" role="menuitem" data-m="new" class="danger">Régénérer un code d'activation</button>
    <button type="button" role="menuitem" data-m="edit">Ouvrir la fiche</button>`;
  document.body.appendChild(menu);
  const r=btn.getBoundingClientRect(), w=menu.offsetWidth, h=menu.offsetHeight;
  menu.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+'px';
  menu.style.top=(r.bottom+4+h>innerHeight-8?Math.max(8,r.top-h-4):r.bottom+4)+'px';
  btn.setAttribute('aria-expanded','true');
  const close=()=>{menu.remove();btn.setAttribute('aria-expanded','false');removeEventListener('keydown',key);removeEventListener('hashchange',close);document.removeEventListener('pointerdown',out,true);offAccClose=null};
  const key=e=>{if(e.key==='Escape')close()};
  const out=e=>{if(!menu.contains(e.target)&&e.target!==btn)close()};
  addEventListener('keydown',key);addEventListener('hashchange',close);document.addEventListener('pointerdown',out,true);
  offAccClose=close;
  menu.addEventListener('click',async e=>{
    const b=e.target.closest('[data-m]');if(!b)return;
    close();
    if(b.dataset.m==='copy')copyText(ctx.codeOf(m),'Code copié');
    else if(b.dataset.m==='invite')offInvite(ctx,m);
    else if(b.dataset.m==='edit')openEdit(ctx,m.id);
    else if(await offConfirmNewCode(m)){
      const j=await save('newCode',{id:m.id});
      if(j){ctx.data=j;ctx.render();openEdit(ctx,m.id,OFF_NEWCODE_MSG)}
    }
  });
  $('button',menu).focus({preventScroll:true});
}

/* ---------- « Mot de passe oublié » : demandes faites sur la page de connexion ---------- */
function offRecov(ctx){
  const list=(ctx.data.recov||[]).map(r=>({m:ctx.get(r.id),ts:r.ts})).filter(x=>x.m&&x.m.a);
  if(!list.length)return '';
  const when=ts=>{const d=new Date(ts*1000),p=x=>String(x).padStart(2,'0');return `${p(d.getDate())}/${p(d.getMonth()+1)} à ${p(d.getHours())}:${p(d.getMinutes())}`};
  return `<section class="card rcv" data-x="recov"><h2 class="ct">Accès à redonner <small class="muted">(${list.length})</small></h2>
    <p class="hint">Ces joueurs ont oublié leur mot de passe. Envoie le nouveau code au compte Discord que tu connais, ou en jeu : jamais à quelqu'un qui t'écrit pour le réclamer.</p>
    <ul class="rcv-list">${list.map(({m,ts})=>`<li data-id="${esc(m.id)}"><span class="rcv-who"><b>${esc(m.n)}</b><small>${esc([m.team?offTeamName(ctx,m.team):'Sans équipe',m.discord?'Discord : '+m.discord:'pas de Discord noté','demandé le '+when(ts)].join(' · '))}</small></span>
      <span class="rcv-act"><button type="button" class="btn small main" data-r="new">Donner un nouveau code</button><button type="button" class="btn small" data-r="no" title="Le joueur a retrouvé son mot de passe, ou ce n'était pas lui. Son accès ne change pas.">Écarter</button></span></li>`).join('')}</ul></section>`;
}

/* ---------- tableau des membres ---------- */
function drawMembers(v,ctx){
  const filters=offMembersFilters, {get,active,leads}=ctx, data=ctx.data;
  // « Ajouter un membre » à droite du titre (court en mobile : « Ajouter »)
  if(ctx.head){
    const t=$('.vtitle',ctx.head);
    if(t&&!$('[data-a=add]',t)){
      t.insertAdjacentHTML('beforeend','<button type="button" class="btn main madd" data-a="add"><span class="l-long">Ajouter un membre</span><span class="l-short">Ajouter</span></button>');
      $('[data-a=add]',t).onclick=()=>openAdd(ctx);
    }
  }
  v.innerHTML=`${offRecov(ctx)}<div class="mgrid">
    <section class="card mcard">
      <div class="toolbar mtools">
        <input type="search" placeholder="Rechercher un pseudo" value="${esc(filters.q)}" aria-label="Rechercher un pseudo, un Discord ou un BattleTag">
        <select aria-label="Filtrer"><option value="all">Tous les membres</option><option value="none">Sans équipe</option><option value="chef">Chefs de groupe</option><option value="rank">Chef de clan et officiers</option>
          <option value="nodiscord">Sans tag Discord</option><option value="nobtag">Sans BattleTag</option>${Object.entries(OFF_FLAGS).map(([k,x])=>`<option value="fl:${esc(k)}">${esc(x[0])}</option>`).join('')}${data.teams.map(tm=>`<option value="t:${esc(tm.t)}">Groupe ${esc(tm.t)}${tm.name?' · '+esc(tm.name):''}</option>`).join('')}<option value="ex">Anciens membres</option></select>
        <span class="muted mcount" data-x="count"></span>
      </div>
      <div class="mtab" role="table" aria-label="Membres">
        <div class="mhead" role="row"><span role="columnheader">Pseudo en jeu</span><span role="columnheader">Classe</span><span role="columnheader">Réso</span><span role="columnheader">BattleTag</span><span role="columnheader">Discord</span><span role="columnheader">Rang Ombre</span><span role="columnheader">Rôle</span><span role="columnheader">Accès</span><span role="columnheader"><span class="sr">Fiche</span></span></div>
        <div data-x="list"></div>
      </div>
    </section>
    <aside class="mside" data-x="groups"></aside>
  </div>`;
  $('select',v).value=filters.f;
  const rcv=$('[data-x=recov]',v);
  if(rcv)rcv.addEventListener('click',async e=>{
    const b=e.target.closest('[data-r]');if(!b)return;
    const m=get(b.closest('[data-id]').dataset.id);if(!m)return;
    const gen=b.dataset.r==='new';
    if(gen&&!(await offConfirmNewCode(m)))return;
    const j=await save(gen?'newCode':'recovDismiss',{id:m.id});
    if(!j)return;
    ctx.data=j;ctx.render();ER2.drawChrome();
    const n=get(m.id), code=n&&ctx.codeOf(n);if(!gen||!code)return;
    // Le message d'invitation du clan, avec le nouveau code : prêt à copier
    const msg=inviteFor(ctx.data,n,code);
    if(await ui.sheet({title:'Nouveau code de '+n.n,
      html:`<p class="hint">Envoie-lui ce message en privé${n.discord?` (Discord : <b>${esc(n.discord)}</b>)`:''}. Il choisira ensuite un nouveau mot de passe.</p><pre class="t-resetmsg">${esc(msg)}</pre>`,
      actions:[{label:'Fermer',value:false},{label:'Copier le message',value:true,kind:'main'}]}).done===true)copyText(msg,'Message copié, envoie-le en message privé');
  });
  const row=m=>{
    const sub=offSubline(ctx,m), cls=CLASSES[m.c]||'', since=m.since?'depuis '+offDate(m.since):'';
    const desk=[...sub,m.tdg?'TDG '+m.tdg:'',since].filter(Boolean);
    const badge=offRoleBadge(ctx,m,true);
    const inline=OFF_RANK_LABEL[m.rank]||leads(m.id).length?offRoleBadge(ctx,m,false):'';
    // Accès : « Code actif » (code d'activation pas encore remplacé), « Mot de passe choisi » (la personne a choisi le sien), sinon « Générer un code »
    const access=m.pin
      ?`<button type="button" class="acc-on" data-a="menu" aria-haspopup="menu" aria-expanded="false">Code actif</button><button type="button" class="l6-ib acc-inv" data-a="invite" title="Copier l'invitation" aria-label="Copier l'invitation de ${esc(m.n)}">✉</button>`
      :m.lidOn
      ?`<button type="button" class="acc-on acc-lid" data-a="menu" aria-haspopup="menu" aria-expanded="false" title="${esc('Mot de passe choisi'+(m.lidTs?' le '+offDate(m.lidTs):''))}">Mdp choisi</button>`
      :`<button type="button" class="btn small acc-gen" data-a="gen"><span class="l-long">Générer un code</span><span class="l-short">Code</span></button>`;
    return `<div class="member" role="row" data-id="${esc(m.id)}">
      <div class="mc-n" role="cell"><span class="mn">${ER2.classIcon(m.c)}<button type="button" class="mname" data-a="open">${esc(m.n)}</button><span class="mbi">${inline}</span></span>
        <small class="msub"><span class="mob">${esc([m.btag,...sub,since].filter(Boolean).join(' · ')||cls)}</span><span class="desk">${esc(desk.join(' · '))}</span></small>${offMarks(m)}</div>
      <div class="mc-c" role="cell" title="${esc(cls)}">${esc(cls)||'—'}</div>
      <div class="mc-r" role="cell">${m.r?esc(m.r)+' k':'<span class="muted">—</span>'}</div>
      <div class="mc-b v" role="cell">${m.btag?esc(m.btag):'<span class="muted">—</span>'}</div>
      <div class="mc-d v" role="cell">${m.discord?esc(m.discord):'<span class="muted">—</span>'}</div>
      <div class="mc-o" role="cell"><select class="om-sel" data-om="rank" aria-label="Rang Ombre de ${esc(m.n)}">${ombreOpts(m.om)}</select><input class="om-pts" data-om="pts" inputmode="numeric" maxlength="5" placeholder="pts" value="${m.omp!==undefined&&m.omp!==null&&m.omp!==''?esc(String(m.omp)):''}" aria-label="Points d'Ombre de ${esc(m.n)}" title="Points d'Ombre (5 chiffres au plus)"></div>
      <div class="mc-role" role="cell">${badge}</div>
      <div class="mc-acc" role="cell">${access}</div>
      <div class="mc-e" role="cell"><button type="button" class="l6-ib medit" data-a="edit" title="Modifier la fiche, réaffecter à une équipe"><span class="sr">Réaffecter à une équipe</span></button></div>
    </div>`;
  };
  const exRow=m=>`<div class="member ex" role="row" data-id="${esc(m.id)}">
      <div class="mc-n" role="cell"><span class="mn">${ER2.classIcon(m.c,{deco:1})}<b>${esc(m.n)}</b></span><small class="msub">${esc([CLASSES[m.c]||'',m.since?'entré le '+offDate(m.since):'','parti'+(m.x?' le '+offDate(m.x):'')].filter(Boolean).join(' · '))}</small>${offMarks(m)}</div>
      <div class="mc-c" role="cell"></div><div class="mc-r" role="cell"></div><div class="mc-b" role="cell"></div><div class="mc-d" role="cell"></div><div class="mc-o" role="cell"></div><div class="mc-role" role="cell">${ui.badge('Ancien','line')}</div>
      <div class="mc-acc" role="cell"><button type="button" class="btn small" data-a="restore">Réintégrer</button></div><div class="mc-e" role="cell"></div></div>`;
  const list=()=>{
    const q=norm(filters.q), f=filters.f;
    const rows=data.members.filter(m=>f==='ex'?!m.a:m.a).filter(m=>
      f==='all'||f==='ex'||(f==='none'&&!m.team)||(f==='chef'&&leads(m.id).length)||(f==='rank'&&m.rank)||(f==='nodiscord'&&!m.discord)||(f==='nobtag'&&!m.btag)||(m.oflag&&f==='fl:'+m.oflag)||f==='t:'+m.team)
      .filter(m=>!q||[m.n,m.o,m.k,m.discord,m.btag].some(s=>norm(s).includes(q))).sort(byName);
    $('[data-x=count]',v).textContent=`${rows.length} affiché${rows.length>1?'s':''} · ${active().length} membres`;
    $('[data-x=list]',v).innerHTML=rows.map(m=>m.a?row(m):exRow(m)).join('')||'<div class="empty">Aucun joueur trouvé.</div>';
  };
  list();
  drawGroups($('[data-x=groups]',v),ctx,{side:true});
  $('input[type=search]',v).addEventListener('input',e=>{filters.q=e.target.value;list()});
  $('select',v).addEventListener('change',e=>{filters.f=e.target.value;list()});
  // Rang Ombre et points : enregistrés à chaque changement, sans redessiner la liste (la saisie continue d'une ligne à l'autre)
  $('.mcard',v).addEventListener('change',async e=>{
    const el=e.target.closest('[data-om]');if(!el)return;
    const m=get(el.closest('[data-id]').dataset.id);if(!m)return;
    const k=el.dataset.om==='rank'?'om':'omp';
    let val=el.value.trim();
    if(k==='omp'){val=val.replace(/\s/g,'');if(val!==''&&!/^\d{1,5}$/.test(val)){ui.toast('Points d\'Ombre : 5 chiffres au plus.','err');el.value=m.omp??'';return}}
    el.disabled=true;
    try{
      const j=await api('updateMember',{id:m.id,[k]:k==='om'?(val===''?'':+val):val});
      ctx.data=j;const n=get(m.id);if(n)Object.assign(m,n);
      el.classList.add('om-ok');setTimeout(()=>el.classList.remove('om-ok'),1200);
    }catch(x){ui.toast(x.message,'err');el.value=k==='om'?(m.om||''):(m.omp??'')}
    finally{el.disabled=false}
  });
  $('.mcard',v).addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-om=pts]')){e.preventDefault();e.target.blur()}});
  $('.mcard',v).addEventListener('click',async e=>{
    const b=e.target.closest('button[data-a]');if(!b||!b.closest('[data-id]'))return;
    const m=get(b.closest('[data-id]').dataset.id);
    const a=b.dataset.a;
    if(a==='invite')offInvite(ctx,m);
    else if(a==='edit'||a==='open')openEdit(ctx,m.id);
    else if(a==='menu')offAccessMenu(ctx,m,b);
    else if(a==='gen'){const j=await save('newCode',{id:m.id});if(j){ctx.data=j;ctx.render();openEdit(ctx,m.id,'Code créé. Envoie-lui son invitation.')}}
    else if(a==='restore'){const j=await save('restoreMember',{id:m.id});if(j){ctx.data=j;ctx.render();openEdit(ctx,m.id,'Joueur réintégré avec un nouveau code.')}}
  });
}

/* ---------- groupes : liste et panneau « Modifier » ---------- */
/** Lien « Voir le groupe » (remontées) : #/members/groups?focus=<équipe> → le bloc de l'équipe en vue, encadré clignotant. */
function offFocusTeam(v){
  const t=(ER2.route.query||{}).focus;if(!t)return;
  const go=()=>{
    const b=$(`.plv-team[data-t="${CSS.escape(t)}"]`,v);if(!b)return false;
    b.scrollIntoView({block:'start'});   // juste sous la barre du haut (scroll-margin, placement.css)
    b.classList.remove('plv-blink');void b.offsetWidth;b.classList.add('plv-blink');
    setTimeout(()=>b.classList.remove('plv-blink'),4200);
    return true;
  };
  // Après le rendu : le retour en haut de page d'une nouvelle vue (polish.js) passe avant ; on vise ensuite le groupe
  setTimeout(()=>{if(!go())setTimeout(go,400)},450);
}
/** Chef affiché d'un groupe : seulement s'il est actif et dans le groupe. */
const offLeader=(ctx,tm)=>{const l=tm.leader&&ctx.get(tm.leader);return l&&l.a&&l.team===tm.t?l:null};
/** Champs d'un groupe (panneau de la page Membres et feuille « Modifier » de Groupes). */
function offGroupForm(ctx,tm){
  const mem=ctx.active().filter(m=>m.team===tm.t).sort(byName), cur=(offLeader(ctx,tm)||{}).id;
  return `<form data-x="gform" novalidate>
          <label class="field"><span>Nom d'affichage</span><input name="name" maxlength="24" value="${esc(tm.name)}" placeholder="Partie ${esc(tm.t)}" autocomplete="off"></label>
          <label class="field"><span>Nom technique (officiers)</span><input name="tech" maxlength="24" value="${esc(tm.tech)}" placeholder="aube_${esc(tm.t.replace('.','_'))}" autocomplete="off" autocapitalize="off" spellcheck="false" pattern="[a-z0-9_]*"></label>
          <p class="hint">Minuscules, chiffres et _ seulement. Jamais montré aux membres.</p>
          <label class="field"><span>Chef de groupe</span><select name="leader"><option value="">Aucun chef</option>${mem.map(m=>`<option value="${esc(m.id)}"${m.id===cur?' selected':''}>${esc(m.n)}</option>`).join('')}</select></label>
          <p class="hint">${mem.length} membre${mem.length>1?'s':''} dans ce groupe. Le chef ne voit que son groupe.</p>
          <div class="err" data-x="gerr" role="alert"></div>
          <button class="btn main gsave">Enregistrer le groupe</button>
        </form>`;
}
/** Vérifie et envoie ces champs (updateTeam). Renvoie la vue officiers à jour, ou null (erreur affichée sous les champs). */
async function offGroupSend(f,t,send){
  const err=$('[data-x=gerr]',f), tech=f.tech.value.trim();
  if(!/^[a-z0-9_]*$/.test(tech)){err.textContent='Nom technique : minuscules, chiffres et _ seulement.';f.tech.focus();return null}
  err.textContent='';
  $('.gsave',f).disabled=true;
  try{return await (send||api)('updateTeam',{t,name:f.name.value.trim(),tech,leader:f.leader.value||null})}
  catch(ex){err.textContent=ex.message;$('.gsave',f).disabled=false;return null}
}
/** Feuille « Modifier » d'une équipe (Membres › Groupes, toutes largeurs). send : envoi dans la file d'écriture de l'écran ; saved(vue à jour). */
function offGroupSheet(ctx,t,send,saved){
  const tm=offTeam(ctx,t);
  return ui.sheet({title:`Modifier l'équipe ${t}`,html:`<div class="gedit">${offGroupForm(ctx,tm)}</div>`,
    body:(b,close)=>b.addEventListener('submit',async e=>{e.preventDefault();const j=await offGroupSend(e.target,t,send);if(j){if(b.isConnected)close();saved(j)}})}).done;
}
function drawGroups(el,ctx,o){
  o=o||{};
  const teams=ctx.data.teams;
  if(!teams.length){el.innerHTML=ui.card({title:'Groupes',body:'<p class="muted">Aucun groupe.</p>'});return}
  if(!teams.some(tm=>tm.t===offGroupSel))offGroupSel=teams[0].t;
  const members=t=>ctx.active().filter(m=>m.team===t).sort(byName);
  const leaderName=tm=>(offLeader(ctx,tm)||{}).n||'';
  const draw=()=>{
    const tm=offTeam(ctx,offGroupSel);
    el.innerHTML=`<div class="ggrid${o.side?' side':''}">
      <section class="card gcard"><h2 class="ct">Groupes</h2>
        <ul class="glist">${teams.map(x=>{
          const l=leaderName(x), n=members(x.t).length;
          return `<li><button type="button" class="gitem${x.t===tm.t?' on':''}" data-t="${esc(x.t)}"${x.t===tm.t?' aria-current="true"':''}>
            <span class="gk">${esc(x.t)}</span><span class="gt"><b>${esc(x.name||'Partie '+x.t)}</b>${x.tech?` <span class="gs">· ${esc(x.tech)}</span>`:''} <span class="gs">· ${l?'Chef '+esc(l):'Sans chef'}</span></span><span class="sr-only">, ${n} membre${n>1?'s':''}</span></button></li>`;
        }).join('')}</ul></section>
      <section class="card gedit" data-x="gedit"><h2 class="ct">Modifier : ${esc(tm.name||'Partie '+tm.t)}</h2>
        ${offGroupForm(ctx,tm)}</section></div>`;
  };
  draw();
  el.onclick=e=>{
    const b=e.target.closest('.gitem');if(!b)return;
    offGroupSel=b.dataset.t;draw();
    // Liste et « Modifier » empilés (panneau latéral, mobile) : on ramène le formulaire à l'écran s'il n'y est plus
    if(o.side||matchMedia('(max-width:759px)').matches)$('[data-x=gedit]',el).scrollIntoView({block:'nearest',behavior:'smooth'});
  };
  el.onsubmit=async e=>{
    e.preventDefault();
    const j=await offGroupSend(e.target,offGroupSel);
    if(j){ctx.data=j;ui.toast('Groupe enregistré');ctx.render()}
  };
}

/* ---------- ajout et fiche ---------- */
function openAdd(ctx){
  const d=$('#dlg');
  d.innerHTML=`<form><h2>Ajouter un membre</h2>
    <label class="field"><span>Pseudo en jeu</span><input name="n" maxlength="30" required autocomplete="off"></label>
    <div class="two"><label class="field"><span>Classe</span><select name="c">${classOpts('B')}</select></label>
    <label class="field"><span>Équipe</span><select name="team">${offTeamOptions(ctx,'')}</select></label></div>
    <div class="err"></div><div class="actions"><button type="button" class="btn" data-a="close">Annuler</button><button class="btn main">Ajouter</button></div></form>`;
  d.onclick=null;
  $('[data-a=close]',d).onclick=()=>d.close();
  $('form',d).onsubmit=async e=>{
    e.preventDefault();const f=e.target, before=new Set(ctx.data.members.map(m=>m.id));
    try{ctx.data=await api('addMember',{n:f.n.value,c:f.c.value,team:f.team.value})}catch(err){$('.err',d).textContent=err.message;return}
    d.close();ctx.render();
    const m=ctx.data.members.find(x=>!before.has(x.id));
    if(m)openEdit(ctx,m.id,'Joueur ajouté. Envoie-lui son invitation.');
  };
  d.showModal();
}

function openEdit(ctx,id,message){
  const {get,leaderOf,leads,codeOf}=ctx;
  const m=get(id), d=$('#dlg');
  const hasRerolls=offRerolls(ctx,id);
  // Compte principal possible : actif, autre que lui, qui n'est pas lui-même un reroll
  const mains=ctx.active().filter(o=>o.id!==id&&!o.main).sort(byName).map(o=>({id:o.id,n:o.n}));
  // Lien existant vers un compte parti (ou devenu reroll) : on le garde dans la liste pour ne pas l'effacer en silence
  if(m.main&&!mains.some(o=>o.id===m.main)){const p=get(m.main);mains.push({id:m.main,n:(p?p.n:'Compte inconnu')+(p&&!p.a?' (parti du clan)':'')})}
  d.innerHTML=`<form><h2>${esc(m.n)}</h2>
    ${message?`<p class="hint okmsg">${esc(message)}</p>`:''}
    <label class="field teamfield"><span>Réaffecter à une équipe</span><select name="team">${offTeamOptions(ctx,m.team)}</select></label>
    <div class="two">
      <label class="field"><span>Pseudo en jeu</span><input name="n" maxlength="30" value="${esc(m.n)}"></label>
      <label class="field"><span>Classe</span><select name="c">${classOpts(m.c)}</select></label>
      <label class="field"><span>Résonance (k)</span><input name="r" maxlength="12" value="${esc(m.r)}"></label>
      <label class="field"><span>Tag Discord (nom d'utilisateur)</span><input name="discord" maxlength="40" value="${esc(m.discord)}" autocapitalize="off"></label>
      <label class="field"><span>Identifiant Discord (facultatif)</span><input name="discordId" maxlength="20" value="${esc(m.discordId)}" inputmode="numeric" placeholder="17 à 19 chiffres"></label>
      <label class="field"><span>BattleTag</span><input name="btag" maxlength="40" value="${esc(m.btag)}" placeholder="Pseudo#1234" autocapitalize="off"></label>
      <label class="field"><span>Reroll de</span><select name="main"${hasRerolls.length?' disabled':''}><option value="">Aucun : compte principal</option>${mains.map(o=>`<option value="${esc(o.id)}"${o.id===m.main?' selected':''}>${esc(o.n)}</option>`).join('')}</select></label>
      <label class="field"><span>Alias lus sur les captures</span><input name="aka" maxlength="400" value="${esc((m.aka||[]).join(', '))}" placeholder="séparés par des virgules" autocapitalize="off" spellcheck="false"></label>
    </div>
    ${hasRerolls.length?`<p class="hint">Compte principal de ${esc(hasRerolls.map(o=>o.n).join(', '))}.</p>`:''}
    <fieldset class="ofs"><legend>Fiche des officiers <small>jamais montrée aux membres ni aux chefs</small></legend>
      <div class="two">
        <label class="field"><span>Date d'entrée</span><input type="date" name="since" value="${esc(m.since)}"></label>
        <label class="field"><span>Clan de Guerre des tours</span><input name="tdg" maxlength="40" value="${esc(m.tdg)}" list="off-tdg-list" autocomplete="off"></label>
        <label class="field"><span>Repère</span><select name="oflag"><option value="">Aucun</option>${Object.entries(OFF_FLAGS).map(([k,x])=>`<option value="${esc(k)}"${m.oflag===k?' selected':''}>${esc(x[0])}</option>`).join('')}</select></label>
      </div>
      <datalist id="off-tdg-list">${offUsed(ctx,o=>o.tdg).map(v=>`<option value="${esc(v)}">`).join('')}</datalist>
      <label class="field"><span>Note privée des officiers</span><textarea name="onote" maxlength="500" rows="3">${esc(m.onote)}</textarea></label>
      <fieldset class="ofs-loan"><legend>Prêté à un clan allié</legend>
        <label class="field"><span>Clan</span><input name="loanClan" maxlength="40" value="${esc(m.loan&&m.loan.clan)}" list="off-loan-list" autocomplete="off" placeholder="vide = pas de prêt"></label>
        <datalist id="off-loan-list">${offLoanClans(ctx).map(v=>`<option value="${esc(v)}">`).join('')}</datalist>
        <div class="two"><label class="field"><span>Du</span><input type="date" name="loanFrom" value="${esc(m.loan&&m.loan.from)}"></label>
        <label class="field"><span>Au</span><input type="date" name="loanTo" value="${esc(m.loan&&m.loan.to)}"></label></div>
      </fieldset>
      <div class="field omh"><span>Historique Ombre</span>${(m.omh||[]).length?`<ul class="omh-list">${[...m.omh].reverse().map(h=>`<li><span>${esc(offDate(h.d))}</span><span>${esc(OMBRE_RANKS[(h.om|0)-1]||'—')}</span><span>${h.omp===null||h.omp===undefined?'—':esc(String(h.omp))+' pts'}</span></li>`).join('')}</ul>`:'<p class="hint">Aucun relevé.</p>'}</div>
    </fieldset>
    <div class="field"><span>♛ Chef de groupe</span><label><input type="checkbox" name="chief"${leads(id).length?' checked':''}> <span data-x="chiefTxt"></span></label>
      <p class="hint" data-x="chiefHint"></p></div>
    <div class="codebox">${m.pin
      ?`<div><div class="muted">Code d'activation</div><code>${esc(codeOf(m))}</code><div class="hint">Valable jusqu'à ce que la personne choisisse son mot de passe.</div></div>`
      :m.lidOn
      ?`<div><div class="muted">Mot de passe</div><div class="lid-on">Choisi${m.lidTs?' le '+esc(offDate(m.lidTs)):''}</div><div class="hint">Secret : les officiers ne le voient pas.</div></div>`
      :`<div><div class="muted">Accès</div><div class="hint">Aucun code ni mot de passe.</div></div>`}
      <div>${m.pin?`<button type="button" class="btn small" data-a="copy">Copier le code</button>
      <button type="button" class="btn small" data-a="invite">Copier l'invitation</button>`:''}
      <button type="button" class="btn small" data-a="newcode">${m.pin||m.lidOn?'Régénérer un code d\'activation':'Générer un code'}</button></div></div>
    <div class="err"></div>
    <div class="actions"><span class="left"><button type="button" class="btn danger" data-a="remove">Retirer du clan</button></span>
      <button type="button" class="btn" data-a="close">Fermer</button><button class="btn main">Enregistrer</button></div></form>`;
  const f=$('form',d), err=t=>$('.err',d).textContent=t;
  // La case porte sur l'équipe choisie dans la fiche ; un joueur déplacé n'est pas chef d'office
  const chiefInfo=()=>{
    const t=f.team.value, cur=t?get(leaderOf(t)):null;
    f.chief.disabled=!t;if(!t)f.chief.checked=false;
    $('[data-x=chiefTxt]',d).textContent=t?`Chef du groupe ${t}`:'Choisis d\'abord une équipe';
    $('[data-x=chiefHint]',d).textContent=t?`Il ne verra que le groupe ${t}.${cur&&cur.id!==id?' Cocher la case remplace '+cur.n+'.':''}`:'';
  };
  f.team.onchange=()=>{f.chief.checked=f.team.value===m.team&&leads(id).length>0;chiefInfo()};
  chiefInfo();
  const run=async(action,payload,msg)=>{
    try{ctx.data=await api(action,payload)}catch(e){return err(e.message)}
    ctx.render();openEdit(ctx,id,msg);
  };
  d.onclick=async e=>{
    const a=e.target.closest('[data-a]')?.dataset.a;if(!a)return;
    if(a==='close')d.close();
    else if(a==='copy')copyText(codeOf(m),'Code copié');
    else if(a==='invite')offInvite(ctx,m);
    else if(a==='newcode'){
      if(!m.pin&&!m.lidOn)run('newCode',{id},'Code d\'activation créé. Envoie-le au joueur.');
      else if(confirm(`Régénérer un code d'activation pour ${m.n} ?\n${m.lidOn?'Son mot de passe ne marchera plus. ':''}${m.pin?'L\'ancien code ne marchera plus. ':''}Tous ses appareils seront déconnectés : la personne devra choisir un nouveau mot de passe.`))run('newCode',{id},OFF_NEWCODE_MSG);
    }
    else if(a==='remove'){
      if(!confirm(`Retirer ${m.n} du clan ?\nSon accès est coupé tout de suite, son historique est conservé.`))return;
      try{ctx.data=await api('removeMember',{id})}catch(e2){return err(e2.message)}
      d.close();ctx.render();
    }
  };
  f.onsubmit=async e=>{
    e.preventDefault();err('');
    const changed={id}, chief=f.chief.checked, moved=f.team.value!==m.team;
    for(const k of ['n','c','r','discord','discordId','btag'])if(f[k].value!==(m[k]||''))changed[k]=f[k].value;
    // Fiche des officiers : vide = champ retiré ; prêt sans clan = pas de prêt
    for(const k of ['since','tdg','oflag','onote'])if(f[k].value.trim()!==(m[k]||''))changed[k]=f[k].value.trim();
    const loan={clan:f.loanClan.value.trim(),from:f.loanFrom.value,to:f.loanTo.value}, ol=m.loan||{};
    if(loan.clan?(loan.clan!==ol.clan||loan.from!==(ol.from||'')||loan.to!==(ol.to||'')):m.loan)changed.loan=loan.clan?loan:'';
    const aka=f.aka.value.split(',').map(s=>s.trim()).filter(Boolean);
    try{
      if(Object.keys(changed).length>1)await api('updateMember',changed);
      if(!f.main.disabled&&f.main.value!==(m.main||''))await api('setMain',{id,main:f.main.value});
      if(aka.join(',')!==(m.aka||[]).join(','))await api('setAliases',{id,aka});
      if(f.team.value!==m.team)await api('move',{id,team:f.team.value});
      if(chief!==(leads(id).length>0)||(moved&&chief))await api('setChief',{id,chief});
    }catch(ex){await ctx.reload();ctx.render();return err(ex.message)}
    await ctx.reload();ctx.render();setStatus('✓ Enregistré','ok');
    d.close();
  };
  if(!d.open)d.showModal();
  f.team.focus();
}

/* ---------- enregistrement de la vue et des sous-vues ---------- */
ER2.views.register('members',{page:'officiers',label:'Membres et groupes',title:'Membres',short:'Membres',icon:'user',order:30,mobileTab:true,roles:['officer']});
ER2.subs.register('members','list',{label:'Membres',short:'Membres',order:10,wide:true,render:(v,ctx)=>drawMembers(v,ctx)});
// Groupes : les équipes permanentes du placement (l'ancien onglet Placement est masqué) ; ?focus=<équipe> la met en vue
ER2.subs.register('members','groups',{label:'Groupes',short:'Groupes',order:20,wide:true,render:(v,ctx)=>{placementTeams(v,ctx);offFocusTeam(v)}});
ER2.subs.register('members','invite',{label:'Message d\'invitation',short:'Invitation',order:30,
  render:(root,ctx)=>inviteEditors(root,()=>ctx.data.settings,j=>{ctx.data=j})});
