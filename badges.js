'use strict';
// Séries et badges discrets (lot L13) — index.html seulement, et seulement pour SOI.
//   ER2.streakFlame(me)   petite flamme + série actuelle, glissée dans son propre compteur de présences (me.streak)
//   ER2.badgesCard(host)  carte « Mes séries et badges » du profil (#/moi), à partir de l'action myBadges
// Aucun classement, aucune donnée d'un autre joueur. Couleurs : jetons var(--…) seulement (css/badges.css).
(function(){
  const E=s=>typeof esc==='function'?esc(s):String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const MONTHS=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
  const short=(dt,today)=>{
    const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dt||''));if(!m)return '';
    return `${+m[3]} ${MONTHS[+m[2]-1]}${today&&m[1]!==String(today).slice(0,4)?' '+m[1]:''}`;
  };
  const FLAME='<svg class="bd-flame" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M8 1.5c.4 2.2 3.8 3.9 3.8 7.4A3.8 3.8 0 0 1 8 12.8a3.8 3.8 0 0 1-3.8-3.9c0-1.6.8-2.6 1.6-3.4.1 1.2.7 2 1.4 2.3C7 6 6.8 3.6 8 1.5z" fill="currentColor"/></svg>';
  const MEDAL='<svg class="bd-ico" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6.5 1.8h7l-2 5h-3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="10" cy="12.2" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9.6l.8 1.7 1.8.2-1.4 1.2.4 1.8-1.6-.9-1.6.9.4-1.8-1.4-1.2 1.8-.2z" fill="currentColor"/></svg>';

  /** Flamme de série pour son propre compteur (rien si la série est nulle). */
  ER2.streakFlame=me=>{
    const n=me&&Number.isInteger(me.streak)?me.streak:0;
    if(n<1)return '';
    const t=`Série en cours : ${n} GdO d'affilée`;
    return `<span class="bd-streak" data-x="streak" role="img" aria-label="${E(t)}" title="${E(t)}">${FLAME}<b>${n}</b></span>`;
  };

  /** Carte du profil : séries et badges, rendue dans host (retirée si l'action échoue). */
  ER2.badgesCard=async host=>{
    if(!host)return;
    let j;
    try{j=await api('myBadges',{})}catch(e){host.remove();return}
    if(!j||!Array.isArray(j.badges)){host.remove();return}
    const today=j.today||'';
    const got=j.badges.filter(b=>b&&b.got), todo=j.badges.filter(b=>b&&!b.got);
    const item=b=>`<li class="bd-badge ${b.got?'got':'todo'}" data-id="${E(b.id)}">${MEDAL}<span class="bd-txt"><b>${E(b.name)}</b><small>${E(b.desc)}</small></span>`
      +`<span class="bd-when">${b.got?(b.date?'le '+E(short(b.date,today)):'en ce moment'):E(b.prog||'pas encore')}</span></li>`;
    const stat=(k,v,l)=>`<div class="bd-stat" data-x="${k}"><b>${+v||0}</b><span>${l}</span></div>`;
    host.innerHTML=`<section class="card bd-card" data-x="badgesCard">
      <h2>Mes séries et badges</h2>
      <p class="hint">Visible seulement par toi. Calculé d'après les présences notées par les chefs : une GdO annulée ou non jouée par ton équipe ne casse pas la série, une absence notée oui.</p>
      <div class="bd-stats">${stat('cur',j.streak,"Série en cours")}${stat('best',j.best,'Meilleure série')}${stat('total',j.total,'GdO jouées')}${stat('rites',j.rites,'Rites joués')}</div>
      ${got.length?`<h3 class="bd-sub">Obtenus</h3><ul class="bd-list" data-x="got">${got.map(item).join('')}</ul>`:'<p class="hint bd-none" data-x="none">Aucun badge pour l\'instant : ta première GdO notée présente t\'en donnera un.</p>'}
      ${todo.length?`<details class="bd-more"><summary>À débloquer (${todo.length})</summary><ul class="bd-list" data-x="todo">${todo.map(item).join('')}</ul></details>`:''}
    </section>`;
  };
})();
