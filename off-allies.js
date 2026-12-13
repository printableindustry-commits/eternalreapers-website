'use strict';
// Officiers > Statistiques > Joueurs alliés (lot D, classeur → V2) : joueurs des clans de l'alliance, groupés par clan,
// recherche, ajout / modification dans une feuille, suppression confirmée. Données lues par alliesView (officiers seulement).
(()=>{
  if(ER2.page!=='officiers')return;
  const st={q:'',v:null};      // recherche gardée entre deux rendus ; v = dernière vue reçue
  const key=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  const plural=(n,a,b)=>n+' '+(n>1?(b||a+'s'):a);

  /** Groupes {clan, list} : clans connus d'abord (ordre de l'alliance), puis les autres clans rencontrés, par ordre alphabétique. */
  function groups(v,q){
    const map=new Map(), add=c=>{const k=key(c);if(!map.has(k))map.set(k,{clan:c,list:[]});return map.get(k)};
    (v.clans||[]).forEach(add);
    const extra=[...new Set(v.players.map(p=>p.clan).filter(c=>!map.has(key(c))))].sort((a,b)=>a.localeCompare(b,'fr',{sensitivity:'base'}));
    extra.forEach(add);
    v.players.forEach(p=>add(p.clan).list.push(p));
    const out=[...map.values()];
    out.forEach(g=>g.list.sort((a,b)=>a.n.localeCompare(b.n,'fr',{sensitivity:'base',numeric:true})));
    if(!q)return out;
    const k=key(q);
    return out.map(g=>({clan:g.clan,list:key(g.clan).includes(k)?g.list:g.list.filter(p=>key(p.n).includes(k)||key(p.note).includes(k)||key(p.r).includes(k))})).filter(g=>g.list.length);
  }

  function row(p){
    const cls=p.c?ER2.className(p.c):'';
    return `<li class="ya-p" data-id="${esc(p.id)}">
      <span class="ya-ic">${ER2.classIcon(p.c||'')}</span>
      <button type="button" class="ya-n" data-x="edit" data-id="${esc(p.id)}"><b>${esc(p.n)}</b><small class="muted">${esc([cls,p.r?'Réso '+p.r:''].filter(Boolean).join(' · ')||'Classe inconnue')}</small>${p.note?`<small class="ya-note">${esc(p.note)}</small>`:''}</button>
      <span class="ya-cnt" title="Participations archivées (Rites inter-clans)">${p.cnt?ui.badge(plural(p.cnt,'participation'),'neutral',String(p.cnt)):''}</span>
      <button type="button" class="l6-ib ya-ed" data-x="edit" data-id="${esc(p.id)}" aria-label="Modifier ${esc(p.n)}">✎</button></li>`;
  }

  /** Liste groupée et compteur seulement (la saisie de recherche n'est pas recréée). */
  function drawList(root){
    const v=st.v, q=st.q.trim(), gs=groups(v,q), shown=gs.reduce((a,g)=>a+g.list.length,0);
    $('[data-x=total]',root).textContent=q?`${shown} / ${v.players.length}`:plural(v.players.length,'joueur');
    $('[data-x=list]',root).innerHTML=gs.length?gs.map(g=>`<section class="card ya-clan">
        <h3 class="ya-ch"><span>${esc(g.clan)}</span> <small class="muted">(${g.list.length})</small></h3>
        ${g.list.length?`<ul class="ya-list">${g.list.map(row).join('')}</ul>`:'<p class="muted ya-empty">Aucun joueur noté pour ce clan.</p>'}</section>`).join('')
      :`<section class="card"><p class="muted ya-empty">${q?'Aucun joueur ne correspond à la recherche.':'Aucun joueur allié pour l\'instant. Ajoute les joueurs des autres clans qui viennent aux Rites inter-clans.'}</p></section>`;
  }

  function draw(root,ctx){
    const v=st.v;
    root.innerHTML=`<div class="ya">
      <section class="card ya-tools">
        <div class="ya-head"><div><p class="eyebrow">Alliance</p><h2 class="ct">Joueurs des clans alliés</h2></div>
          <button type="button" class="btn main" data-x="add">Ajouter un joueur</button></div>
        <div class="toolbar ya-bar"><label class="sr" for="yaQ">Rechercher un joueur allié</label>
          <input type="search" id="yaQ" data-x="q" placeholder="Pseudo, clan, note…" value="${esc(st.q)}" autocomplete="off">
          <span class="muted ya-total" data-x="total"></span></div>
      </section>
      <div data-x="list"></div>
      <p class="st-note">Écran réservé aux officiers. Participations : présences archivées aux Rites inter-clans.</p></div>`;
    drawList(root);
    const q=$('[data-x=q]',root);
    q.addEventListener('input',()=>{st.q=q.value;drawList(root)});
    root.onclick=e=>{
      const b=e.target.closest('button[data-x]');if(!b)return;
      if(b.dataset.x==='add')edit(root,ctx,null);
      else if(b.dataset.x==='edit'){const p=v.players.find(x=>x.id===b.dataset.id);if(p)edit(root,ctx,p)}
    };
  }

  /** Applique la réponse d'une écriture (vue admin + allies) puis redessine. */
  const apply=(root,ctx,j)=>{st.v=j.allies;const d=Object.assign({},j);delete d.allies;delete d.saved;ctx.data=d;if(root.isConnected)draw(root,ctx)};

  function edit(root,ctx,p){
    const v=st.v, clans=[...new Set([...(v.clans||[]),...v.players.map(x=>x.clan)])];
    ui.sheet({title:p?'Joueur allié · '+p.n:'Ajouter un joueur allié',
      html:`<form class="ya-form" novalidate>
        <label class="field"><span>Clan</span><input name="clan" list="yaClans" maxlength="40" required autocomplete="off" value="${esc(p?p.clan:'')}" placeholder="Nom du clan allié"></label>
        <datalist id="yaClans">${clans.map(c=>`<option value="${esc(c)}">`).join('')}</datalist>
        <label class="field"><span>Pseudo en jeu</span><input name="n" maxlength="30" required autocomplete="off" value="${esc(p?p.n:'')}"></label>
        <div class="ya-two">
          <label class="field"><span>Classe</span><select name="c"><option value="">—</option>${classOpts(p?p.c:'')}</select></label>
          <label class="field"><span>Réso</span><input name="r" maxlength="12" autocomplete="off" value="${esc(p?p.r:'')}" placeholder="ex : 7,3"></label>
        </div>
        <label class="field"><span>Note <span class="muted">(officiers seulement)</span></span><textarea name="note" maxlength="200" rows="3">${esc(p?p.note:'')}</textarea></label>
        ${p&&p.cnt?`<p class="hint">${esc(plural(p.cnt,'participation archivée','participations archivées'))}.</p>`:''}
        <div class="err" data-x="yerr" role="alert"></div>
        <div class="ya-acts">${p?'<button type="button" class="btn danger" data-x="ydel">Supprimer</button>':''}<span class="ya-sp"></span><button type="button" class="btn" data-x="ycancel">Annuler</button><button type="submit" class="btn main" data-x="ysave">Enregistrer</button></div>
      </form>`,
      body:(b,close)=>{
        const f=$('form',b), err=$('[data-x=yerr]',b);
        $('[data-x=ycancel]',b).onclick=()=>close(null);
        if(p)$('[data-x=ydel]',b).onclick=async()=>{
          close(null);
          const msg=`Supprimer ${p.n} (${p.clan}) des joueurs alliés ?`+(p.cnt?`\nSes ${plural(p.cnt,'participation archivée','participations archivées')} seront aussi retirées de l'archive.`:'');
          if(!await ui.confirm(msg,{title:'Supprimer un joueur allié',ok:'Supprimer',danger:true}))return;
          try{apply(root,ctx,await api('allyDelete',{id:p.id}));ui.toast('Joueur supprimé')}catch(e){ui.toast(e.message||'Erreur','err')}
        };
        f.addEventListener('submit',async e=>{
          e.preventDefault();err.textContent='';
          const data={clan:f.clan.value.trim(),n:f.n.value.trim(),c:f.c.value,r:f.r.value.trim(),note:f.note.value.trim()};
          if(!data.clan)return err.textContent='Indique le clan du joueur.';
          if(!data.n)return err.textContent='Indique le pseudo du joueur.';
          if(p)data.id=p.id;
          const btn=$('[data-x=ysave]',b);btn.disabled=true;
          try{apply(root,ctx,await api('allySave',data));close(true);ui.toast(p?'Joueur modifié':'Joueur ajouté')}
          catch(x){err.textContent=x.message||'Erreur'}
          finally{btn.disabled=false}
        });
        setTimeout(()=>{try{(p||!clans.length?f.n:f.clan).focus()}catch(e){}},30);
      }});
  }

  async function view(root,ctx){
    if(!st.v)root.innerHTML='<p class="muted">Chargement des joueurs alliés…</p>';
    else draw(root,ctx);
    try{st.v=await api('alliesView')}
    catch(e){if(!st.v){root.innerHTML=`<section class="card"><p class="err">${esc(e.message||'Erreur')}</p></section>`;return}}
    if(root.isConnected)draw(root,ctx);
  }

  ER2.subs.register('stats','allyplayers',{label:'Joueurs alliés',short:'Alliés',order:45,render:view});
})();
