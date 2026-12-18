'use strict';
// Page chef de groupe (chef.html), lot L3.
// #/groupe (écran 4) : présences d'une partie pour un événement, résultat, captures (si L8 fournit ER2.captureDrop), renfort.
// #/equipe (tableaux façon V1), #/contacts et #/guerres (warView) : code existant, accroches conservées.

/* ---------- #/groupe : Mon groupe ---------- */
const GRP={dirty:null,save:null,timer:0}; // présences modifiées et non enregistrées : {id: 'oui'|'non'|''} ; envoi de l'écran affiché
// Garde commune (app.js) : onglet, lien, bouton Retour, autre page ; l'actualisation automatique attend aussi
ER2.guards.push({dirty:()=>!!GRP.dirty,drop(){GRP.dirty=null},save:()=>GRP.save()});
const GRP_ANN={oui:['Présent','Annoncé présent','ok'],non:['Absent','Annoncé absent','no'],pas_sur:['Pas sûr','Annoncé pas sûr','neutral'],'':['Sans réponse','Sans réponse','line']};
const grpPlural=(n,one,many)=>n+' '+(n>1?many:one);
/** Titre : « Groupe Aube · Partie 4.2 » (mobile : « Groupe Aube · 4.2 ») ; sans nom : « Partie 4.2 ». */
function grpTitle(g){
  const name=g.partName||(g.team&&g.team!==g.part?g.team:'');
  const p=g.part==='T'?{l:'Partie unique',s:'Partie unique'}:{l:'Partie '+g.part,s:g.part};
  const part=`<em class="gpart"><span class="l-long">${esc(p.l)}</span><span class="l-short">${esc(p.s)}</span></em>`;
  return name?`Groupe ${esc(name)} · ${part}`:part;
}
/** GdO en 25 contre 25 : la bataille commune aux trois équipes, sur une carte compacte. */
function grpBattle(b,part,upcoming){
  const k=upcoming?b.ann:b.real;
  const n=upcoming?[[k.oui,'annoncés présents'],[k.pas_sur,'pas sûrs'],[k.non,'absents'],[k.sans,'sans réponse']]:[[k.oui,'présents'],[k.non,'absents'],[k.sans,'non saisis']];
  return `<section class="card gbat" data-x="battle"><div class="gbat-h"><h2 class="ct">Bataille ${esc(b.id)} <small class="muted">25 contre 25</small></h2>
      <span>Chef de bataille : ${b.leader?`<b>${esc(b.leader)}</b>`:'<span class="muted">pas encore désigné</span>'}</span></div>
    <ul class="gbat-p">${b.parts.map(p=>`<li class="${p.part===part?'me':''}"><b>${esc(p.part)}</b><span>${esc(p.leader||'Sans chef')}</span><small class="muted">${p.n} j.</small></li>`).join('')}</ul>
    <p class="gbat-n"><b>${b.total}/${b.size}</b> placés · ${n.filter((x,i)=>!i||x[0]).map(x=>`<b>${x[0]}</b> ${x[1]}`).join(' · ')}</p></section>`;
}
function grpEvLabel(e){return `${e.label} · ${ui.fmtEvent(e)}${e.cancelled?' (annulé)':''}`}

async function groupView(root,ctx){
  const q=(ER2.route&&ER2.route.query)||{};
  GRP.dirty=GRP.save=null;clearTimeout(GRP.timer);
  let g;
  try{g=await api('groupView',Object.assign({},q.ev?{event:q.ev}:{},q.part?{part:q.part}:{}))}
  catch(e){
    root.innerHTML=`<div class="vbar"><div class="vtitle"><h1 class="vt">Mon groupe</h1></div></div>${ui.card({cls:'gempty',body:`<p>${esc(e.status===403?'Tu n\'as pas de groupe à gérer pour cet événement.':e.message)}</p><p class="muted">Les officiers te désignent chef d'une partie depuis le placement.</p>`})}`;
    return;
  }
  const info=g.info, closed=info.cancelled||!!info.entryLocked;   // annulé, ou saisie fermée (délai passé)
  // Heure du serveur « AAAA-MM-JJ HH:MM:SS » (jamais celle de l'appareil) ; todayOverride : banc de test uniquement (date, ou date et heure)
  const now=ER2.todayOverride||g.now||(ctx&&ctx.me&&ctx.me.today)||'', todayStr=now.slice(0,10), hour=now.slice(11);
  const isChief=!!(ctx&&ctx.me&&ctx.me.user&&ctx.me.user.role==='chef');
  // GdO pas encore jouée (date à venir, ou aujourd'hui avant son heure) : le chef prépare ses joueurs (dispos, relances) ;
  // jouée, ou le jour même sans heure connue : il saisit les présences
  const before=!!info.time&&!!hour&&info.date===todayStr&&hour<info.time;
  const upcoming=!!todayStr&&(info.date>todayStr||before)&&!closed;
  const base={};g.rows.forEach(r=>base[r.id]=r.real);
  const cur=Object.assign({},base);
  // Trois états : Présent, Absent, ou NON SAISI (au départ rien n'est coché) : on distingue le chef qui n'a rien saisi du joueur
  // vraiment absent. « Absent » n'est enregistré que si le chef le choisit.
  const counted=g.rows.filter(r=>!r.locked);
  const real=()=>{const v=r=>r.ext?'oui':(cur[r.id]||'');const oui=counted.filter(r=>v(r)==='oui').length, non=counted.filter(r=>v(r)==='non').length;return {oui,non,sans:counted.length-oui-non}};
  const pillsHtml=()=>{const k=real();return [[k.oui,'Présent','Présents','ok'],[k.non,'Absent','Absents','no'],[k.sans,'Non saisi','Non saisis','line']]
    .filter(x=>x[0]>0).map(x=>`<span class="bdg bdg-${x[3]}" data-count="${x[3]}">${x[0]} ${esc(x[0]>1?x[2]:x[1])}</span>`).join('')};
  const pills=pillsHtml();
  const evs=g.events.some(e=>e.key===g.event)?g.events:[info].concat(g.events);
  // Une seule carte « Captures d'écran » : « Remplir avec une capture » (capread.js) lit et garde les captures,
  // la galerie montre celles qui sont gardées. L'ancienne carte d'envoi (captures.js) ne sert plus que de repli.
  const hasOcr=typeof ER2.capRead==='function'&&typeof ER2.capGallery==='function';
  const hasCap=!hasOcr&&typeof ER2.captureDrop==='function';
  root.innerHTML=`<div class="grp">
    <div class="gtop"><div class="gtopl">
    <div class="gsel">
      <label class="gfield"><span>Événement</span><select data-x="ev" aria-label="Événement">${evs.map(e=>`<option value="${esc(e.key)}"${e.key===g.event?' selected':''}>${esc(grpEvLabel(e))}</option>`).join('')}</select></label>
      ${g.parts.length>1?`<label class="gfield"><span>Partie</span><select data-x="part" aria-label="Partie">${g.parts.map(p=>`<option value="${esc(p)}"${p===g.part?' selected':''}>${esc(p==='T'?'Partie unique':'Partie '+p)}</option>`).join('')}</select></label>`:''}
    </div>
    <div class="ghead">
      <div class="gtitle"><p class="eyebrow">${esc(info.label)} · ${esc(ui.fmtEvent(info))}${info.cancelled?' '+ui.badge('Annulé','no'):closed?' '+ui.badge('Saisie fermée','neutral'):''}</p>
        <h1 class="vt">${grpTitle(g)}</h1>${g.leader?`<p class="glead muted">Chef : ${esc(g.leader)}</p>`:''}${closed&&!info.cancelled?'<p class="glead muted" data-x="locked">Le délai de saisie est passé. Pour corriger une présence ou le résultat, demande à un officier.</p>':''}</div>
      <div class="gpills" data-x="pills"${upcoming?' hidden':''}>${pills}</div>
    </div>
    ${g.battle?grpBattle(g.battle,g.part,upcoming):''}
    </div>
    <section class="card gcal" data-x="cal"></section></div>
    <div class="sb-box" data-x="subsBox" hidden></div>
    <div class="cols gcols">
      ${upcoming&&isChief?`<section class="card gdispo" data-x="dispo"><div class="gcard-h"><h2 class="ct">Disponibilités de l'équipe</h2><span class="gcount">Réponses des joueurs${info.ansOpen?', modifiables':' (lecture seule)'}</span></div><div data-x="dispoBody"></div>
        <form class="grenfort" data-x="renfortF" novalidate><label class="muted" for="renfortT">Besoin d'un renfort ? Problème avec un joueur. Préviens les officiers.</label>
          <textarea id="renfortT" name="text" rows="2" maxlength="470" placeholder="Ex. : joueur absent, équipe presque vide…"></textarea>
          <button type="submit" class="btn">Envoyer aux officiers</button></form></section>`:''}
      <section class="card gcard"${upcoming&&isChief?' hidden':''}>
        <div class="gcard-h"><h2 class="ct">Présences</h2><span class="gcount" data-x="gcount"></span></div>
        ${g.rows.length?`<table class="gtbl"><thead><tr><th>Membre</th><th>Présence</th></tr></thead><tbody>${g.rows.map(r=>{
          const a=GRP_ANN[r.ann]||GRP_ANN[''], dec=r.abs&&r.ann==='non'?' (déclaré)':'';
          const dot=r.ann&&!r.ext?`<i class="g-ann a-${esc(r.ann)}" title="${esc(a[1]+dec)}" aria-label="${esc(a[1]+dec)}"></i>`:'';
          const tag=r.sub?ui.badge('Remplaçant','gold','Rempl.'):r.ext?ui.badge('Non reconnu','no'):r.guest?ui.badge('Hors groupe','neutral'):'';
          const rm=r.guest&&!closed?`<button type="button" class="btn small g-rm" data-rm="${esc(r.id)}" aria-label="Retirer ${esc(r.n)}">Retirer</button>`:'';
          return `<tr data-id="${esc(r.id)}" class="${r.sub?'g-sub':''}${r.guest?' g-guest':''}"><td class="gn"><span class="ci-nm">${r.ext?'':`<span class="g-ci">${ER2.classIcon(r.c)}</span>`}<b>${esc(r.n)}</b>${dot}</span>${r.via?`<small class="g-via" title="${esc('Vient avec '+r.via)}">avec ${esc(r.via)}</small>`:''}${tag?`<span class="g-subtag">${tag}</span>`:''}</td><td class="gr">${r.ext?ui.badge('Présent','ok'):r.locked?ui.badge('Présence tenue par son équipe','neutral','Son équipe'):''}${r.auto?'<span class="g-auto" title="Venu d\'une capture : ta saisie l\'emporte">auto</span>':''}${rm}</td></tr>`}).join('')}</tbody></table>`
          :`<p class="muted gnone">Personne n'est placé dans cette partie pour l'instant.</p>`}
        ${closed?info.cancelled?'<p class="muted">Événement annulé : la saisie des présences est fermée.</p>':'':g.rows.length?`<div class="gacts">
          <button type="button" class="btn main" data-x="save">Enregistrer les présences</button>
          <button type="button" class="btn g-reset" data-x="reset">Réinitialiser le tableau</button>
          ${hasCap?`<button type="button" class="btn only-mobile" data-x="capsM">Déposer des captures (${+g.captures||0})</button>`:''}
          <span class="gdirty" data-x="dirty" aria-live="polite"></span></div>`:''}
        ${closed||upcoming?'':'<div class="gadd-host" data-x="gadd"></div>'}
      </section>
      <div class="gside">
        <section class="card gmine" data-x="mine" hidden></section>
        ${hasOcr&&(!upcoming||isChief)&&(!closed||+g.captures)?`<section class="card gocr gcapcard" data-x="ocr"><h2 class="ct">Captures d'écran</h2>${closed?'':'<div data-x="ocrRead"></div>'}<div class="ocr-kept" data-x="ocrCaps"></div></section>`:''}
        ${hasCap?`<section class="card gcaps only-desktop" data-x="caps"></section>`:''}
        ${(g.team||info.mode==='adhoc')&&!upcoming?`<section class="card gres"><h2 class="ct">Résultat de la ${g.battle?'bataille '+esc(g.battle.id):'partie'}</h2>${g.battle?'<p class="muted gres-n">Un seul résultat pour les trois équipes.</p>':''}<div data-x="res"></div></section>`:''}
      </div>
    </div>
    ${isChief&&!closed?`<section class="card grel grel-wide" data-x="rel"></section>`:''}</div>`;

  // Remplaçants (lot L13, subs.js) : chef d'équipe = ses GdO à venir ; officier = la GdO et l'équipe affichées
  const sbHost=$('[data-x=subsBox]',root), sbRole=ctx&&ctx.me&&ctx.me.user?ctx.me.user.role:'';
  if(false&&sbHost&&typeof ER2.subsBox==='function'){   // encart « Il manque X joueur(s) » retiré à la demande
    const sbOpt=sbRole==='chef'?{}:sbRole==='admin'&&info.type==='g'&&g.team&&!closed&&info.date>=(ctx.me.today||'')?{event:g.event,team:g.team}:null;
    if(sbOpt){sbOpt.onChange=it=>{if(it.event===g.event&&!GRP.dirty)ER2.render({nav:true})};ER2.subsBox(sbHost,sbOpt)}
  }

  const dirtyEl=$('[data-x=dirty]',root);
  const paintDirty=()=>{
    if(!root.isConnected)return;   // écran quitté pendant un envoi : il ne redéclare rien
    const n=Object.keys(cur).filter(id=>cur[id]!==base[id]).length;
    GRP.dirty=n?Object.fromEntries(Object.keys(cur).filter(id=>cur[id]!==base[id]).map(id=>[id,cur[id]])):null;
    if(dirtyEl)dirtyEl.textContent=n?`${grpPlural(n,'modification non enregistrée','modifications non enregistrées')}`:'';
    root.querySelector('.gcard').classList.toggle('dirty',!!n);
    const k=real(), gc=$('[data-x=gcount]',root), gp=$('[data-x=pills]',root);
    if(gc)gc.textContent=`${k.oui} présent${k.oui>1?'s':''} · ${k.non} absent${k.non>1?'s':''} · ${k.sans} non saisi${k.sans>1?'s':''}`;
    if(gp&&!upcoming)gp.innerHTML=pillsHtml();
  };
  g.rows.forEach(r=>{
    if(r.ext||r.locked)return; // pseudo hors clan (présent) ou présence tenue par l'équipe du joueur : sans bouton
    const td=$(`tr[data-id="${CSS.escape(r.id)}"] .gr`,root);
    // Départ non saisi (aucun bouton allumé) ; un second clic sur le choix actif l'efface (retour à « non saisi »)
    const t=ui.presenceToggle(r.real||'',v=>{
      cur[r.id]=v;
      paintDirty();
    },{label:'Présence réelle : '+r.n});
    t.classList.add('g-seg');
    if(closed)$$('button',t).forEach(b=>b.disabled=true);
    const au=$('.g-auto',td);if(au)au.after(t);else td.prepend(t); // « auto » à gauche : les bascules restent alignées
  });
  paintDirty();
  // Mes présences : le chef répond lui-même aux prochains événements, comme un membre
  if(typeof ER2.myAnswers==='function')ER2.myAnswers($('[data-x=mine]',root),ER2.me,(key,v)=>{
    const r=key===g.event&&dispo&&dispo.rows.find(x=>x.id===ER2.me.user.id);
    if(r){r.avail[0]=v||(r.abs[0]?'non':'');chefTeamView(dispoBody,{data:dispo,onAvail})}
  });
  // Un joueur d'une autre partie est venu : liste du clan ou saisie libre, noté présent dans cette partie
  const gaddHost=$('[data-x=gadd]',root);
  if(gaddHost&&typeof ER2.guestAdd==='function')ER2.guestAdd(gaddHost,{event:g.event,part:g.part,
    guard:async()=>!GRP.dirty||ui.confirm('Des présences ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'}),
    onDone:()=>{GRP.dirty=null;ER2.render({nav:true})}});

  // Joueurs ajoutés depuis une capture : « Retirer » (erreur de lecture)
  root.querySelector('.gcard').addEventListener('click',async e=>{
    const b=e.target.closest('[data-rm]');if(!b)return;
    if(GRP.dirty&&!(await ui.confirm('Des présences ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'})))return;
    b.disabled=true;
    try{await api('captureGuestRemove',{event:g.event,part:g.part,guest:b.dataset.rm});GRP.dirty=null;ER2.render({nav:true})}
    catch(err){ui.toast(err.message,'err');b.disabled=false}
  });

  // Changement d'événement ou de partie (confirmation si des présences ne sont pas enregistrées)
  const go=async(ev,part)=>{
    if(GRP.dirty&&!(await ui.confirm('Des présences ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'})))return false;
    GRP.dirty=null;
    ER2.go('groupe?ev='+encodeURIComponent(ev)+(part?'&part='+encodeURIComponent(part):''));
    return true;
  };
  $('[data-x=ev]',root).addEventListener('change',async e=>{if(!(await go(e.target.value)))e.target.value=g.event});
  // Réinitialiser le tableau : présences de la partie (saisies et automatiques), lignes ajoutées, remontée non lue
  const rs=$('[data-x=reset]',root);
  if(rs)rs.addEventListener('click',async()=>{
    if(!(await ui.confirm('Effacer toutes les présences de ce tableau (saisies et venues des captures) et les joueurs ajoutés ? Les captures gardées et le résultat ne changent pas.',{ok:'Réinitialiser',danger:true})))return;
    rs.disabled=true;
    try{const r=await api('groupReset',{event:g.event,part:g.part});GRP.dirty=null;ui.toast(`Tableau réinitialisé (${r.cleared} présence${r.cleared>1?'s':''} effacée${r.cleared>1?'s':''})`);ER2.render({nav:true})}
    catch(e){ui.toast(e.message,'err');rs.disabled=false}
  });
  const ps=$('[data-x=part]',root);
  if(ps)ps.addEventListener('change',async e=>{if(!(await go(g.event,e.target.value)))e.target.value=g.part});

  // Un seul envoi pour le bouton et pour « Enregistrer et continuer » ; false si rien n'a été enregistré
  const sv=$('[data-x=save]',root);
  const send=async()=>{
    const rows=Object.keys(cur).filter(id=>cur[id]!==base[id]).map(id=>({id,v:cur[id]}));
    if(!rows.length){ui.toast('Rien de nouveau à enregistrer.','info');return true}
    sv.disabled=true;
    try{
      await api('setPresenceBatch',{event:g.event,part:g.part,rows});
      rows.forEach(r=>base[r.id]=r.v);paintDirty();
      ui.toast('Présences enregistrées');
      return true;
    }catch(e){ui.toast(e.message,'err');return false}
    finally{sv.disabled=false}
  };
  if(sv&&root.isConnected){GRP.save=send;sv.addEventListener('click',()=>ER2.sending(send()))}

  // Demande de renfort (carte « Disponibilités », avant l'heure de l'événement seulement) : un message libre aux officiers, qui arrive dans « Remontées des chefs »
  $$('[data-x=renfortF]',root).forEach(f=>f.addEventListener('submit',async e=>{
    e.preventDefault();
    const ta=f.text, text=ta.value.trim();
    if(!text){ui.toast('Écris ta demande avant de l\'envoyer.','err');return ta.focus()}
    const b=$('button[type=submit]',f);b.disabled=true;
    try{await api('chefReport',{event:g.event,kind:'renfort',text});ta.value='';ui.toast('Demande envoyée aux officiers')}
    catch(err){ui.toast(err.message,'err')}
    finally{b.disabled=false}
  }));

  const resBox=$('[data-x=res]',root);
  let setRes=null; // résultat lu sur une capture
  if(resBox){
    const map={gagne:'oui',perdu:'non'}, back={oui:'gagne',non:'perdu'};
    let last=g.result;
    const t=ui.presenceToggle(map[g.result]||'',async v=>{
      const result=back[v]||'';
      const body=info.mode==='adhoc'?{event:g.event,part:g.part,result}:{event:g.event,team:g.team,result};
      try{await api('setResult',body);last=result;ui.toast(result?'Résultat enregistré : '+(result==='gagne'?'gagné':'perdu'):'Résultat effacé')}
      catch(e){t.set(map[last]||'');ui.toast(e.message,'err')}
    },{yes:'Gagné',no:'Perdu',label:g.battle?'Résultat de la bataille':'Résultat de la partie'});
    setRes=async result=>{
      await api('setResult',info.mode==='adhoc'?{event:g.event,part:g.part,result}:{event:g.event,team:g.team,result});
      last=result;g.result=result;t.set(map[result]||'');
    };
    t.classList.add('gwin');
    if(closed)$$('button',t).forEach(b=>b.disabled=true);
    resBox.appendChild(t);
  }

  // Calendrier : dates des événements du chef (deux derniers mois et à venir) ; un clic ouvre l'événement du jour
  const calBox=$('[data-x=cal]',root);
  if(calBox){
    const byDate={};g.events.forEach(e=>{(byDate[e.date]=byDate[e.date]||[]).push(e)});
    let [cy,cm]=info.date.split('-').map(Number);cm--;
    // Événement en cours : celui d'aujourd'hui ou le prochain (ce que la page ouvre par défaut)
    const curKey=((g.events.find(e=>e.date>=todayStr&&!e.cancelled))||{}).key||'';
    const drawCal=()=>{
      const MO=['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
      const off=(new Date(cy,cm,1).getDay()+6)%7, nb=new Date(cy,cm+1,0).getDate(), p2=n=>String(n).padStart(2,'0');
      let h=['L','M','M','J','V','S','D'].map(d=>`<div class="dow">${d}</div>`).join('')+'<div></div>'.repeat(off);
      for(let d=1;d<=nb;d++){
        const dt=`${cy}-${p2(cm+1)}-${p2(d)}`, evs=byDate[dt];
        h+=evs?`<button type="button" class="${dt===info.date?'sel':''}${dt===todayStr?' today':''}${dt<todayStr?' past':''}" data-date="${dt}" title="${esc(evs.map(e=>e.label+(e.time?' · '+e.time:'')).join(' / '))}">${d}</button>`:`<div class="${dt===todayStr?'today':''}">${d}</div>`;
      }
      const first=Object.keys(byDate).sort()[0]||info.date, last=Object.keys(byDate).sort().pop()||info.date;
      calBox.innerHTML=`<div class="calhead"><button type="button" data-x="cprev" aria-label="Mois précédent"${`${cy}-${p2(cm+1)}`<=first.slice(0,7)?' disabled':''}>‹</button><span>${MO[cm]} ${cy}</span><button type="button" data-x="cnext" aria-label="Mois suivant"${`${cy}-${p2(cm+1)}`>=last.slice(0,7)?' disabled':''}>›</button></div>
        <div class="calgrid">${h}</div>
        ${curKey&&g.event!==curKey?`<button type="button" class="btn small gcal-now" data-x="cnow">Revenir à l'événement en cours</button>`:''}`;
      $('[data-x=cprev]',calBox).onclick=()=>{if(--cm<0){cm=11;cy--}drawCal()};
      $('[data-x=cnext]',calBox).onclick=()=>{if(++cm>11){cm=0;cy++}drawCal()};
      const now=$('[data-x=cnow]',calBox);if(now)now.onclick=()=>go(curKey);
      calBox.querySelectorAll('button[data-date]').forEach(b=>b.onclick=()=>{
        const evs=byDate[b.dataset.date];
        const pick=evs.find(e=>e.key===g.event)?evs[(evs.findIndex(e=>e.key===g.event)+1)%evs.length]:evs[0]; // second clic : l'autre événement du jour
        go(pick.key);
      });
    };
    drawCal();
  }

  // GdO à venir : réponses des joueurs de la partie pour l'événement choisi, et lui seul (l'onglet Équipe montre les prochaines dates)
  const dispoBody=$('[data-x=dispoBody]',root);
  const dispo=dispoBody&&{title:g.part==='T'?'Partie unique':g.team?'Équipe '+g.team:'Partie '+g.part,teams:[g.part],
    cols:[{date:info.date,k:info.type,label:info.label}],
    rows:g.rows.filter(r=>!r.guest).map(r=>{const mine=(g.mine||[]).includes(r.id);return Object.assign({},r,{team:g.part,lead:r.id===g.leaderId,avail:[r.ann],abs:[r.abs],mine,ro:!(mine&&info.ansOpen)})})};
  const onAvail=(r,v)=>{const m=$('[data-x=mine]',root);if(r.id===ER2.me.user.id&&m&&m.setAnswer)m.setAnswer(g.event,v)};   // sa propre ligne : « Mes présences » suit
  if(dispo)chefTeamView(dispoBody,{data:dispo,onAvail});
  // Page ouverte avant la guerre : à l'heure dite, elle passe à la saisie ; un texte, un choix ou une fenêtre en cours la font attendre
  if(before&&upcoming&&root.isConnected){
    const start=()=>{
      if(!root.isConnected)return;
      const a=document.activeElement, busy=GRP.dirty||document.querySelector('dialog[open]')||$$('textarea[name=text]',root).some(t=>t.value.trim())||(root.contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
      if(busy)GRP.timer=setTimeout(start,20000);else ER2.render({nav:true});
    };
    GRP.timer=setTimeout(start,Math.max(0,new Date(info.date+'T'+info.time)-new Date(now.replace(' ','T')))+1500);
  }

  // Relancer mon équipe : messages à copier, joueur par joueur (tags Discord / Battle.net à côté)
  const relBox=$('[data-x=rel]',root);
  if(relBox&&typeof ER2.relanceCard==='function')ER2.relanceCard(relBox,{info,team:g.team,partName:g.partName});

  // Remplir avec une capture (capread.js) : lecture sur l'appareil, puis validation par le chef
  const ocrBox=$('[data-x=ocr]',root);
  // GdO jouée : la carte des captures juste sous le titre de la partie (« Partie 2.2 »), au-dessus du tableau ; le chef dépose sa capture d'abord.
  // GdO à venir (chef) : en tête de la colonne de droite (au-dessus de « Mes présences »), à côté des disponibilités (lecture possible dès la veille, sinon lien vers la dernière GdO jouée).
  if(ocrBox){if(upcoming)ocrBox.parentElement.prepend(ocrBox);else $('.gtop',root).after(ocrBox)}
  const ocrRead=ocrBox&&$('[data-x=ocrRead]',ocrBox), ocrCaps=ocrBox&&$('[data-x=ocrCaps]',ocrBox);
  if(ocrCaps)ER2.capGallery(ocrCaps,{event:g.event,part:g.part,title:'Captures gardées',empty:'Aucune capture gardée pour cette partie.',
    onChange:async()=>{if(!GRP.dirty||await ui.confirm('Des présences ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'})){GRP.dirty=null;ER2.render({nav:true})}}});
  // GdO pas encore jouée (au-delà de demain) : la carte propose la dernière GdO jouée
  const tmr=(()=>{const t=new Date((ctx&&ctx.me&&ctx.me.today||info.date)+'T12:00:00');t.setDate(t.getDate()+1);return t.toISOString().slice(0,10)})();
  const today=(ctx&&ctx.me&&ctx.me.today)||'';
  const played=g.events.filter(e=>!e.cancelled&&today&&e.date<=today).slice(-1)[0];
  if(ocrRead)ER2.capRead(ocrRead,{event:g.event,type:info.type,part:g.part,battle:g.battle,rows:g.rows,result:g.result,capCount:+g.captures||0,setResult:setRes,compact:true,
    future:info.date>tmr,lastPlayed:played?{key:played.key,label:ui.fmtDay(played.date).toLowerCase()}:null,onSwitch:k=>go(k),
    guard:async()=>!GRP.dirty||ui.confirm('Des présences ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'}),
    onApplied:()=>{GRP.dirty=null;ER2.render({nav:true})},
    onPreview:p=>$$('.gtbl tr[data-id]',root).forEach(tr=>{
      const id=tr.dataset.id, v=!p?'':p.present.includes(id)?'oui':p.absent.includes(id)?'non':'';
      tr.classList.toggle('cr-pre-oui',v==='oui');tr.classList.toggle('cr-pre-non',v==='non');
      let tag=$('.cr-pre-tag',tr);
      if(!v){if(tag)tag.remove();return}
      if(!tag){tag=document.createElement('span');tag.className='cr-pre-tag';const n=$('.gr',tr);if(n)n.prepend(tag)}
      tag.textContent=v==='oui'?'lu : présent':'lu : absent';
    })});

  // Captures (lot L8) : carte sur desktop, feuille sur mobile
  if(hasCap){
    // Le composant L8 dessine la carte (titre, texte, dépôt, vignettes) ; onChange(n) donne le nouveau nombre de captures
    const count=x=>{g.captures=x;const b=$('[data-x=capsM]',root);if(b)b.textContent=`Déposer des captures (${x})`};
    const opts=()=>({event:g.event,part:g.part,count:+g.captures||0,onChange:count});
    try{ER2.captureDrop($('[data-x=caps]',root),opts())}catch(e){console.warn(e)}
    const mb=$('[data-x=capsM]',root);
    if(mb)mb.addEventListener('click',()=>ui.sheet({title:'Captures d\'écran',
      html:'<div data-x="capsS"></div>',
      body:b=>{try{ER2.captureDrop($('[data-x=capsS]',b),opts())}catch(e){console.warn(e)}}}));
  }
}
ER2.views.register('groupe',{page:'chef',label:'Mon groupe',short:'Mon groupe',icon:'users',order:10,mobileTab:true,roles:['chief','lead'],
  render:(root,ctx)=>groupView(root,ctx)});

/* ---------- #/equipe : disponibilités pour la GdO à venir ---------- */
const CHEF_CHOICES=[['','Pas de réponse'],['oui','Oui'],['non','Non'],['pas_sur','Pas sûr']];
const chefCourt=dt=>{const [,m,d]=parts(dt);return JOURS[dayOf(dt)].slice(0,3)+'. '+d+' '+MOIS[m-1]};
const chefColName=c=>c.k!=='g'?esc(c.label||'Veillée/Rite'):JOURS[dayOf(c.date)];
// opts.aka (page Équipe) : pseudos en jeu (alias lus sur les captures) sous chaque pseudo, modifiables par le chef.
// opts.data (Mon groupe) : un seul événement, déjà chargé ({title, teams, cols, rows}) ; r.ro : réponse en lecture seule,
// r.mine : joueur de l'équipe du chef (résonance modifiable).
function chefTeamView(root,opts){
  opts=opts||{};
  root.innerHTML='<div id="team"></div>';
  const box=$('#team',root);
  let team=null, aka={};
  const one=opts.data;
  // Mon groupe : absence déclarée (tant qu'une réponse plus récente ne l'emporte pas), remplaçant, personnage joué
  const tags=r=>(r.sub?ui.badge('Remplaçant','gold'):'')+(r.abs[0]&&r.avail[0]==='non'?ui.badge('Absence déclarée','no','Absence'):'')+(r.via?`<small class="g-via">avec ${esc(r.via)}</small>`:'');
  async function drawTeam(){
    if(one)team=one;
    else try{
      const [t,a]=await Promise.all([api('teamAvail'),opts.aka?api('teamAka').catch(e=>{console.warn(e);return null}):null]);
      team=t;aka=(a&&a.aka)||{};
    }catch(e){return setStatus('⚠ '+e.message,'err')}
    // « Mot de passe oublié » : joueurs de l'équipe à qui le chef peut redonner un accès (gradés et chefs : un officier)
    const asks=opts.aka?team.rows.filter(r=>r.ask&&!r.lead&&!r.ranked):[];
    box.innerHTML=`${asks.length?`<section class="card rcv" data-x="recov"><h2 class="ct">Accès à redonner <small class="muted">(${asks.length})</small></h2>
      <p class="hint">Mot de passe oublié. Envoie le nouveau code au compte Discord que tu connais, ou en jeu : jamais à quelqu'un qui t'écrit pour le réclamer.</p>
      <ul class="rcv-list">${asks.map(r=>`<li data-id="${esc(r.id)}"><span class="rcv-who"><b>${esc(r.n)}</b></span><span class="rcv-act"><button type="button" class="btn small main" data-reset>Donner un nouveau code</button></span></li>`).join('')}</ul></section>`:''}<div class="nextbar" data-x="bar"></div><div class="dtables">${team.teams.map(t=>{
      const ms=team.rows.filter(r=>r.team===t).sort((a,b)=>!!a.sub-!!b.sub||b.lead-a.lead||byName(a,b));
      return `<section class="dteam${one?' d-one':''}" data-team="${esc(t)}" style="--n:${team.cols.length||1}"><h2>${esc(one?one.title:'Équipe '+t)}<small></small></h2><table>
        <thead><tr><th>Joueur</th><th>Réso (k)</th>${team.cols.map(c=>`<th>${chefColName(c)}<span>${chefCourt(c.date)}</span></th>`).join('')}</tr></thead>
        <tbody>${ms.map(r=>`<tr class="${r.lead?'leader':''}" data-id="${esc(r.id)}">
          <td><span class="name">${esc(r.n)}${r.lead?' ♛':''}</span><span class="clsname">${CLASSES[r.c]||''}</span>${opts.aka?`<div class="t-aka" data-aka>${chefAkaCell(r,aka[r.id])}</div>`:''}${opts.aka&&!r.lead&&!r.ranked?`<button type="button" class="t-reset" data-reset title="Nouveau code d'accès si le joueur a oublié son mot de passe">Réinitialiser l'accès</button>`:''}${one?`<div class="d-tags" data-tags>${tags(r)}</div>`:''}</td>
          <td>${one&&!r.mine?`<span class="muted">${esc(r.r||'—')}</span>`:`<input data-r value="${esc(r.r)}" maxlength="12" inputmode="decimal" aria-label="Résonance ${esc(r.n)}">`}</td>
          ${team.cols.map((c,i)=>r.ro?`<td>${ui.badge((GRP_ANN[r.avail[i]]||GRP_ANN[''])[0],(GRP_ANN[r.avail[i]]||GRP_ANN[''])[2])}</td>`:`<td><select data-col="${i}" class="${esc(r.avail[i])}" aria-label="${chefColName(c)} ${chefCourt(c.date)} : ${esc(r.n)}">${CHEF_CHOICES.map(([v,l])=>`<option value="${v}"${v===r.avail[i]?' selected':''}${v===''?' title="Pas de réponse"':''}>${v===''&&matchMedia('(max-width:640px)').matches?'—':l}</option>`).join('')}</select></td>`).join('')}
        </tr>`).join('')||`<tr><td colspan="${2+team.cols.length}" class="muted">Aucun joueur</td></tr>`}</tbody></table></section>`}).join('')}</div>`;
    totals();
  }
  // Totaux « Oui » par équipe, et pour l'ensemble des équipes du chef
  function totals(){
    team.teams.forEach(t=>{
      const ms=team.rows.filter(r=>r.team===t);
      $(`.dteam[data-team="${CSS.escape(t)}"] small`,box).textContent=team.cols.map((c,i)=>`${c.k==='r'?'Rite':c.k!=='g'?c.label:JOURS[dayOf(c.date)].replace(/^./,x=>x.toUpperCase())} ${ms.filter(r=>r.avail[i]==='oui').length}/${ms.length}`).join(' · ');
    });
    $('[data-x=bar]',box).innerHTML=team.cols.map((c,i)=>{
      const n=v=>team.rows.filter(r=>r.avail[i]===v).length;
      return `<span>${c.k!=='g'?esc(c.label||'Veillée/Rite'):'GdO'} ${chefCourt(c.date)} : <b>${n('oui')}</b> oui · ${one?`${n('non')} non · ${n('pas_sur')} pas sûr · `:''}${n('')} sans réponse</span>`}).join('');
  }
  // Réinitialiser l'accès d'un joueur de son équipe : nouveau code d'activation à lui transmettre (son mot de passe est effacé)
  if(opts.aka)box.addEventListener('click',async e=>{
    const rb=e.target.closest('[data-reset]');if(!rb)return;
    const tr=rb.closest('[data-id]'), row=tr&&team.rows.find(r=>r.id===tr.dataset.id);if(!row)return;
    if(!(await ui.confirm(`Réinitialiser l'accès de ${row.n} ?\nSon mot de passe est effacé et ses appareils sont déconnectés. Tu lui transmets un nouveau code d'activation, avec lequel il en choisira un nouveau.`,{ok:'Réinitialiser'})))return;
    rb.disabled=true;
    try{
      const j=await api('resetMemberCode',{id:row.id});
      if(row.ask){
        // Demande servie : la carte et la pastille de l'onglet s'effacent
        row.ask=0;if(ER2.me&&ER2.me.asks)ER2.me.asks--;ER2.drawChrome();
        const c=$('[data-x=recov]',box), li=c&&c.querySelector(`li[data-id="${CSS.escape(row.id)}"]`);
        if(li)li.remove();if(c&&!c.querySelector('li'))c.remove();else if(c)$('.ct small',c).textContent=`(${c.querySelectorAll('li').length})`;
      }
      const page=new URL('./',location.href).href;
      const msg=`Salut ${j.n} ! Voici ton nouvel accès Eternal Reapers\nClique : ${page}index.html#c=${encodeURIComponent(j.code)}\nOu connecte-toi sur ${page}connexion.html avec le code d'activation : ${j.code}\nÀ ta connexion, choisis ton mot de passe : tu te connecteras ensuite avec ton pseudo et lui. Ce code est personnel, ne le partage pas.`;
      const v=await ui.sheet({title:'Nouveau code de '+j.n,
        html:`<p class="hint">Envoie-lui ce message en privé (le code n'est affiché qu'ici, une seule fois) :</p><pre class="t-resetmsg">${esc(msg)}</pre>`,
        actions:[{label:'Fermer',value:false},{label:'Copier le message',value:true,kind:'main'}]}).done;
      if(v===true){try{await navigator.clipboard.writeText(msg);ui.toast('Message copié, envoie-le en message privé')}catch(x){ui.toast('Copie impossible : sélectionne le texte.','info')}}
    }catch(x){ui.toast(x.message,'err')}
    finally{rb.disabled=false}
  });
  if(opts.aka)box.addEventListener('click',async e=>{
    const b=e.target.closest('[data-akaedit]');if(!b)return;
    const tr=b.closest('tr[data-id]'), row=tr&&team.rows.find(r=>r.id===tr.dataset.id);if(!row)return;
    const next=await chefAkaEdit(row,aka[row.id]||[]);
    if(!next)return;
    aka[row.id]=next;
    const cell=$('[data-aka]',tr);if(cell)cell.innerHTML=chefAkaCell(row,next);
  });
  box.addEventListener('change',async e=>{
    const tr=e.target.closest('tr[data-id]');if(!tr)return;
    const row=team.rows.find(r=>r.id===tr.dataset.id), el=e.target;
    if(el.hasAttribute('data-r')){
      if(await save('setMemberReso',{id:row.id,r:el.value.trim()}))row.r=el.value.trim();else el.value=row.r;
      return;
    }
    const i=+el.dataset.col, c=team.cols[i], v=el.value;
    el.className=v;
    if(await save('setMemberAvail',{id:row.id,date:c.date,k:c.k,v})){row.avail[i]=one&&!v&&row.abs[i]?'non':v;if(opts.onAvail)opts.onAvail(row,v)}   // réponse effacée : l'absence déclarée compte de nouveau
    el.value=row.avail[i];el.className=row.avail[i];
    if(one)$('[data-tags]',tr).innerHTML=tags(row);
    totals();
  });
  return drawTeam();
}

/* Pseudos en jeu d'un joueur (page Équipe) : puces + bouton de modification */
function chefAkaCell(r,list){
  list=list||[];
  return `${list.map(a=>`<span class="t-akachip">${esc(a)}</span>`).join('')}<button type="button" class="t-akaedit" data-akaedit title="Pseudos en jeu (lus sur les captures)" aria-label="${esc('Modifier les pseudos en jeu de '+r.n)}">${list.length?'✎':'+ Pseudo en jeu'}</button>`;
}
/** Feuille de modification des pseudos en jeu (setMemberAka). Renvoie la nouvelle liste, ou null si annulé. */
function chefAkaEdit(r,cur){
  let list=cur.slice();
  const split=v=>v.split(',').map(x=>x.trim()).filter(Boolean);
  return ui.sheet({title:'Pseudos en jeu',
    html:`<form class="t-akaform" novalidate>
      <p class="muted">Pseudos de <b>${esc(r.n)}</b> tels qu'ils apparaissent sur les captures (autre personnage, ancien pseudo…). Ils servent à le reconnaître à la lecture des captures. 10 au plus.</p>
      <div class="t-akalist" data-list></div>
      <label class="field"><span>Ajouter</span><input name="add" maxlength="400" placeholder="séparés par des virgules" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
      <p class="t-akaerr" role="alert" hidden></p>
      <div class="t-akaacts"><button type="button" class="btn" data-cancel>Annuler</button><button type="submit" class="btn main">Enregistrer</button></div>
    </form>`,
    body:(b,close)=>{
      const f=$('form',b), box=$('[data-list]',b), err=$('.t-akaerr',b);
      const paint=()=>{box.innerHTML=list.length?list.map((a,i)=>`<span class="t-akachip">${esc(a)}<button type="button" data-rm="${i}" aria-label="${esc('Retirer '+a)}">✕</button></span>`).join(''):'<span class="muted">Aucun pseudo en jeu.</span>'};
      const show=m=>{err.textContent=m||'';err.hidden=!m};
      const add=()=>{for(const x of split(f.add.value))if(!list.includes(x))list.push(x);f.add.value='';paint()};
      paint();
      box.addEventListener('click',e=>{const x=e.target.closest('[data-rm]');if(x){list.splice(+x.dataset.rm,1);paint()}});
      f.add.addEventListener('keydown',e=>{if(e.key==='Enter'&&f.add.value.trim()){e.preventDefault();add()}});
      $('[data-cancel]',b).onclick=()=>close(null);
      f.onsubmit=async e=>{
        e.preventDefault();show('');add();
        if(list.length>10)return show('10 pseudos en jeu au plus.');
        const btn=$('[type=submit]',f);btn.disabled=true;
        try{const j=await api('setMemberAka',{id:r.id,aka:list});setStatus('✓ Enregistré','ok');close(j.aka||[])}
        catch(ex){show(ex.message)}
        finally{btn.disabled=false}
      };
    }}).done.then(v=>Array.isArray(v)?v:null);
}

/* ---------- #/contacts ---------- */
function chefSquadView(root){
  root.innerHTML='<div id="squad"></div>';
  const box=$('#squad',root);
  let squad=null;
  const chip=(v,label)=>v?`<button type="button" class="chip" data-copy="${esc(v)}" title="Copier">${label} : ${esc(v)}</button>`:`<span class="chip none">${label} : non renseigné</span>`;
  async function drawSquad(){
    try{squad=await api('squad')}catch(e){return setStatus('⚠ '+e.message,'err')}
    box.innerHTML=`<div class="teams">${squad.teams.map(t=>{
      const ms=squad.rows.filter(r=>r.team===t).sort((a,b)=>b.lead-a.lead||byName(a,b));
      return `<section class="team"><h3>Équipe ${esc(t)}<small class="${ms.length>8?'high':''}">${ms.length}/8</small></h3>
      ${ms.map(r=>`<div class="squad${r.lead?' lead':''}" data-id="${esc(r.id)}"><div><b>${esc(r.n)}</b>${r.lead?' ♛':''} <span class="muted">${CLASSES[r.c]||''} · ${esc(r.r||'?')} k</span></div>
        <div class="ids">${chip(r.discord,'Discord')}${chip(r.btag,'Battle.net')}</div></div>`).join('')||'<div class="empty">Aucun joueur</div>'}</section>`}).join('')}</div>`;
  }
  box.addEventListener('click',e=>{const c=e.target.closest('[data-copy]');if(c)copyText(c.dataset.copy)});
  return drawSquad();
}

// Pastille de l'onglet Équipe : accès à redonner
if(ER2.page==='chef')ER2.navCount=id=>id==='equipe'&&ER2.me?(+ER2.me.asks||0):0;
const chefHead=(root,title)=>root.insertAdjacentHTML('afterbegin',`<div class="vbar"><div class="vtitle"><h1 class="vt">${esc(title)}</h1></div></div>`);
ER2.views.register('equipe',{page:'chef',label:'Équipe',short:'Équipe',icon:'grid',order:20,mobileTab:true,roles:['chief'],wide:true,
  render:async root=>{const b=document.createElement('div');root.appendChild(b);chefHead(root,'Mon équipe');await chefTeamView(b,{aka:true})}});
ER2.views.register('guerres',{page:'chef',label:'Guerres',short:'Guerres',icon:'swords',order:30,roles:['chief'],wide:true,
  render:(root,ctx)=>{chefHead(root,'Guerres');root.insertAdjacentHTML('beforeend','<div id="war"></div>');warView($('#war',root),ctx.me)}});
ER2.views.register('contacts',{page:'chef',label:'Contacts',short:'Contacts',icon:'phone',order:40,mobileTab:true,roles:['chief'],
  render:async root=>{const b=document.createElement('div');root.appendChild(b);chefHead(root,'Contacts');await chefSquadView(b)}});
