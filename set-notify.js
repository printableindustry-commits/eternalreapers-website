'use strict';
// Lot L9 — Paramètres > Notifications Discord : salons (webhooks) des absences et des rappels, délai du rappel,
// types concernés, test d'envoi, état de la tâche planifiée. Les adresses des webhooks ne reviennent jamais du serveur :
// on n'affiche que leur état (configuré, nom du salon, fin de l'adresse, cassé).
(()=>{
  const DELAYS=[[30,'30 minutes avant'],[60,'1 heure avant'],[120,'2 heures avant'],[180,'3 heures avant'],[1440,'24 heures avant (la veille)']];
  const WHAT={abs:'absences',rem:'rappels'};
  let S=null;      // état serveur (notifyGet)
  let P=null;      // modifications en attente : {absUrl?, absLabel?, remUrl?, remLabel?, absOn, remOn, remDelay, remKinds}
  let root=null;

  const ago=(ts,now)=>{
    if(!ts)return 'jamais';
    const m=Math.max(0,Math.round((now-ts)/60));
    if(m<1)return 'à l\'instant';
    if(m<60)return `il y a ${m} min`;
    const h=Math.round(m/60);
    if(h<48)return `il y a ${h} h`;
    return `il y a ${Math.round(h/24)} jours`;
  };
  const base=()=>({absOn:S.absOn,remOn:S.remOn,remDelay:S.remDelay,remKinds:S.remKinds.slice()});
  const dirty=()=>!!(S&&P&&JSON.stringify(P)!==JSON.stringify(base()));

  /** Salon affiché pour un hook, en tenant compte d'une adresse en attente. */
  function hookView(w){
    const st=S[w], url=P[w+'Url'], lab=P[w+'Label'];
    if(url==='')return {set:false};
    if(url!==undefined)return {set:true,label:lab||'Nouveau salon',pending:true};
    return {set:st.set,label:st.label||'Salon configuré',tail:st.tail,broken:st.broken};
  }
  function hookSelect(w){
    const h=hookView(w), on=w==='abs'?P.absOn:P.remOn;
    const opts=h.set
      ?[['on',h.label+(h.pending?' (à enregistrer)':''),on],['off','Désactivé',!on],['new','Changer de salon…'],['remove','Retirer ce salon']]
      :[['none','Aucun salon',true],['new','Ajouter un salon…']];
    return `<select data-x="${w}Sel" aria-label="Canal des ${WHAT[w]}">${opts.map(([v,l,sel])=>`<option value="${v}"${sel?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  }

  function draw(){
    if(!root)return;
    const now=S.now, lastRun=S.cron.lastRun;
    const alerts=[];
    for(const w of ['abs','rem'])if(S[w].broken&&P[w+'Url']===undefined)
      alerts.push(`Le salon des ${WHAT[w]}${S[w].label?' « '+S[w].label+' »':''} ne répond plus (webhook supprimé). Colle une nouvelle adresse : rien n'est envoyé d'ici là.`);
    if(S.remOn&&S.rem.set&&(!lastRun||now-lastRun>3*3600))
      alerts.push(lastRun?`La tâche planifiée n'est pas passée depuis ${ago(lastRun,now).replace('il y a ','')} : les rappels ne partent pas.`:'La tâche planifiée n\'a encore jamais tourné : les rappels ne partent pas.');
    root.innerHTML=`<div class="ntf">
      ${alerts.map(a=>`<p class="nalert" role="alert">${esc(a)}</p>`).join('')}
      <label class="field"><span>Canal des absences</span>${hookSelect('abs')}</label>
      <div class="nrow">
        <label class="field"><span>Canal des rappels</span>${hookSelect('rem')}</label>
        <label class="field"><span>Rappel avant l'événement</span><select data-x="delay"${P.remOn&&hookView('rem').set?'':' disabled'}>${DELAYS.map(([v,l])=>`<option value="${v}"${v===P.remDelay?' selected':''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <p class="hint">Le rappel contient le nom de l'événement, l'heure et le lien.</p>
      <button type="button" class="btn nsave" data-x="save"${dirty()?'':' disabled'}>Enregistrer</button>
      <div class="ntests">
        <button type="button" class="btn small" data-x="test" data-w="abs"${S.abs.set?'':' disabled'}><span class="l-long">Tester les absences</span><span class="l-short">Tester absences</span></button>
        <button type="button" class="btn small" data-x="test" data-w="rem"${S.rem.set?'':' disabled'}><span class="l-long">Tester les rappels</span><span class="l-short">Tester rappels</span></button>
      </div>
      <details class="nadv"${alerts.length&&!S.cron.set?' open':''}>
        <summary>Types de rappel et tâche planifiée</summary>
        <h4>Événements rappelés</h4>
        <div class="pills small">${Object.entries(S.types).map(([t,l])=>`<label class="pill"><input type="checkbox" data-x="kind" value="${esc(t)}"${P.remKinds.includes(t)?' checked':''}><span>${esc(l)}</span></label>`).join('')}</div>
        <h4>Tâche planifiée</h4>
        <p class="nstate"><span>Dernier passage : <b data-x="lastRun">${esc(ago(lastRun,now))}</b></span><span>Messages en attente : <b data-x="queue">${esc(S.queue)}</b></span><span>Clé d'appel par URL : <b>${S.cron.set?'créée':'aucune'}</b></span></p>
        <button type="button" class="btn small" data-x="cronKey">${S.cron.set?'Remplacer la clé d\'appel':'Créer une clé d\'appel'}</button>
        <p class="hint">Sur OVH : Hébergement &gt; Tâches planifiées, script <code>eternalreapers-v2/cron.php</code>, toutes les heures (sans clé). Avec une tâche horaire, le rappel part entre 15 min avant et 45 min après l'heure choisie.</p>
        <p class="hint">Conseil : utilise un salon réservé aux officiers pour les absences.</p>
      </details>
    </div>`;
  }

  async function askHook(w){
    const keep={};
    const sh=ui.sheet({title:`Salon des ${WHAT[w]}`,
        html:`<form class="nform" data-x="hookForm">
          <ol class="nsteps"><li>Dans Discord, ouvre les paramètres du salon, puis <b>Intégrations &gt; Webhooks</b>.</li><li>Crée un webhook et clique sur <b>Copier l'URL du webhook</b>.</li><li>Colle l'adresse ici.</li></ol>
          <label class="field"><span>Adresse du webhook</span><input name="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://discord.com/api/webhooks/…" required></label>
          <label class="field"><span>Nom du salon (affiché ici seulement)</span><input name="label" maxlength="40" placeholder="${w==='abs'?'#absences-officiers':'#evenements'}"></label>
          <p class="err" data-x="hookErr"></p></form>`,
        actions:[{label:'Annuler',value:null},{label:'Utiliser ce salon',value:'ok',kind:'main'}]});
    // La feuille est retirée du DOM à la fermeture : on garde les valeurs au fil de la saisie
    const f=$('[data-x=hookForm]',sh.el);
    f.addEventListener('input',()=>{keep.url=f.url.value.trim();keep.label=f.label.value.trim()});
    f.addEventListener('submit',e=>{e.preventDefault();sh.close('ok')});
    setTimeout(()=>f.url.focus(),30);
    const r=(await sh.done)==='ok'&&keep.url?keep:null;
    if(!r)return false;
    if(!/^https?:\/\//.test(r.url)){ui.toast('Adresse invalide : colle l\'URL copiée dans Discord.','err');return false}
    P[w+'Url']=r.url;P[w+'Label']=r.label||(w==='abs'?'#absences':'#evenements');
    if(w==='abs')P.absOn=true;else P.remOn=true;
    return true;
  }

  async function onChange(e){
    const t=e.target, x=t.dataset.x;
    if(x==='absSel'||x==='remSel'){
      const w=x.slice(0,3), on=w+'On';
      if(t.value==='new'){if(!await askHook(w)){draw();return}}
      else if(t.value==='remove'){
        if(!await ui.confirm(`Retirer le salon des ${WHAT[w]} ? Plus aucun message n'y sera envoyé.`,{ok:'Retirer',danger:true})){draw();return}
        P[w+'Url']='';delete P[w+'Label'];P[on]=false;
      }
      else if(t.value==='off')P[on]=false;
      else if(t.value==='on')P[on]=true;
    }else if(x==='delay')P.remDelay=+t.value;
    else if(x==='kind')P.remKinds=$$('[data-x=kind]:checked',root).map(c=>c.value);
    draw();
  }

  async function save(){
    const body=Object.assign({},P);
    const j=await api('setNotify',body);
    S=j;P=base();draw();
    return j;
  }

  async function onClick(e){
    const b=e.target.closest('button[data-x]');if(!b||b.disabled)return;
    const x=b.dataset.x;
    if(x==='save'){
      b.disabled=true;
      try{await save();ui.toast('Notifications enregistrées')}catch(err){ui.toast(err.message,'err');b.disabled=false}
    }else if(x==='test'){
      const w=b.dataset.w;b.disabled=true;
      try{
        const r=await api('testWebhook',{which:w});
        ui.toast(r.ok?`Message de test envoyé dans le salon des ${WHAT[w]}.`:`Discord a refusé le message (code ${r.status||'sans réponse'}). Vérifie l'adresse du webhook.`,r.ok?'ok':'err');
        await refresh(true);
      }catch(err){ui.toast(err.message,'err')}
      finally{b.disabled=false}
    }else if(x==='cronKey'){
      if(S.cron.set&&!await ui.confirm('Remplacer la clé d\'appel ? L\'ancienne adresse de la tâche planifiée cessera de marcher.',{ok:'Remplacer'}))return;
      try{
        const r=await api('genCronKey');
        ui.sheet({title:'Adresse de la tâche planifiée',
          html:`<p class="hint">Elle n'est affichée qu'une fois. C'est un mot de passe : ne la partage pas.</p><textarea class="nkey" readonly rows="3" data-x="cronUrl">${esc(r.url)}</textarea><p class="hint">Si le service le permet, envoie plutôt la clé dans l'en-tête <code>X-ER2-Cron</code>.</p>`,
          actions:[{label:'Copier',value:'copy',kind:'main'},{label:'Fermer',value:null}]}).done.then(v=>{if(v==='copy')copyText(r.url,'Adresse copiée')});
        await refresh(true);
      }catch(err){ui.toast(err.message,'err')}
    }
  }

  async function refresh(keepPending){
    const j=await api('notifyGet');
    S=j;
    if(!keepPending||!P)P=base();
    else for(const k of ['absOn','remOn','remDelay','remKinds'])if(!(k in P))P[k]=base()[k];
    draw();
  }

  ER2.settingsSections.register('notify',{order:50,title:'Notifications Discord',
    render(el){
      root=el;S=null;P=null;
      el.innerHTML='<div class="skeleton" style="height:44px"></div><div class="skeleton" style="height:44px;margin-top:12px"></div>';
      el.addEventListener('change',onChange);
      el.addEventListener('click',onClick);
      refresh().catch(err=>{el.innerHTML=`<p class="err">${esc(err.message)}</p>`});
    },
    dirty,
    save
  });
})();
