'use strict';
// Membres et groupes › Pseudo / retour (officiers) : changer un pseudo, faire revenir un ancien, réunir deux fiches.
(()=>{
  const opt=(m,extra)=>`<option value="${esc(m.id)}">${esc(m.n)}${extra||(m.a?'':' (ancien'+(m.x?', parti le '+offDate(m.x):'')+')')}</option>`;
  const count=(data,id)=>({
    presence:Object.values((data.presence||{})[id]||{}).reduce((n,c)=>n+Object.values(ER2.slots(c)).filter(v=>v==='oui'||v==='non').length,0),
    avail:Object.values((data.avail||{})[id]||{}).reduce((n,c)=>n+Object.values(ER2.slots(c)).filter(Boolean).length,0),
    abs:((data.absences||{})[id]||[]).length});
  const sum=c=>`${c.presence} présence${c.presence>1?'s':''} notée${c.presence>1?'s':''}, ${c.avail} réponse${c.avail>1?'s':''}, ${c.abs} absence${c.abs>1?'s':''} déclarée${c.abs>1?'s':''}`;

  function view(root,ctx){
    const all=ctx.data.members.slice().sort(byName), active=all.filter(m=>m.a), old=all.filter(m=>!m.a);
    const select=(name,list,label)=>`<label class="field"><span>${label}</span><select name="${name}" required><option value="">Choisir…</option>${list.map(m=>opt(m)).join('')}</select></label>`;
    root.innerHTML=`<div class="xfer">
      <section class="card" data-x="rename"><h2 class="ct">1. Un joueur change de pseudo</h2>
        <p class="hint">Ses présences, ses réponses et son mot de passe restent. L'ancien pseudo reste reconnu (connexion et captures).</p>
        <form>${select('id',active,'Joueur')}<label class="field"><span>Nouveau pseudo</span><input name="n" maxlength="30" required autocomplete="off"></label>
          <button class="btn main" type="submit">Changer le pseudo</button></form></section>
      <section class="card" data-x="back"><h2 class="ct">2. Un ancien membre revient</h2>
        <p class="hint">Sa fiche et tout son historique sont repris. Il reçoit un nouveau code d'activation.</p>
        ${old.length?`<form>${select('id',old,'Ancien membre')}<label class="field"><span>Nouveau pseudo (vide = le même)</span><input name="n" maxlength="30" autocomplete="off"></label>
          <button class="btn main" type="submit">Le faire revenir</button></form>`:'<p class="muted">Aucun ancien membre.</p>'}</section>
      <section class="card" data-x="merge"><h2 class="ct">3. Deux fiches pour la même personne</h2>
        <p class="hint">Par exemple un joueur revenu ou renommé qui a été ajouté à neuf. Les données de l'ancienne fiche passent sur la fiche gardée, puis l'ancienne disparaît.</p>
        <form>${select('from',all,'Ancienne fiche (à retirer)')}${select('to',active,'Fiche à garder')}
          <p class="muted" data-x="what" aria-live="polite"></p>
          <button class="btn main" type="submit">Transférer les données</button></form></section>
    </div>`;
    const done=(j,msg)=>{if(!j)return;ctx.data=j;ctx.render();ER2.drawChrome();ui.toast(msg)};
    const form=x=>$(`[data-x=${x}] form`,root);
    form('rename').addEventListener('submit',async e=>{
      e.preventDefault();const f=e.target, m=ctx.get(f.elements.id.value), n=f.elements.n.value.trim();if(!m||!n)return;
      done(await save('updateMember',{id:m.id,n}),`${m.n} s'appelle maintenant ${n}`);
    });
    if(form('back'))form('back').addEventListener('submit',async e=>{
      e.preventDefault();const f=e.target, m=ctx.get(f.elements.id.value), n=f.elements.n.value.trim();if(!m)return;
      let j=await save('restoreMember',{id:m.id});if(!j)return;
      if(n&&n!==m.n)j=await save('updateMember',{id:m.id,n})||j;
      ctx.data=j;ER2.drawChrome();
      const back=j.members.find(x=>x.id===m.id), code=back&&ctx.codeOf(back);
      ctx.render();
      if(code&&await ui.sheet({title:'Retour de '+back.n,html:`<p class="hint">Choisis son équipe dans sa fiche, et envoie-lui ce message en privé.</p><pre class="t-resetmsg">${esc(inviteFor(j,back,code))}</pre>`,
        actions:[{label:'Fermer',value:false},{label:'Copier le message',value:true,kind:'main'}]}).done===true)copyText(inviteFor(j,back,code),'Message copié, envoie-le en message privé');
    });
    const merge=form('merge'), what=$('[data-x=what]',root);
    merge.addEventListener('change',()=>{
      const a=ctx.get(merge.elements.from.value), b=ctx.get(merge.elements.to.value);
      what.textContent=a?`À transférer depuis ${a.n} : ${sum(count(ctx.data,a.id))}.${b?` ${b.n} a déjà ${sum(count(ctx.data,b.id))}.`:''}`:'';
    });
    merge.addEventListener('submit',async e=>{
      e.preventDefault();const a=ctx.get(merge.elements.from.value), b=ctx.get(merge.elements.to.value);if(!a||!b)return;
      if(a.id===b.id)return ui.toast('Choisis deux fiches différentes.','err');
      if(!(await ui.confirm(`Transférer les données de ${a.n} vers ${b.n} ?\nLa fiche ${a.n} disparaît et ses appareils sont déconnectés. Si les deux ont une valeur le même soir, celle de ${b.n} est gardée. Cette opération ne s'annule pas depuis le site.`,{title:'Réunir deux fiches',ok:'Transférer',danger:true})))return;
      done(await save('transferMember',{from:a.id,to:b.id}),`Données de ${a.n} réunies avec ${b.n}`);
    });
  }
  ER2.subs.register('members','transfer',{label:'Pseudo et retour',short:'Retour',order:28,render:view});
})();
