'use strict';
// Page chef : « Relancer mon équipe ». Le chef choisit un modèle (ou écrit librement), insère des variables, puis copie
// le message joueur par joueur (avec son pseudo) ou pour tout le groupe. Les tags Discord et Battle.net de ses joueurs
// (action squad, réservée aux chefs, limitée à son équipe) sont à côté pour les contacter. Aucun envoi automatique.
// « Mes messages » : le chef enregistre ses messages personnalisés sur le serveur (relanceTpls / relanceSave, 8 au plus),
// il les retrouve sur tous ses appareils.
(()=>{
  const KEY='er2relance';
  const PRESETS=[
    ['dispo','Dispo GdO','Salut {pseudo} ! Tu seras dispo pour la {evenement} du {date} à {heure} ? Si tu ne l\'as pas déjà fait, pense à noter ta présence sur l\'outil : {lien}'],
    ['note','Noter sa présence','Salut {pseudo} ! Pense à noter tes dispos de la semaine sur l\'outil, ça aide à faire les équipes : {lien}'],
    ['norite','Pas de rite','Salut {pseudo} ! Ce dimanche, pas de rite pour l\'ensemble du clan.'],
    ['allrite','Tout le clan en rite','Salut {pseudo} ! Ce dimanche, tout le clan doit venir en rite. Note ta présence sur l\'outil : {lien}']
  ];
  const VARS=[['pseudo','Pseudo'],['evenement','Événement'],['date','Date'],['heure','Heure'],['equipe','Équipe'],['lien','Lien du site']];
  const load=()=>{try{return localStorage.getItem(KEY)||''}catch(e){return ''}};
  const store=v=>{try{localStorage.setItem(KEY,v)}catch(e){}};

  ER2.relanceCard=async function(el,o){
    const info=o.info||{};
    const vals=pseudo=>({pseudo,evenement:info.label||'GdO',date:info.date?ui.fmtDay(info.date).toLowerCase():'',heure:info.time||'',
      equipe:(o.team||'')+(o.partName?' ('+o.partName+')':''),lien:new URL('./',location.href).href});
    const fill=(t,pseudo)=>t.replace(/\{(pseudo|evenement|date|heure|equipe|lien)\}/g,(_,k)=>vals(pseudo)[k]);
    el.innerHTML=`<h2 class="ct">Relancer mon équipe</h2>
      <div class="grel-pre" role="group" aria-label="Modèles">${PRESETS.map(([k,l])=>`<button type="button" class="chip" data-pre="${k}">${esc(l)}</button>`).join('')}</div>
      <div class="grel-mine" data-x="mine" hidden><span class="grel-lbl">Mes messages :</span><span class="grel-mlist" data-x="mlist"></span></div>
      <textarea data-x="tpl" rows="4" maxlength="800" aria-label="Message de relance"></textarea>
      <form class="grel-save" data-x="saveF" novalidate><input data-x="mname" maxlength="30" placeholder="Nom du message (ex. : Rappel jeudi)" aria-label="Nom du message à enregistrer"><button type="submit" class="btn small">Enregistrer ce message</button></form>
      <div class="grel-vars">Insérer : ${VARS.map(([k,l])=>`<button type="button" class="chip" data-var="{${k}}">${l}</button>`).join('')}</div>
      <p class="grel-prev" data-x="prev"></p>
      <div class="grel-all"><button type="button" class="btn small" data-x="all">Copier pour tout le groupe</button></div>
      <ul class="grel-list" data-x="list"><li class="muted">Chargement des joueurs…</li></ul>`;
    const x=n=>$(`[data-x=${n}]`,el), tpl=x('tpl');
    tpl.value=load()||PRESETS[0][2];
    const prev=()=>{x('prev').textContent=fill(tpl.value,'Pseudo');store(tpl.value)};
    tpl.addEventListener('input',prev);prev();
    // Mes messages enregistrés : un clic remplit le texte, × le supprime (après confirmation)
    let mine=[];
    const paintMine=()=>{x('mine').hidden=!mine.length;
      x('mlist').innerHTML=mine.map(t=>`<span class="grel-m"><button type="button" class="chip" data-mine="${esc(t.id)}" title="${esc(t.t)}">${esc(t.n)}</button><button type="button" class="grel-del" data-del="${esc(t.id)}" aria-label="Supprimer le message ${esc(t.n)}" title="Supprimer">×</button></span>`).join('')};
    api('relanceTpls').then(j=>{mine=j.list||[];paintMine()}).catch(()=>{});
    x('saveF').addEventListener('submit',async e=>{
      e.preventDefault();
      const name=x('mname').value.trim(), b=$('button',x('saveF'));
      if(!tpl.value.trim()){ui.toast('Le message est vide.','err');return tpl.focus()}
      if(!name){ui.toast('Donne un nom au message.','err');return x('mname').focus()}
      const again=mine.some(t=>t.n.toLowerCase()===name.toLowerCase());
      if(again&&!await ui.confirm(`Remplacer le message « ${name} » ?`,{ok:'Remplacer'}))return;
      b.disabled=true;
      try{const j=await api('relanceSave',{name,text:tpl.value});mine=j.list||[];paintMine();x('mname').value='';ui.toast(again?'Message remplacé':'Message enregistré')}
      catch(err){ui.toast(err.message,'err')}
      finally{b.disabled=false}
    });
    el.addEventListener('click',e=>{
      const p=e.target.closest('[data-pre]');if(p){tpl.value=PRESETS.find(z=>z[0]===p.dataset.pre)[2];prev();return}
      const mn=e.target.closest('[data-mine]');if(mn){const t=mine.find(z=>z.id===mn.dataset.mine);if(t){tpl.value=t.t;x('mname').value=t.n;prev()}return}
      const dl=e.target.closest('[data-del]');if(dl){const t=mine.find(z=>z.id===dl.dataset.del);if(!t)return;
        ui.confirm(`Supprimer le message « ${t.n} » ?`,{ok:'Supprimer'}).then(ok=>ok&&api('relanceSave',{delete:t.id}).then(j=>{mine=j.list||[];paintMine();ui.toast('Message supprimé')}).catch(err=>ui.toast(err.message,'err')));return}
      const v=e.target.closest('[data-var]');
      if(v){const s=tpl.selectionStart??tpl.value.length,en=tpl.selectionEnd??s;tpl.setRangeText(v.dataset.var,s,en,'end');tpl.focus();prev();return}
      const c=e.target.closest('[data-copy]');if(c){copyText(c.dataset.copy,c.dataset.label||'Copié');return}
      const m=e.target.closest('[data-msg]');if(m){copyText(fill(tpl.value,m.dataset.msg),'Message copié pour '+m.dataset.msg);return}
    });
    x('all').onclick=()=>copyText(fill(tpl.value,'à tous').replace(/^Salut à tous !/,'Salut à tous !'),'Message copié pour tout le groupe');
    let sq;
    try{sq=await api('squad')}catch(e){x('list').innerHTML=`<li class="muted">${esc(e.message)}</li>`;return}
    const rows=sq.rows.filter(r=>!o.team||r.team===o.team).sort((a,b)=>(b.lead-a.lead)||a.n.localeCompare(b.n,'fr'));
    const tag=(v,label,copy)=>v?`<button type="button" class="chip grel-tag" data-copy="${esc(copy||v)}" data-label="${esc(label+' copié')}" title="Copier ${esc(label)}">${esc(label==='Discord'?'@'+v:v)}</button>`:'';
    x('list').innerHTML=rows.map(r=>`<li><span class="grel-n" title="${esc(r.n)}"><b>${esc(r.n)}</b>${r.lead?' ♛':''}</span>
      <button type="button" class="btn small" data-msg="${esc(r.n)}" aria-label="Copier le message pour ${esc(r.n)}">Copier</button><span class="grel-tags">${tag(r.discord,'Discord',r.discordId?'<@'+r.discordId+'>':r.discord)}${tag(r.btag,'Battle.net')}</span></li>`).join('')||'<li class="muted">Aucun joueur.</li>';
  };
})();
