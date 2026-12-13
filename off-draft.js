'use strict';
// Officiers > Membres et groupes > Brouillon d'équipes (lot C, classeur → V2) : réorganisation proposée membre par membre
// (enregistrée à chaque choix, partagée entre officiers), bilan par équipe pour équilibrer, puis application d'un coup.
const drFilters={only:false,q:'',t:''};
/** Réso « 7,3 » (k) → 7.3 ; vide ou illisible → 0. */
const drReso=r=>{const v=parseFloat(String(r||'').replace(',','.').replace(/[^\d.]/g,''));return isFinite(v)?v:0};
const drFmt=v=>(Math.round(v*10)/10).toLocaleString('fr-FR')+' k';

async function draftView(root,ctx){
  root.innerHTML='<p class="muted">Chargement du brouillon…</p>';
  let st;
  try{st=await api('draftView')}catch(e){root.innerHTML=ui.card({body:`<p class="err">${esc(e.message)}</p>`});return}
  const teamName=t=>{if(t==='')return 'Sans équipe';const x=st.teams.find(a=>a.t===t);return x&&x.name?t+' · '+x.name:t};
  const hasTeam=t=>t===''||st.teams.some(a=>a.t===t);
  const moves=()=>st.draft.moves||{};
  const prop=m=>Object.prototype.hasOwnProperty.call(moves(),m.id)?moves()[m.id]:m.team;
  const isLeader=m=>m.team!==''&&st.teams.some(a=>a.t===m.team&&a.leader===m.id);
  // Changements applicables (même règle que le serveur) : actif, équipe existante, différente de l'actuelle
  const changes=()=>st.members.filter(m=>m.a&&prop(m)!==m.team&&hasTeam(prop(m))).sort(byName);
  const opts=(cur,stale)=>`<option value="">Sans équipe</option>`+st.teams.map(a=>`<option value="${esc(a.t)}"${a.t===cur?' selected':''}>${esc(a.t)}${a.name?' · '+esc(a.name):''}</option>`).join('')
    +(stale?`<option value="${esc(cur)}" selected disabled>${esc(cur)} (supprimée)</option>`:'');

  root.innerHTML=`<div class="dr">
    <section class="card dr-head"><div class="dr-ht"><div><h2 class="ct" data-x="name"></h2><p class="muted dr-meta" data-x="meta"></p></div>
      <div class="dr-acts"><button type="button" class="btn main" data-a="apply"></button><button type="button" class="btn danger" data-a="reset">Tout effacer</button></div></div>
      <p class="hint">Chaque choix est enregistré tout de suite et visible des autres officiers. Rien ne change pour les membres tant que le brouillon n'est pas appliqué.</p></section>
    <section class="card dr-sum"><h2 class="ct">Bilan par équipe</h2><div class="dr-sgrid" data-x="sum"></div></section>
    <section class="card dr-card">
      <div class="toolbar dr-tools">
        <input type="search" placeholder="Rechercher un pseudo" value="${esc(drFilters.q)}" aria-label="Rechercher un pseudo">
        <select aria-label="Filtrer par équipe"><option value="">Toutes les équipes</option><option value="-">Sans équipe</option>${st.teams.map(a=>`<option value="t:${esc(a.t)}">Équipe ${esc(a.t)}${a.name?' · '+esc(a.name):''}</option>`).join('')}</select>
        <label class="dr-only"><input type="checkbox"${drFilters.only?' checked':''}> Seulement les changements</label>
        <span class="muted dr-count" data-x="count"></span>
      </div>
      <div class="dr-tab" role="table" aria-label="Brouillon d'équipes">
        <div class="dr-row dr-th" role="row"><span role="columnheader">Pseudo</span><span role="columnheader">Classe</span><span role="columnheader">Réso</span><span role="columnheader">Équipe actuelle</span><span role="columnheader">Équipe proposée</span></div>
        <div data-x="list"></div>
      </div>
    </section></div>`;
  const sel=$('.dr-tools select',root);
  sel.value=drFilters.t;if(sel.value!==drFilters.t){drFilters.t='';sel.value=''}

  const head=()=>{
    const n=changes().length, d=st.draft;
    $('[data-x=name]',root).textContent=d.name||'Brouillon d\'équipes';
    $('[data-x=meta]',root).textContent=d.ts?`Modifié par ${d.by||'Officiers'} le ${new Date(d.ts*1000).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`:'Aucun changement proposé.';
    const b=$('[data-a=apply]',root);
    b.innerHTML=n?`<span class="l-long">Appliquer les ${n} changement${n>1?'s':''}</span><span class="l-short">Appliquer (${n})</span>`:'Rien à appliquer';
    b.disabled=!n;
    $('[data-a=reset]',root).disabled=!Object.keys(moves()).length&&!d.name;
  };
  const summary=()=>{
    const act=st.members.filter(m=>m.a);
    const keys=[...st.teams.map(a=>a.t),''];
    $('[data-x=sum]',root).innerHTML=keys.map(t=>{
      const now=act.filter(m=>m.team===t), next=act.filter(m=>prop(m)===t);
      if(t===''&&!now.length&&!next.length)return '';
      const rn=now.reduce((s,m)=>s+drReso(m.r),0), rp=next.reduce((s,m)=>s+drReso(m.r),0);
      const diff=next.length!==now.length||Math.abs(rp-rn)>.05;
      return `<div class="dr-st${diff?' chg':''}"><b title="${esc(teamName(t))}">${esc(teamName(t))}</b>
        <span class="dr-sn">${now.length}${next.length!==now.length?` → <em>${next.length}</em>`:''} <small>joueur${next.length>1?'s':''}</small></span>
        <span class="dr-sr">${esc(drFmt(rn))}${Math.abs(rp-rn)>.05?` → <em>${esc(drFmt(rp))}</em>`:''}</span></div>`;
    }).join('');
  };
  const row=m=>{
    const p=prop(m), stale=!hasTeam(p), chg=p!==m.team, cls=CLASSES[m.c]||'';
    return `<div class="dr-row${chg?' chg':''}${stale?' stale':''}" role="row" data-id="${esc(m.id)}">
      <div class="dr-n" role="cell">${ER2.classIcon(m.c)}<b>${esc(m.n)}</b>${isLeader(m)?'<span class="dr-lead" title="Chef de son équipe actuelle">♛</span>':''}</div>
      <div class="dr-c" role="cell">${esc(cls)||'—'}</div>
      <div class="dr-r" role="cell">${m.r?esc(m.r)+' k':'<span class="muted">—</span>'}</div>
      <div class="dr-t" role="cell"><span class="dr-lbl">Actuelle</span>${esc(teamName(m.team))}</div>
      <div class="dr-p" role="cell"><span class="dr-lbl">Proposée</span><select aria-label="Équipe proposée pour ${esc(m.n)}">${opts(p,stale)}</select></div>
    </div>`;
  };
  const list=()=>{
    const q=norm(drFilters.q), f=drFilters.t;
    const rows=st.members.filter(m=>m.a).filter(m=>!drFilters.only||prop(m)!==m.team)
      .filter(m=>!f||(f==='-'?(m.team===''||prop(m)===''):(f==='t:'+m.team||f==='t:'+prop(m))))
      .filter(m=>!q||norm(m.n).includes(q)).sort(byName);
    $('[data-x=count]',root).textContent=`${rows.length} affiché${rows.length>1?'s':''} · ${st.members.filter(m=>m.a).length} membres`;
    $('[data-x=list]',root).innerHTML=rows.map(row).join('')||'<div class="empty">Aucun joueur trouvé.</div>';
  };
  head();summary();list();

  $('input[type=search]',root).addEventListener('input',e=>{drFilters.q=e.target.value;list()});
  sel.addEventListener('change',e=>{drFilters.t=e.target.value;list()});
  $('.dr-only input',root).addEventListener('change',e=>{drFilters.only=e.target.checked;list()});
  // Équipe proposée : enregistrée à chaque choix ; la ligne reste en place (la saisie continue d'une ligne à l'autre)
  $('[data-x=list]',root).addEventListener('change',async e=>{
    const s=e.target.closest('select');if(!s)return;
    const r=s.closest('[data-id]'), m=st.members.find(x=>x.id===r.dataset.id);if(!m)return;
    s.disabled=true;
    try{
      st=await api('draftSet',{id:m.id,team:s.value});
      const n=st.members.find(x=>x.id===m.id)||m, p=prop(n);
      r.classList.toggle('chg',p!==n.team);r.classList.remove('stale');
      s.classList.add('dr-ok');setTimeout(()=>s.classList.remove('dr-ok'),1200);
      head();summary();
    }catch(x){ui.toast(x.message,'err');s.value=prop(m)}
    finally{s.disabled=false}
  });
  $('[data-a=apply]',root).onclick=async()=>{
    const todo=changes();if(!todo.length)return;
    const lines=todo.map(m=>`${m.n} : ${teamName(m.team)} → ${teamName(prop(m))}${isLeader(m)?' (n\'est plus chef)':''}`);
    if(!await ui.confirm(`${todo.length} joueur${todo.length>1?'s changent':' change'} d'équipe :\n\n${lines.join('\n')}\n\nLe brouillon est ensuite effacé.`,
      {title:'Appliquer le brouillon',ok:`Appliquer les ${todo.length} changement${todo.length>1?'s':''}`}))return;
    try{
      const j=await api('draftApply',{count:todo.length});
      delete j.draft;ctx.data=j;
      ui.toast(`${todo.length} changement${todo.length>1?'s':''} appliqué${todo.length>1?'s':''}`);
      ctx.render();
    }catch(x){ui.toast(x.message,'err');if(x.status===409)ctx.render()}
  };
  $('[data-a=reset]',root).onclick=async()=>{
    let inp;
    const n=Object.keys(moves()).length;
    const ok=await ui.sheet({title:'Tout effacer',
      html:`<p>${n?`Les ${n} changement${n>1?'s':''} proposé${n>1?'s':''} seront effacés. Les équipes actuelles ne changent pas.`:'Le brouillon est vide.'}</p>
        <label class="field"><span>Nom du nouveau brouillon (facultatif)</span><input maxlength="40" placeholder="Proposition 2M" autocomplete="off"></label>`,
      body:b=>{inp=$('input',b)},
      actions:[{label:'Annuler',value:false},{label:'Tout effacer',value:true,kind:'danger'}]}).done;
    if(ok!==true)return;
    try{st=await api('draftReset',{name:inp.value.trim()});ui.toast('Brouillon effacé');head();summary();list()}
    catch(x){ui.toast(x.message,'err')}
  };
}

// Sous-onglet de Membres et groupes, après Groupes (20) et avant Invitation (30)
ER2.subs.register('members','draft',{label:'Brouillon d\'équipes',short:'Brouillon',order:25,wide:true,render:draftView});
