'use strict';
// Officiers : Statistiques › Historique = l'historique des ACTIONS du site (qui fait quoi : membre, chef de guerre, officier, root).
// Paramètres › Conservation des données : durée de conservation du journal d'actions et des captures.
// 30 lignes par page, recherche, filtres (qui, fonctionnalité), mois et sens du tri. Données : activityList (lib_activity.php).
(()=>{
  const MOIS=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  const mlabel=ym=>{const [y,m]=ym.split('-');return MOIS[+m-1]+' '+y};
  const when=ts=>{const d=new Date(ts*1000),p=n=>String(n).padStart(2,'0');return `${p(d.getDate())}/${p(d.getMonth()+1)} ${p(d.getHours())}:${p(d.getMinutes())}`};
  const ROLE_CLS={membre:'neutral',chef:'gold',officier:'ok',root:'no'};
  const S={month:'',role:'',who:'',cat:'',q:'',order:'desc',page:1,day:''};
  /** Calendrier du mois : les jours avec de l'activité sont cliquables (filtre sur ce jour) ; « Tout le mois » retire le filtre.
   *  o : {month:'AAAA-MM', days:{jour:nb}, sel:'AAAA-MM-JJ'|'', onMonth(delta), onPick(date|'')} */
  ER2.dayCal=function(el,o){
    const [y,m]=o.month.split('-').map(Number), lead=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7, nb=new Date(Date.UTC(y,m,0)).getUTCDate();
    const cells=['L','M','M','J','V','S','D'].map(d=>`<span class="dc-w">${d}</span>`);for(let i=0;i<lead;i++)cells.push('<span></span>');
    for(let d=1;d<=nb;d++){
      const ds=`${o.month}-${String(d).padStart(2,'0')}`, n=(o.days&&o.days[d])||0;
      cells.push(n?`<button type="button" class="dc-d on${ds===o.sel?' sel':''}" data-day="${ds}" title="${n} action${n>1?'s':''}" aria-label="${d} : ${n} action${n>1?'s':''}">${d}</button>`:`<span class="dc-d">${d}</span>`);
    }
    el.innerHTML=`<div class="dc-h"><button type="button" class="dc-n" data-dm="-1" aria-label="Mois précédent">‹</button><b>${esc(MOIS[m-1].charAt(0).toUpperCase()+MOIS[m-1].slice(1))} ${y}</b><button type="button" class="dc-n" data-dm="1" aria-label="Mois suivant">›</button></div>
      <div class="dc-g">${cells.join('')}</div>${o.sel?'<button type="button" class="btn small dc-all" data-day="">Tout le mois</button>':''}`;
    el.onclick=e=>{const b=e.target.closest('[data-dm]'),d=e.target.closest('[data-day]');if(b)o.onMonth(+b.dataset.dm);else if(d)o.onPick(d.dataset.day)};
  };

  function drawActivity(v){
    v.innerHTML=`<h2 class="ct act-ttl">Historique des actions</h2><p class="hint act-help">Qui a fait quoi sur le site : réponses, présences, saisies des chefs, actions des officiers, connexions.</p>
      <div class="act-bar">
        <label class="field"><span>Mois</span><select data-x="month" aria-label="Mois"></select></label>
        <label class="field"><span>Qui</span><select data-x="role" aria-label="Filtrer par rôle"><option value="">Tous</option></select></label>
        <label class="field" data-x="whoF" hidden><span>Personne</span><select data-x="who" aria-label="Filtrer par personne"><option value="">Toutes</option></select></label>
        <label class="field"><span>Fonctionnalité</span><select data-x="cat" aria-label="Filtrer par fonctionnalité"><option value="">Toutes</option></select></label>
        <label class="field act-q"><span>Recherche</span><input type="search" data-x="q" maxlength="60" placeholder="Pseudo, action, événement…" value="${esc(S.q)}" aria-label="Rechercher dans l'activité"></label>
        <button type="button" class="btn small act-ord" data-x="order" aria-label="Changer le sens du tri"></button>
        <div class="dc act-cal" data-x="cal" aria-label="Calendrier de l'activité"></div>
      </div>
      <p class="muted act-count" data-x="count" aria-live="polite"></p>
      <div data-x="list"><div class="skeleton stg-sk"></div></div>
      <div class="act-pager" data-x="pager"></div>`;
    const x=n=>$(`[data-x=${n}]`,v);
    let timer=0, seq=0, filled=false;
    const fill=j=>{
      if(filled)return;filled=true;
      x('month').innerHTML=j.months.map(m=>`<option value="${esc(m)}">${esc(mlabel(m))}</option>`).join('');
      x('role').innerHTML+=Object.entries(j.roles).map(([k,l])=>`<option value="${esc(k)}">${esc(l)}</option>`).join('');
      x('cat').innerHTML+=Object.entries(j.cats).map(([k,l])=>`<option value="${esc(k)}">${esc(l)}</option>`).join('');
    };
    const sync=j=>{
      x('month').value=j.month;x('role').value=S.role;x('cat').value=S.cat;
      x('order').textContent=S.order==='desc'?'Plus récent d\'abord ↓':'Plus ancien d\'abord ↑';
    };
    const rows=j=>j.rows.length?`<table class="act-tbl"><thead><tr><th>Date</th><th>Qui</th><th>Fonctionnalité</th><th>Action</th></tr></thead><tbody>${j.rows.map(r=>
      `<tr><td class="act-when" data-l="Date">${esc(when(r.ts))}</td>
        <td data-l="Qui"><b>${esc(r.n||'—')}</b> ${ui.badge(j.roles[r.r]||r.r,ROLE_CLS[r.r]||'neutral')}</td>
        <td data-l="Fonctionnalité">${esc(j.cats[r.c]||r.c)}</td>
        <td class="act-do" data-l="Action">${esc(r.a)}${r.d?` <span class="muted">· ${esc(r.d)}</span>`:''}</td></tr>`).join('')}</tbody></table>`
      :'<p class="hint">Aucune activité pour ces filtres.</p>';
    const pager=j=>j.pages<=1?'':`<button type="button" class="btn small" data-x="prev"${j.page<=1?' disabled':''}>‹ Précédent</button>
      <span class="act-pg">Page ${j.page} / ${j.pages}</span><button type="button" class="btn small" data-x="next"${j.page>=j.pages?' disabled':''}>Suivant ›</button>`;
    async function load(){
      const my=++seq;
      try{
        const j=await api('activityList',{month:S.month,role:S.role,cat:S.cat,q:S.q,order:S.order,page:S.page,day:S.day,who:S.who});
        if(my!==seq)return;
        fill(j);S.month=j.month;S.page=j.page;sync(j);
        if(S.day&&S.day.slice(0,7)!==j.month)S.day='';
        // Liste des personnes du rôle choisi (chef de guerre, officier ou membre)
        x('whoF').hidden=!S.role;
        if(S.role){const sel=x('who');sel.innerHTML='<option value="">Toutes</option>'+(j.people||[]).map(p=>`<option value="${esc(p.id)}">${esc(p.n)}</option>`).join('');sel.value=(j.people||[]).some(p=>p.id===S.who)?S.who:''}
        ER2.dayCal(x('cal'),{month:j.month,days:j.days,sel:S.day,
          onMonth:dl=>{const [yy,mm]=j.month.split('-').map(Number),t=new Date(Date.UTC(yy,mm-1+dl,1));S.month=t.getUTCFullYear()+'-'+String(t.getUTCMonth()+1).padStart(2,'0');S.day='';S.page=1;load()},
          onPick:d=>{S.day=d;S.page=1;load()}});
        x('count').textContent=`${j.total} action${j.total>1?'s':''} · ${j.perPage} par page`;
        x('list').innerHTML=rows(j);x('pager').innerHTML=pager(j);
      }catch(e){if(my===seq)x('list').innerHTML=`<p class="err">${esc(e.message)}</p>`}
    }
    v.addEventListener('change',e=>{
      const k=e.target.dataset&&e.target.dataset.x;
      if(k==='month'||k==='role'||k==='cat'||k==='who'){S[k]=e.target.value;if(k==='month')S.day='';if(k==='role')S.who='';S.page=1;load()}
    });
    v.addEventListener('input',e=>{
      if(e.target.dataset&&e.target.dataset.x==='q'){clearTimeout(timer);timer=setTimeout(()=>{S.q=e.target.value.trim();S.page=1;load()},300)}
    });
    v.addEventListener('click',e=>{
      const b=e.target.closest('[data-x]');if(!b)return;
      if(b.dataset.x==='order'){S.order=S.order==='desc'?'asc':'desc';S.page=1;load()}
      else if(b.dataset.x==='prev'&&S.page>1){S.page--;load();v.scrollIntoView({block:'start'})}
      else if(b.dataset.x==='next'){S.page++;load();v.scrollIntoView({block:'start'})}
    });
    return load();
  }
  /* ---------- Paramètres › Conservation des données ---------- */
  let RET=null;   // dernière carte affichée : {v, dirty, save}
  const KEEP=[[3,'3 mois'],[6,'6 mois'],[12,'1 an'],[24,'2 ans'],[36,'3 ans']];
  function drawRetention(v,ctx){
    const s=ctx.data.settings||{}, cur=+s.actKeepMonths||12, days=+s.retentionDays||60;
    v.innerHTML=`<form class="card retention" novalidate>
      <label class="field"><span>Historique des actions (qui fait quoi)</span>
        <select name="actKeepMonths">${KEEP.map(([n,l])=>`<option value="${n}"${n===cur?' selected':''}>${l}</option>`).join('')}</select></label>
      <p class="hint">Au-delà de cette durée, les mois les plus anciens sont supprimés définitivement (tout de suite quand tu raccourcis).</p>
      <label class="field"><span>Captures d'écran gardées (jours)</span><input type="number" name="retentionDays" min="14" max="180" step="1" value="${days}" inputmode="numeric"></label>
      <p class="hint">De 14 à 180 jours. Les captures plus anciennes sont supprimées automatiquement.</p>
      <p class="err" data-x="err" role="alert"></p>
      <button type="submit" class="btn main">Enregistrer</button></form>`;
    const f=$('form',v), err=$('[data-x=err]',v), read=()=>f.actKeepMonths.value+'|'+f.retentionDays.value;
    let init=read(), kept=+f.actKeepMonths.value;
    /** Enregistre ; false si la confirmation est refusée, exception si la valeur ou l'envoi échoue. */
    const save=async()=>{
      err.textContent='';
      const d=Math.round(+f.retentionDays.value), btn=$('button[type=submit]',f), m=+f.actKeepMonths.value;
      try{
        if(!(d>=14&&d<=180))throw new Error('Captures : de 14 à 180 jours.');
        if(m<kept&&!(await ui.confirm(`Garder l'historique ${KEEP.find(k=>k[0]===m)[1]} seulement ? Les mois plus anciens sont supprimés tout de suite, sans retour possible.`,{ok:'Raccourcir'})))return false;
        btn.disabled=true;
        const j=await api('setRetention',{actKeepMonths:m,retentionDays:d});
        ctx.data=j;init=read();kept=m;ui.toast(j.purged?`Enregistré · ${j.purged} mois supprimé${j.purged>1?'s':''}`:'Réglages enregistrés');
      }catch(x){err.textContent=x.message;throw x}
      finally{btn.disabled=false}
    };
    f.addEventListener('submit',e=>{e.preventDefault();save().catch(()=>{})});
    RET={v,dirty:()=>read()!==init,save};
  }
  if(ER2.page==='officiers'){
    ER2.subs.register('stats','activity',{label:'Historique',short:'Historique',order:66,wide:true,render:drawActivity});
    ER2.settingsSections.register('retention',{order:84,title:'Conservation des données',render:drawRetention,
      dirty:()=>!!RET&&RET.v.isConnected&&RET.dirty(),save:()=>RET.save()});
  }
})();
