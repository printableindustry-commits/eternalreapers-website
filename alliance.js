'use strict';
// Lot L7 — Points des clans et alliance.
//  · ER2.pts : outils communs (tri, dernier relevé, format, feuille de saisie), utilisés aussi par stats.js et publication.js ;
//  · Statistiques > Alliance (officiers) : tableau Clan / Immortel / Ombre / Date / Écart, saisie, historique ;
//  · ER2.allianceCard(root, me) : carte agrégée pour l'espace membre (seulement si « Alliance visible des membres »).
// Chargé par index.html et officiers.html : ne dépend que d'app.js et ui.js.
(()=>{
  /* ---------- outils communs ---------- */
  const cmp=(a,b)=>String(a.d||'').localeCompare(String(b.d||''))||((+a.ts||0)-(+b.ts||0));
  /** Relevés triés dans l'ordre chronologique (même ordre que le serveur : date, puis heure de saisie). */
  const sort=list=>(Array.isArray(list)?list:Object.values(list||{})).filter(x=>x&&typeof x==='object').slice().sort(cmp);
  const last=list=>{const l=sort(list);return l.length?l[l.length-1]:null};
  const prev=list=>{const l=sort(list);return l.length>1?l[l.length-2]:null};
  /** 1240 → « 1 240 » */
  const num=n=>n===null||n===undefined||n===''?'—':Number(n).toLocaleString('fr-FR');
  const sum=p=>p?(+p.im||0)+(+p.om||0):0;
  /** Écart du total (Immortel + Ombre) depuis le relevé précédent : {v, txt, cls} */
  function gap(list){
    const a=last(list), b=prev(list);
    if(!a||!b)return {v:null,txt:'—',cls:''};
    const v=sum(a)-sum(b);
    return {v,txt:(v>0?'+':v<0?'−':'±')+num(Math.abs(v)),cls:v>0?'up':v<0?'down':''};
  }
  const today=()=>{const d=new Date();return ymd(d.getFullYear(),d.getMonth(),d.getDate())};

  /**
   * Feuille « Saisir un relevé » : date (≤ aujourd'hui), Immortel, Ombre.
   * submit({d, im, om}) renvoie une promesse : vrai = fermer, sinon le message d'erreur reste affiché.
   */
  function sheet(o){
    const max=(ER2.me&&ER2.me.today)||today();
    return ui.sheet({title:o.title||'Saisir un relevé',
      html:`<form class="pts-form" novalidate>
        ${o.sub?`<p class="hint">${esc(o.sub)}</p>`:''}
        <label class="field"><span>Date du relevé</span><input type="date" name="d" value="${esc(max)}" max="${esc(max)}" min="2025-01-01" required></label>
        <div class="pts-two">
          <label class="field"><span>Points Immortel</span><input type="number" name="im" inputmode="numeric" min="0" max="10000000" step="1" required${Number.isInteger(o.im)?` value="${o.im}"`:''}></label>
          <label class="field"><span>Points Ombre</span><input type="number" name="om" inputmode="numeric" min="0" max="10000000" step="1" required${Number.isInteger(o.om)?` value="${o.om}"`:''}></label>
        </div>
        <label class="field"><span>Commentaire <span class="muted">(facultatif)</span></span><input name="c" maxlength="140" placeholder="ex : relevé après la GdO, avant la fusion…" autocomplete="off"></label>
        <div class="err" data-x="perr" role="alert"></div>
        <div class="pts-acts"><button type="button" class="btn" data-x="pcancel">Annuler</button><button type="submit" class="btn main" data-x="psave">Enregistrer le relevé</button></div>
      </form>`,
      body:(b,close)=>{
        const f=$('form',b), err=$('[data-x=perr]',b);
        $('[data-x=pcancel]',b).onclick=()=>close(null);
        f.addEventListener('submit',async e=>{
          e.preventDefault();err.textContent='';
          const d=f.d.value, im=f.im.value.trim(), om=f.om.value.trim();
          const ok=v=>/^\d{1,8}$/.test(v)&&+v<=10000000;
          if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||d>max||d<'2025-01-01')return err.textContent='Date invalide : un relevé est daté d\'aujourd\'hui ou d\'avant.';
          if(!ok(im)||!ok(om))return err.textContent='Saisis deux nombres entiers entre 0 et 10 000 000.';
          const btn=$('[data-x=psave]',b);btn.disabled=true;
          const c=(f.c&&f.c.value.trim())||'';
          try{const r=await o.submit(c?{d,im:+im,om:+om,c}:{d,im:+im,om:+om});if(r===true)close(true);else if(r)err.textContent=r}
          finally{btn.disabled=false}
        });
        setTimeout(()=>{try{const el=o.focus==='om'?f.om:f.im;el.focus();el.select()}catch(e){}},30);
      }}).done;
  }
  /** Appel d'écriture : renvoie true ou le message d'erreur. apply(j) reçoit la vue admin renvoyée. */
  async function write(action,data,apply){
    try{const j=await api(action,data);apply(j);return true}
    catch(e){return e.message||'Erreur'}
  }
  ER2.pts={sort,last,prev,num,gap,sum,sheet,write};

  /* ---------- Statistiques > Alliance (officiers) ---------- */
  const open=new Set(); // historiques dépliés (identifiants de clan, « ours » pour le nôtre), gardés entre deux rendus

  function allianceView(root,ctx){
    const data=ctx.data, s=data.settings||{};
    const clans=(data.allianceClans||[]).filter(c=>c&&c.id);
    const ours={id:'ours',name:s.clanName||'Eternal Reapers',pts:sort(data.points),ours:true,note:s.clanNote||''};
    const rows=[ours,...clans.map(c=>({id:c.id,name:c.name,pts:sort(c.pts),note:c.note||''})).sort((a,b)=>{
      const x=last(a.pts), y=last(b.pts);
      return (y?sum(y):-1)-(x?sum(x):-1)||String(a.name).localeCompare(String(b.name),'fr');
    })];
    const lasts=rows.map(r=>last(r.pts)).filter(Boolean);
    const tot={im:lasts.reduce((a,p)=>a+(+p.im||0),0),om:lasts.reduce((a,p)=>a+(+p.om||0),0)};
    const full=clans.length>=20;
    const hist=r=>`<tr class="al-hist" data-hist="${esc(r.id)}"><td colspan="6">${r.pts.length?`<table class="al-htab"><thead><tr><th>Date</th><th class="num">Immortel</th><th class="num">Ombre</th><th>Commentaire</th><th class="opt">Saisi par</th><th></th></tr></thead><tbody>${
      r.pts.map((p,i)=>({p,i})).reverse().map(({p,i})=>`<tr><td>${esc(ui.fmtDay(p.d,{year:true}))}</td><td class="num">${esc(num(p.im))}</td><td class="num">${esc(num(p.om))}</td><td class="al-c">${esc(p.c||'')}</td><td class="opt muted">${esc(p.by||'')}</td><td class="act"><button type="button" class="btn small danger xb" data-x="pdel" data-clan="${esc(r.id)}" data-i="${i}"${p.id?` data-id="${esc(p.id)}"`:''} aria-label="Supprimer le relevé du ${esc(p.d)}">✕</button></td></tr>`).join('')
    }</tbody></table>`:'<p class="muted">Aucun relevé pour ce clan.</p>'}</td></tr>`;
    const row=r=>{
      const p=last(r.pts), g=gap(r.pts);
      return `<tr class="${r.ours?'ours':''}" data-clan="${esc(r.id)}">
        <th scope="row" class="cn"><span>${esc(r.name)}</span>${r.ours?ui.badge('Notre clan','gold','Nous'):''}${r.note?`<small class="al-note" title="${esc(r.note)}">${esc(r.note)}</small>`:''}</th>
        <td class="num im">${p?esc(num(p.im)):'—'}</td><td class="num om">${p?esc(num(p.om)):'—'}</td>
        <td class="dt opt">${p?esc(ui.fmtDay(p.d)):'—'}</td>
        <td class="num gap ${g.cls}" title="Évolution du total depuis le relevé précédent">${esc(g.txt)}</td>
        <td class="act"><button type="button" class="btn small" data-x="menu" data-clan="${esc(r.id)}" aria-label="Actions pour ${esc(r.name)}">⋯</button></td></tr>${open.has(r.id)?hist(r):''}`;
    };
    root.innerHTML=`<div class="st8 st-al">
      <section class="card al-card">
        <div class="al-head">
          <div><p class="eyebrow">Alliance</p><h2 class="ct">${s.alliance?esc(s.alliance):'Alliance sans nom'}</h2></div>
          <form class="al-name" data-x="nameForm"><label class="sr" for="alName">Nom de l'alliance</label><input id="alName" data-x="alName" maxlength="40" placeholder="Nom de l'alliance" value="${esc(s.alliance||'')}"><button type="submit" class="btn small">Renommer</button></form>
        </div>
        <form class="al-anote" data-x="aNoteForm"><label class="field"><span>Commentaire sur l'alliance <span class="muted">(officiers seulement)</span></span>
          <textarea data-x="aNote" maxlength="1000" rows="2" placeholder="Accords, contacts, règles de l'alliance…">${esc(s.allianceNote||'')}</textarea></label>
          <button type="submit" class="btn small">Enregistrer le commentaire</button></form>
        <div class="tblwrap"><table class="al-tab" data-x="alTab">
          <thead><tr><th>Clan</th><th class="num">Immortel</th><th class="num">Ombre</th><th class="opt">Date</th><th class="num">Écart</th><th class="act"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${rows.map(row).join('')}</tbody>
          <tfoot><tr><th scope="row">Total de l'alliance</th><td class="num">${esc(num(tot.im))}</td><td class="num">${esc(num(tot.om))}</td><td class="opt"></td><td></td><td></td></tr></tfoot>
        </table></div>
        <p class="cfoot">Dernier relevé de chaque clan. Écart : évolution du total (Immortel + Ombre) depuis le relevé précédent. ${s.allianceShow?'Les membres voient ce tableau (sans aucun pseudo).':'Les membres ne voient pas ce tableau (réglage « Alliance visible des membres » dans Paramètres).'}</p>
      </section>
      <section class="card al-add">
        <h2 class="ct">Ajouter un clan</h2>
        <form data-x="addForm" class="al-addf"><input data-x="clanName" maxlength="40" placeholder="Nom du clan" aria-label="Nom du clan à ajouter"${full?' disabled':''}><button type="submit" class="btn main" data-x="addClan"${full?' disabled':''}>Ajouter un clan</button></form>
        <p class="hint">${full?'20 clans au maximum : retire un clan pour en ajouter un autre.':`${clans.length} / 20 clans. Les points de chaque clan sont saisis par nos officiers.`}</p>
      </section></div>`;

    const apply=j=>{ctx.data=j};
    const rerender=()=>ctx.render();
    const find=id=>rows.find(r=>r.id===id);
    const enter=r=>sheet({title:'Relevé · '+r.name,sub:r.ours?'Points de notre clan au dernier relevé en jeu.':'Points de ce clan relevés en jeu.',
      submit:v=>write(r.ours?'addPoints':'alliancePoints',r.ours?v:Object.assign({clan:r.id},v),apply)}).then(ok=>{if(ok){ui.toast('Relevé enregistré');open.add(r.id);rerender()}});

    $('[data-x=aNoteForm]',root).addEventListener('submit',async e=>{
      e.preventDefault();
      const r=await write('setAllianceName',{name:s.alliance||'',note:$('[data-x=aNote]',root).value},apply);
      if(r===true){ui.toast('Commentaire enregistré');rerender()}else ui.toast(r,'err');
    });
    $('[data-x=nameForm]',root).addEventListener('submit',async e=>{
      e.preventDefault();
      const r=await write('setAllianceName',{name:$('[data-x=alName]',root).value},apply);
      if(r===true){ui.toast('Nom de l\'alliance enregistré');rerender()}else ui.toast(r,'err');
    });
    $('[data-x=addForm]',root).addEventListener('submit',async e=>{
      e.preventDefault();
      const name=$('[data-x=clanName]',root).value.trim();
      if(!name)return ui.toast('Indique le nom du clan.','err');
      const r=await write('allianceClan',{op:'add',name},apply);
      if(r===true){ui.toast('Clan ajouté');rerender()}else ui.toast(r,'err');
    });
    root.addEventListener('click',async e=>{
      const b=e.target.closest('button[data-x]');if(!b)return;
      const r=find(b.dataset.clan);
      if(b.dataset.x==='menu'&&r){
        const acts=[{label:'Saisir un relevé',value:'pts',kind:'main'},{label:r.note?'Modifier le commentaire':'Ajouter un commentaire',value:'note'},{label:open.has(r.id)?'Masquer l\'historique':'Historique des relevés',value:'hist'}];
        if(!r.ours)acts.push({label:'Renommer',value:'ren'},{label:'Retirer de l\'alliance',value:'del',kind:'danger'});
        const v=await ui.sheet({title:r.name,html:`<p class="muted">${r.pts.length} relevé${r.pts.length>1?'s':''}.</p>`,actions:acts}).done;
        if(v==='pts')enter(r);
        else if(v==='note'){
          const note=await askNote(r);
          if(note!==null){const w=await write('allianceClan',{op:'note',id:r.id,note},apply);if(w===true){ui.toast('Commentaire enregistré');rerender()}else ui.toast(w,'err')}
        }
        else if(v==='hist'){open.has(r.id)?open.delete(r.id):open.add(r.id);rerender()}
        else if(v==='ren'){
          const name=await ask('Renommer le clan','Nouveau nom',r.name,'Renommer');
          if(name){const w=await write('allianceClan',{op:'rename',id:r.id,name},apply);if(w===true){ui.toast('Clan renommé');rerender()}else ui.toast(w,'err')}
        }
        else if(v==='del'){
          if(!await ui.confirm(`Retirer « ${r.name} » de l'alliance ? Ses ${r.pts.length} relevés seront supprimés.`,{title:'Retirer un clan',ok:'Retirer',danger:true}))return;
          const w=await write('allianceClan',{op:'remove',id:r.id},apply);if(w===true){open.delete(r.id);ui.toast('Clan retiré');rerender()}else ui.toast(w,'err');
        }
      }else if(b.dataset.x==='pdel'&&r){
        const p=r.pts[+b.dataset.i];
        if(!p||!await ui.confirm(`Supprimer le relevé du ${ui.fmtDay(p.d,{year:true})} (Immortel ${num(p.im)}, Ombre ${num(p.om)}) ?`,{title:'Supprimer un relevé',ok:'Supprimer',danger:true}))return;
        const w=r.ours?await write('deletePoints',{id:p.id},apply):await write('allianceDelPoints',{clan:r.id,i:+b.dataset.i},apply);
        if(w===true){ui.toast('Relevé supprimé');rerender()}else ui.toast(w,'err');
      }
    });
  }
  /** Commentaire d'un clan (500 caractères, peut être vidé) : renvoie le texte ou null (annulé). */
  function askNote(r){
    return ui.sheet({title:'Commentaire · '+r.name,html:`<form class="pts-form"><label class="field"><span>Commentaire des officiers</span>
      <textarea data-x="note" maxlength="500" rows="4" placeholder="Contact, diplomatie, remarques…">${esc(r.note||'')}</textarea></label>
      <div class="pts-acts"><button type="button" class="btn" data-x="ncancel">Annuler</button><button type="submit" class="btn main">Enregistrer</button></div></form>`,
      body:(b,close)=>{
        $('[data-x=ncancel]',b).onclick=()=>close(null);
        $('form',b).addEventListener('submit',e=>{e.preventDefault();close($('[data-x=note]',b).value.trim())});
        setTimeout(()=>{try{$('[data-x=note]',b).focus()}catch(e){}},30);
      }}).done;
  }
  /** Feuille à un champ texte : renvoie le texte saisi (non vide) ou null. */
  function ask(title,label,value,ok){
    return ui.sheet({title,html:`<form class="pts-form"><label class="field"><span>${esc(label)}</span><input data-x="ask" maxlength="40" value="${esc(value||'')}" required></label>
      <div class="pts-acts"><button type="button" class="btn" data-x="acancel">Annuler</button><button type="submit" class="btn main">${esc(ok||'Valider')}</button></div></form>`,
      body:(b,close)=>{
        $('[data-x=acancel]',b).onclick=()=>close(null);
        $('form',b).addEventListener('submit',e=>{e.preventDefault();const t=$('[data-x=ask]',b).value.trim();if(t)close(t)});
        setTimeout(()=>{try{$('[data-x=ask]',b).select()}catch(e){}},30);
      }}).done;
  }
  ER2.allianceView=allianceView;
  if(ER2.page==='officiers')ER2.subs.register('stats','alliance',{label:'Alliance',order:40,render:allianceView});

  /* ---------- carte Alliance de l'espace membre ---------- */
  /**
   * Remplit root avec la carte de l'alliance (agrégats, aucun pseudo). Ne fait rien (root masqué) si l'alliance
   * n'est pas visible des membres. Renvoie la réponse d'allianceView, ou null.
   */
  ER2.allianceCard=async(root,me)=>{
    if(!root)return null;
    me=me||ER2.me||{};
    const officer=me.user&&me.user.role==='admin';
    if(!officer&&!(me.clan&&me.clan.allianceShow)){root.hidden=true;root.innerHTML='';return null}
    let j;
    try{j=await api('allianceView')}catch(e){root.hidden=true;root.innerHTML='';return null}
    const list=[{name:j.ours&&j.ours.name||(me.clan&&me.clan.name)||'Eternal Reapers',last:j.ours&&j.ours.last,ours:true},...(j.clans||[])];
    const tot=list.reduce((a,c)=>{if(c.last){a.im+=+c.last.im||0;a.om+=+c.last.om||0}return a},{im:0,om:0});
    root.hidden=false;
    root.innerHTML=`<section class="card st-acard" data-x="allianceCard">
      <h2 class="ct">${j.name?'Alliance '+esc(j.name):'Alliance'}</h2>
      <table class="al-mini"><thead><tr><th>Clan</th><th class="num">Immortel</th><th class="num">Ombre</th></tr></thead>
      <tbody>${list.map(c=>`<tr class="${c.ours?'ours':''}"><th scope="row">${esc(c.name)}</th><td class="num im">${c.last?esc(num(c.last.im)):'—'}</td><td class="num om">${c.last?esc(num(c.last.om)):'—'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">Total</th><td class="num">${esc(num(tot.im))}</td><td class="num">${esc(num(tot.om))}</td></tr></tfoot></table>
      <p class="cfoot">Derniers relevés saisis par les officiers.</p></section>`;
    return j;
  };
})();
