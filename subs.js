'use strict';
// Remplaçants proposés au chef (lot L13).
//   ER2.subsBox(host, opts)  encarts « Il manque X joueur(s) pour la GdO du … » (chef.html #/groupe, carte chef de #/evenements)
//                            opts : {event, team} pour une seule GdO / équipe (officiers), onChange(item) après une prise ou un retrait
//   ER2.subsMine(host)       #/ou : « Tu remplaces dans l'équipe X pour la GdO du … »
// Le serveur ne renvoie que pseudo, classe et réponse ; tout texte venant des données passe par esc().
(()=>{
  const ANN={oui:['Présent','ok'],pas_sur:['Pas sûr','neutral'],non:['Absent','no'],'':['Sans réponse','line']};
  const SHOW=3;   // candidats visibles avant « Voir les N autres » (téléphone partout, bureau sur chef.html : css/subs.css)
  const KIND={free:'Sans équipe',other:'Autre équipe, non placée'};
  const day=dt=>{const s=ui.fmtDay(dt);return s.charAt(0).toLowerCase()+s.slice(1)};
  const teamLabel=it=>`l'équipe ${it.team}${it.teamName?' ('+it.teamName+')':''}`;
  const who=p=>`<span class="ci-nm sb-who">${typeof ER2.classIcon==='function'?ER2.classIcon(p.c):''}<b title="${esc(p.n)}">${esc(p.n)}</b></span>`;
  const ann=v=>{const a=ANN[v]||ANN[''];return ui.badge(a[0],a[1])};

  function itemHtml(it,max){
    const n=it.missing, gdo=`la GdO du ${day(it.date)}${it.time?' · '+it.time:''}`;
    const title=n?`Il manque ${n} joueur${n>1?'s':''} pour ${gdo}`:`Ton équipe est au complet pour ${gdo}`;
    const absent=it.absent.length?`<p class="hint sb-abs">Absent${it.absent.length>1?'s':''} : ${it.absent.map(a=>esc(a.n)).join(', ')}</p>`:'';
    const taken=it.subs.length?`<p class="eyebrow sb-sub">Remplaçant${it.subs.length>1?'s':''} pour ce soir</p><ul class="sb-list sb-taken">${it.subs.map(p=>
      `<li class="sb-row${p.ann==='non'?' sb-off':''}" data-id="${esc(p.id)}">${who(p)}<span class="sb-tags">${ui.badge('Remplaçant','gold')}${ann(p.ann)}</span>
        ${it.open?`<button type="button" class="btn small" data-x="sbDrop" data-id="${esc(p.id)}" aria-label="Retirer ${esc(p.n)}">Retirer</button>`:''}</li>`).join('')}</ul>`:'';
    let cands='';
    if(it.open&&n>0){
      const full=it.subs.length>=max;
      cands=it.cands.length&&!full?`<p class="eyebrow sb-sub sb-sub-c">Remplaçants disponibles</p><ul class="sb-list sb-cands">${it.cands.map(p=>
        `<li class="sb-row" data-id="${esc(p.id)}">${who(p)}<span class="sb-tags">${ann(p.ann)}<span class="sb-kind">${esc(KIND[p.kind]||'')}</span></span>
          <button type="button" class="btn small" data-x="sbTake" data-id="${esc(p.id)}" aria-label="Prendre ${esc(p.n)} pour ce soir">Le prendre pour ce soir</button></li>`).join('')}</ul>${it.cands.length>SHOW?`<button type="button" class="btn small sb-morebtn" data-x="sbMore" aria-expanded="false">Voir les ${it.cands.length-SHOW} autres</button>`:''}`
        :`<p class="hint sb-none">${full?`Tu as déjà ${max} remplaçants pour cette GdO.`:'Aucun remplaçant disponible pour l\'instant. Demande un renfort à un officier.'}</p>`;
    }
    return `<section class="card sb-card${n?' sb-need':''}" data-x="subs" data-ev="${esc(it.event)}" data-team="${esc(it.team)}">
      <p class="eyebrow">Remplaçants · Équipe ${esc(it.team)}${it.teamName?' · '+esc(it.teamName):''}</p>
      <h2 class="ct sb-t" data-x="sbTitle">${esc(title)}</h2>${absent}
      <p class="hint sb-help">Le remplaçant joue avec ${esc(teamLabel(it))} pour cette GdO seulement : son équipe ne change pas.</p>
      ${taken}${cands}<span class="sr" role="status" data-x="sbMsg"></span></section>`;
  }

  /** Encarts du chef. Renvoie le nombre d'encarts affichés. */
  async function subsBox(host,opts){
    if(!host)return 0;
    opts=opts||{};
    let j;
    try{j=await api('subsView',Object.assign({},opts.event?{event:opts.event}:{},opts.team?{team:opts.team}:{}))}
    catch(e){host.innerHTML='';return 0}
    const items=(j.items||[]).filter(it=>it.absent.length||it.subs.length);
    host.innerHTML=items.map(it=>itemHtml(it,+j.max||5)).join('');
    host.hidden=!items.length;
    if(!host.dataset.sbBound){
      host.dataset.sbBound='1';
      host.addEventListener('click',async e=>{
        const more=e.target.closest('[data-x=sbMore]');
        if(more){const ul=more.parentElement.querySelector('.sb-cands');if(ul){ul.classList.add('sb-open');more.remove();const nx=ul.querySelectorAll('.sb-row')[SHOW];const f=nx&&nx.querySelector('button');if(f)f.focus()}return}
        const b=e.target.closest('[data-x=sbTake],[data-x=sbDrop]');if(!b||b.disabled)return;
        const card=b.closest('[data-x=subs]'), take=b.dataset.x==='sbTake';
        b.disabled=true;
        try{
          const r=await api(take?'subTake':'subDrop',{event:card.dataset.ev,team:card.dataset.team,id:b.dataset.id});
          card.outerHTML=itemHtml(r.item,+j.max||5);
          ui.toast(take?'Remplaçant ajouté pour cette GdO':'Remplaçant retiré');
          if(typeof host.sbChange==='function')host.sbChange(r.item);
        }catch(err){b.disabled=false;ui.toast(err.message,'err')}
      });
    }
    host.sbChange=opts.onChange;
    return items.length;
  }

  /** #/ou : rappel pour le remplaçant (rien si aucun remplacement prévu). */
  async function subsMine(host){
    if(!host)return;
    let j;
    try{j=await api('mySubs',{})}catch(e){host.remove();return}
    const items=j.items||[];
    if(!items.length){host.remove();return}
    host.innerHTML=items.map(it=>`<section class="card hi sb-me" data-x="subMe" data-ev="${esc(it.event)}">
      <p class="eyebrow">Remplacement</p>
      <h2 class="ct">Tu remplaces dans ${esc(teamLabel(it))} pour la GdO du ${esc(day(it.date))}${it.time?' · '+esc(it.time):''}</h2>
      <p class="hint">${esc(it.part&&it.part!==it.team?'Ton équipe d\'un soir joue la partie '+it.part+'. ':'')}${it.leader?'Ton chef pour ce soir : <b>'+esc(it.leader)+'</b>. ':''}Ton équipe habituelle ne change pas.</p>
    </section>`).join('');
  }

  ER2.subsBox=subsBox;
  ER2.subsMine=subsMine;
})();
