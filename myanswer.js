'use strict';
// Chef de guerre : « Mes présences » : il répond lui-même aux prochains événements, comme un membre (mêmes réponses que
// l'espace membre : Présent / Absent / Pas sûr), sans quitter sa page. Même action (setAvail), mêmes verrous (veille de l'événement).
(()=>{
  const TXT={oui:'présent',non:'absent',pas_sur:'pas sûr'};
  const CH=[['oui','Présent'],['non','Absent'],['pas_sur','Pas sûr']];
  /** el : conteneur ; me : ER2.me (événements du compte) ; onChange(clé, réponse) : après chaque réponse enregistrée. */
  ER2.myAnswers=function(el,me,onChange){
    const today=(me&&me.today)||'';
    const evs=((me&&me.events)||[]).filter(e=>!e.cancelled&&e.st!=='private'&&e.open!==false&&e.date>=today).slice(0,6);
    if(!el)return;
    if(!evs.length||me.sys){el.hidden=true;el.innerHTML='';return}
    el.hidden=false;
    el.innerHTML=`<h2 class="ct">Mes présences</h2><p class="hint">Réponds toi aussi à l'avance, comme un membre.</p>
      <ul class="mine-list">${evs.map(e=>`<li class="mine-row" data-ev="${esc(e.key)}">
        <div class="mine-t"><b>${esc(e.label)}</b><small>${esc(ui.fmtEvent(e))}${e.locked?' · 🔒 figé':''}</small></div>
        <div class="mine-c" role="group" aria-label="${esc('Ma réponse : '+e.label)}">${CH.map(([v,l])=>`<button type="button" class="${v}${e.rsvp===v?' on':''}" data-v="${v}" aria-pressed="${e.rsvp===v}"${e.locked?' disabled':''}>${l}</button>`).join('')}</div>
        ${e.locked?'<p class="hint mine-note">Les tableaux sont faits : pour une absence, préviens sur le canal Discord des absences.</p>':''}</li>`).join('')}</ul>`;
    const paint=(row,v)=>row.querySelectorAll('button[data-v]').forEach(k=>{const on=k.dataset.v===v;k.classList.toggle('on',on);k.setAttribute('aria-pressed',on)});
    // Réponse changée ailleurs sur la page (tableau des disponibilités) : les boutons suivent
    el.setAnswer=(key,v)=>{const e=evs.find(k=>k.key===key), row=e&&el.querySelector(`[data-ev="${CSS.escape(key)}"]`);if(row){e.rsvp=v;paint(row,v)}};
    el.addEventListener('click',async x=>{
      const b=x.target.closest('button[data-v]');if(!b||b.disabled)return;
      const row=b.closest('[data-ev]'), e=evs.find(k=>k.key===row.dataset.ev);if(!e)return;
      const v=e.rsvp===b.dataset.v?'':b.dataset.v, was=e.rsvp;
      row.querySelectorAll('button[data-v]').forEach(k=>k.disabled=true);
      try{
        await api('setAvail',{event:e.key,v});e.rsvp=v;
        paint(row,v);
        if(onChange)onChange(e.key,v);
        ui.toast(v?'Réponse enregistrée : '+TXT[v]:'Réponse effacée');
      }catch(err){e.rsvp=was;ui.toast(err.message,'err')}
      finally{row.querySelectorAll('button[data-v]').forEach(k=>k.disabled=!!e.locked)}
    });
  };
})();
