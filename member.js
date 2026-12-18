'use strict';
// Espace membre (index.html), lot L2 — écran 3 de la maquette.
//   #/ou          « Où aller ? » : prochain événement (placement, chef de groupe, réponse), autres événements, absences (desktop : colonne droite)
//   #/evenements  compteur, prochains événements, grille des disponibilités par semaine (événements créés eN compris)
//   #/absences    déclarer / retirer une absence
//   #/moi         salut, faits, compteur, profil, alliance (composant L7), liens d'espace, déconnexion
// Tout texte venant des données passe par esc(). Le serveur ne renvoie que ce que le membre peut voir (me, §5.3).
const CHOICES=[['oui','Présent'],['non','Absent'],['pas_sur','Pas sûr']];
const memberFact=(l,v)=>`<span>${l} : <b>${esc(v||'—')}</b></span>`;
const memberCounter=me=>`<div class="counter" title="Présences constatées par les chefs de guerre et les officiers"><b>${me.count.gdo+me.count.rite}</b><span>présence${me.count.gdo+me.count.rite>1?'s':''}<small>GDO ${me.count.gdo} · Rite ${me.count.rite}${me.count.other?' · Autres '+me.count.other:''}</small></span>${typeof ER2.streakFlame==='function'?ER2.streakFlame(me):''}</div>`;

/* ---------- aides ---------- */
const MB_MONTHS=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
/** « 12 déc. » (année si différente de l'année en cours). */
const mbShort=(dt,today)=>{const [y,m,d]=parts(dt);return `${d} ${MB_MONTHS[m-1]}${today&&String(y)!==today.slice(0,4)?' '+y:''}`};
const mbAddDays=(dt,n)=>{const [y,m,d]=parts(dt), x=new Date(y,m-1,d+n);return ymd(x.getFullYear(),x.getMonth(),x.getDate())};
const mbMonday=dt=>{const [y,m,d]=parts(dt), x=new Date(y,m-1,d);x.setDate(x.getDate()-(x.getDay()+6)%7);return ymd(x.getFullYear(),x.getMonth(),x.getDate())};
const mbEvents=me=>Array.isArray(me.events)?me.events:[];
const mbPart=p=>p==='T'?'Partie unique':'Partie '+p;
const RSVP_TXT={oui:'présent',non:'absent',pas_sur:'pas sûr'};

/** Réponse à afficher comme choisie (§4.5) : sous une absence, seule une réponse donnée APRÈS l'absence compte.
 *  ev.own vient de myAnswers ; sans cette information, une absence l'emporte (aucun bouton actif). */
const mbOwn=ev=>!ev?'':typeof ev.own==='string'?ev.own:ev.abs?'':(ev.rsvp||'');
/** Charge ev.own pour les événements couverts par une absence et déjà répondus (une requête, seulement si besoin). */
async function mbLoadOwn(me){
  const need=mbEvents(me).filter(e=>e.abs&&e.rsvp&&e.st!=='private'&&typeof e.own!=='string');
  if(!need.length)return;
  try{const j=await api('myAnswers',{}), own=j&&j.own||{};need.forEach(e=>{e.own=typeof own[e.key]==='string'?own[e.key]:''})}
  catch(e){/* repli : l'absence l'emporte, aucun bouton actif */}
}

/** Badges d'une ligne d'événement selon le statut du membre. */
function mbBadges(ev){
  const b=[];
  if(ev.cancelled)b.push(ui.badge('Annulé','neutral'));
  else if(ev.st==='placed')b.push(ui.badge('Tu es placé','gold'));
  else if(ev.st==='private')b.push(ui.badge('Privé','neutral'));
  else b.push(ui.badge('Pas prévu pour toi','neutral','Non prévu'));
  if(ev.abs&&!ev.cancelled)b.push(ui.badge('Absent (déclaré)','no','Absent'));
  return b;
}
/** Liste d'événements (lignes cliquables vers #/ou?ev=). */
function mbEvList(list){
  if(!list.length)return '<p class="hint ev-empty">Aucun autre événement prévu pour le moment.</p>';
  return `<div class="ev-list">${list.map(ev=>{
    const line=ui.evline(ev,{showPrivate:ev.st==='placed',badges:mbBadges(ev),sub:ev.st==='placed'&&ev.part?mbPart(ev.part):''});
    return ev.st==='private'||ev.cancelled?line:`<a class="evlink" href="#/ou?ev=${encodeURIComponent(ev.key)}" aria-label="${esc(ev.label+' · '+ui.fmtEvent(ev))}">${line}</a>`;
  }).join('')}</div>`;
}

/* ---------- personnage joué (compte avec rerolls) ---------- */
const mbChars0=me=>Array.isArray(me.chars)&&me.chars.length>1?me.chars:null;
/** Boutons « Je joue : principal / reroll » d'un événement ; '' si le compte n'a pas de reroll. */
function mbCharPick(me,ev){
  const chars=mbChars0(me);
  if(!chars||!ev||ev.st==='private'||ev.cancelled)return '';
  return `<div class="evch" data-evch="${esc(ev.key)}" role="group" aria-label="${esc('Personnage joué · '+ev.label)}"><span class="evch-l">Je joue</span>${chars.map(c=>{const on=ev.ch===c.id;
    return `<button type="button" class="evch-b${on?' on':''}" data-ch="${esc(c.id)}" aria-pressed="${on}">${ER2.classIcon(c.c,{deco:1})}<b>${esc(c.n)}</b><small>${c.main?'principal':'reroll'}</small></button>`}).join('')}</div>`;
}
/** Clic sur un bouton « Je joue » (un second clic efface le choix). */
function mbBindCharPick(root,find){
  root.addEventListener('click',async e=>{
    const b=e.target.closest('.evch-b');if(!b)return;
    const box=b.closest('[data-evch]'), ev=find(box.dataset.evch);if(!ev||box.dataset.busy)return;
    const was=ev.ch||'', ch=b.classList.contains('on')?'':b.dataset.ch;
    const paint=v=>$$('.evch-b',box).forEach(x=>{const on=x.dataset.ch===v;x.classList.toggle('on',on);x.setAttribute('aria-pressed',on)});
    paint(ch);box.dataset.busy='1';
    try{await api('setEventChar',{event:ev.key,ch});ev.ch=ch;ui.toast(ch?'Tu joues '+$('b',b).textContent+' pour cet événement':'Personnage effacé')}
    catch(err){paint(was);ui.toast(err.message,'err')}
    finally{delete box.dataset.busy}
  });
}
/** Compte sans reroll : comment en déclarer un. */
const mbRerollHint=me=>mbChars0(me)?'':`<p class="hint evch-hint">Tu joues un reroll ? Ajoute-le dans <a href="#/moi">Moi › Mes personnages</a>.</p>`;

/* ---------- carte principale : où aller ---------- */
function mbMainCard(ev,me,isNext){
  if(!ev)return `<section class="card hi ou-next ou-empty"><p class="eyebrow">Prochain événement</p><h2 class="ou-name">Rien de prévu</h2><p class="hint">Aucun événement à venir pour le moment. Les officiers t'enverront le lien dès qu'une date sera fixée.</p></section>`;
  const when=ui.fmtEvent(ev);
  let body='';
  if(ev.st==='placed'){
    body=`<div class="ou-facts">
      <div class="ou-fact"><span>Ton placement</span><b data-x="part">${esc(mbPart(ev.part))}${ev.partName?`<small> · ${esc(ev.partName)}</small>`:''}</b></div>
      <div class="ou-fact"><span>Ton chef de groupe</span><b data-x="leader">${ev.leader?esc(ev.leader):'<small>Pas encore désigné</small>'}</b></div>
      ${ev.battle?`<div class="ou-fact ou-bat"><span>Ta bataille · 25 contre 25</span><b data-x="battle">Bataille ${esc(ev.battle)}<small> · ${esc((ev.battleParts||[]).join(', '))}</small></b><p class="hint">Chef de bataille : ${ev.battleLeader?`<b>${esc(ev.battleLeader)}</b>`:'pas encore désigné'}</p></div>`:''}
    </div>`;
  }else if(ev.st==='private'){
    body=`<div class="ou-none" data-x="private"><b>Événement privé</b><p>Tu n'es pas placé sur cet événement : seuls les joueurs placés voient le détail.</p></div>`;
  }else{
    body=`<div class="ou-none" data-x="notplanned"><b>Pas prévu pour toi</b><p>Tu n'es pas placé sur cet événement. Tu peux quand même dire si tu viens : ton chef saura que tu es disponible en renfort.</p></div>`;
  }
  const canAnswer=!ev.cancelled&&ev.st!=='private'&&ev.open!==false&&!ev.locked;
  // Réponses figées (les tableaux sont faits) : on affiche la réponse enregistrée, sans bouton
  const lockNote=ev.locked&&!ev.cancelled&&ev.st!=='private'?`<p class="ou-abs">${ui.badge('Réponses verrouillées','neutral')}<span>Les tableaux sont faits${ev.rsvp?' : ta réponse « '+esc(RSVP_TXT[ev.rsvp]||ev.rsvp)+' » est enregistrée.':'.'} Pour une absence, préviens sur le canal Discord des absences.</span></p>`:'';
  const pill=ev.abs&&!ev.cancelled?`<p class="ou-abs">${ui.badge('Absent (déclaré)','no')}<span>Ton absence couvre cette date. Si tu viens finalement, réponds ci-dessous : ta nouvelle réponse l'emporte.</span></p>`:'';
  return `<section class="card hi ou-next" data-ev="${esc(ev.key)}">
    <div class="ou-head">
      <div class="ou-ttl"><p class="eyebrow">${isNext?'Prochain événement':'Événement'}</p><h2 class="ou-name">${esc(ev.label)}</h2></div>
      <span class="bdg bdg-gold ou-when">${esc(when)}</span>
    </div>
    ${ev.cancelled?`<p class="ou-abs">${ui.badge('Annulé','neutral')}<span>Cet événement est annulé.</span></p>`:''}
    ${pill}${lockNote}${body}
    ${canAnswer?`<div class="rsvp" data-ev="${esc(ev.key)}" role="group" aria-label="Ta réponse">
      <button type="button" class="btn rsvp-yes" data-v="oui">Je serai présent</button>
      <button type="button" class="btn rsvp-no" data-v="non">Je ne viens pas</button>
      <button type="button" class="btn rsvp-maybe" data-v="pas_sur">Pas sûr</button>
      <span class="rsvp-msg" role="status" data-x="rsvpMsg"></span>
    </div>${mbCharPick(me,ev)}`:''}
    ${isNext?'':'<p class="ou-back"><a href="#/ou">‹ Revenir au prochain événement</a></p>'}
  </section>`;
}
/** Peint l'état des boutons de réponse. */
function mbPaintRsvp(box,v){
  $$('button[data-v]',box).forEach(b=>{const on=b.dataset.v===v;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)});
}
function mbBindRsvp(root,ev){
  if(ev&&$('.evch',root))mbBindCharPick(root,k=>k===ev.key?ev:null);
  const box=$('.rsvp',root);if(!box||!ev)return;
  let cur=mbOwn(ev);mbPaintRsvp(box,cur);
  box.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-v]');if(!b||box.dataset.busy)return;
    const v=cur===b.dataset.v?'':b.dataset.v, was=cur, msg=$('[data-x=rsvpMsg]',box);
    cur=v;mbPaintRsvp(box,v);box.dataset.busy='1';
    try{
      await api('setAvail',{event:ev.key,v});
      ev.rsvp=v;ev.own=v;
      msg.textContent=v?'Réponse enregistrée : '+RSVP_TXT[v]:'Réponse effacée';
      msg.classList.toggle('cleared',!v);
    }catch(err){cur=was;mbPaintRsvp(box,was);msg.textContent='';ui.toast(err.message,'err')}
    finally{delete box.dataset.busy}
  });
}

/* ---------- absences ---------- */
const MB_ABS_SHOW=5; // au-delà : « Voir tout »
const mbAbsNote=me=>me.clan&&me.clan.absNotify?'<p class="hint abs-note">Préviens ton clan à l\'avance : les officiers sont notifiés sur Discord.</p>':'';
/** Absences à venir ou en cours, de la plus proche à la plus lointaine. */
const mbAbsUpcoming=me=>(Array.isArray(me.absences)?me.absences:[]).filter(a=>a&&a.to>=me.today).sort((a,b)=>a.from<b.from?-1:a.from>b.from?1:0);
const mbAbsDays=a=>Math.round((new Date(a.to+'T12:00')-new Date(a.from+'T12:00'))/864e5)+1;
function mbAbsForm(me){
  const today=me.today;
  return `<form class="abs-form" data-x="absForm" novalidate>
      <label class="field"><span>Du</span><input type="date" name="from" required min="${today}" max="${mbAddDays(today,365)}" aria-label="Premier jour d'absence"></label>
      <label class="field"><span>Au</span><input type="date" name="to" required min="${today}" max="${mbAddDays(today,485)}" aria-label="Dernier jour d'absence"></label>
      <div class="err" data-x="absErr" role="alert"></div>
      <button class="btn main" type="submit">Déclarer mon absence</button>
    </form>`;
}
/** Lignes d'absences (même rendu que les lignes d'événements). all : tout rendre, les lignes au-delà de 5 repliées derrière « Voir tout ». */
function mbAbsRows(me,list,all){
  if(!list.length)return '<p class="hint abs-none">Aucune absence à venir.</p>';
  const evs=mbEvents(me), today=me.today, shown=all?list:list.slice(0,MB_ABS_SHOW), more=list.length-MB_ABS_SHOW;
  return `<div class="abs-rows">${shown.map((a,i)=>{
    const when=a.from===a.to?'Le '+mbShort(a.from,today):'Du '+mbShort(a.from,today)+' au '+mbShort(a.to,today);
    const n=mbAbsDays(a), k=evs.filter(e=>!e.cancelled&&e.date>=a.from&&e.date<=a.to).length;
    const sub=(a.from<=today?'En cours · ':'')+(n>1?n+' jours':'1 jour')+(k?' · '+k+(k>1?' événements concernés':' événement concerné'):'');
    return `<div class="evline abs-row" data-id="${esc(a.id)}"${i>=MB_ABS_SHOW?' hidden':''}><div class="el"><span class="t">${esc(when)}</span><span class="s">${esc(sub)}</span></div><div class="eb"><button type="button" class="btn small danger" data-x="absDel" data-id="${esc(a.id)}" aria-label="${esc('Retirer l\'absence : '+when)}">Retirer</button></div></div>`;
  }).join('')}</div>${all&&more>0?`<p class="abs-all"><button type="button" class="btn small" data-x="absAll">Voir tout (${list.length})</button></p>`:''}`;
}
/** Carte de la colonne de #/ou : formulaire et absences à venir (sur téléphone, seulement la liste et le lien). */
function mbAbsCard(me){
  const list=mbAbsUpcoming(me);
  return `<section class="card abs-card" id="absences">
    <h2 class="ct">Mes absences</h2>${mbAbsNote(me)}${mbAbsForm(me)}
    <div class="abs-list"><p class="eyebrow">À venir</p>${mbAbsRows(me,list,false)}</div>
    <p class="ev-more abs-more"><a href="#/absences">${list.length>MB_ABS_SHOW?`Voir toutes mes absences (${list.length}) ›`:'Gérer mes absences ›'}</a></p>
  </section>`;
}
function mbBindAbs(root){
  root.addEventListener('click',async e=>{
    const all=e.target.closest('[data-x=absAll]');
    if(all){$$('.abs-row[hidden]',root).forEach(r=>r.hidden=false);all.parentElement.remove();return}
    const b=e.target.closest('[data-x=absDel]');if(!b||b.disabled)return;
    const row=b.closest('.abs-row'), t=row&&$('.t',row), when=t?t.textContent:'';
    if(!await ui.confirm(when?`Retirer ton absence (${when.charAt(0).toLowerCase()+when.slice(1)}) ?`:'Retirer cette absence ?',{title:'Retirer l\'absence',ok:'Retirer',danger:true}))return;
    b.disabled=true;
    try{await api('removeAbsence',{id:b.dataset.id});ui.toast('Absence retirée');ER2.render({nav:true})}
    catch(x){b.disabled=false;ui.toast(x.message,'err')}
  });
  const f=$('[data-x=absForm]',root);if(!f)return;
  const err=$('[data-x=absErr]',f);
  f.from.addEventListener('change',()=>{if(f.from.value){f.to.min=f.from.value;f.to.max=mbAddDays(f.from.value,120);if(!f.to.value||f.to.value<f.from.value)f.to.value=f.from.value}});
  f.addEventListener('submit',async e=>{
    e.preventDefault();err.textContent='';
    const from=f.from.value, to=f.to.value||f.from.value;
    if(!from){err.textContent='Choisis le premier jour de ton absence.';return}
    if(to<from){err.textContent='La date de fin est avant la date de début.';return}
    const btn=$('button[type=submit]',f);btn.disabled=true;
    try{await api('addAbsence',{from,to});ui.toast('Absence déclarée');ER2.render({nav:true})}
    catch(x){err.textContent=x.message;btn.disabled=false}
  });
}

/* ---------- lien d'événement en attente (#e=<jeton>) ---------- */
async function mbPendingToken(){
  let tok=null;
  try{tok=sessionStorage.getItem('er2.e');if(tok)sessionStorage.removeItem('er2.e')}catch(e){}
  if(!tok)return false;
  try{const j=await api('eventByToken',{tok});ER2.go('ou?ev='+encodeURIComponent(j.key));return true}
  catch(e){ui.toast(e.status===429?e.message:'Ce lien d\'événement n\'est plus valable.','err');return false}
}

/* ---------- #/ou : où aller ? ---------- */
async function memberOu(root,ctx){
  if(await mbPendingToken())return;
  await mbLoadOwn(ctx.me);
  const me=ctx.me, evs=mbEvents(me), want=ER2.route.query.ev;
  let ev=want?evs.find(e=>e.key===want):null;
  if(want&&!ev)ui.toast('Cet événement n\'est plus ouvert.','info');
  const next=evs.find(e=>e.key===me.next)||evs.find(e=>!e.cancelled)||null;
  if(!ev)ev=next;
  const others=evs.filter(e=>!ev||e.key!==ev.key);
  root.innerHTML=`<div class="vbar ou-title"><div class="vtitle"><h1 class="vt">Où aller ?</h1></div></div>
  <div class="ou-page cols">
    <div class="ou-col">
      <div class="sb-mine" data-x="subsMine"></div>
      ${mbMainCard(ev,me,!!ev&&ev===next)}
      <section class="card ev-others"><h2 class="ct">Autres événements</h2>${mbEvList(others.slice(0,6))}
        <p class="ev-more"><a href="#/evenements">Toutes mes disponibilités ›</a></p></section>
    </div>
    <div class="ou-side">${mbAbsCard(me)}</div>
  </div>`;
  mbBindRsvp(root,ev);
  mbBindAbs(root);
  // Remplaçant pour une GdO à venir (lot L13, subs.js)
  const sbm=$('[data-x=subsMine]',root);
  if(sbm){if(typeof ER2.subsMine==='function')await ER2.subsMine(sbm);else sbm.remove()}
}

/* ---------- #/absences ---------- */
// Même disposition que #/ou : titre au-dessus, formulaire à gauche, absences à venir à droite (une colonne sur téléphone)
function memberAbsences(root,ctx){
  const me=ctx.me, list=mbAbsUpcoming(me);
  root.innerHTML=`<div class="abs-page">
    <div class="vbar"><div class="vtitle"><h1 class="vt">Absences</h1></div></div>
    <div class="cols abs-cols">
      <section class="card abs-card abs-decl"><h2 class="ct">Déclarer une absence</h2>${mbAbsNote(me)}${mbAbsForm(me)}</section>
      <section class="card abs-card abs-upcoming"><h2 class="ct abs-h"><span>Absences à venir</span>${list.length?ui.badge(String(list.length),'gold'):''}</h2>${mbAbsRows(me,list,true)}</section>
    </div>
  </div>`;
  mbBindAbs(root);
}

/* ---------- #/evenements, chef d'équipe : présences de la dernière GdO et remarque pour les officiers ---------- */
// Données : myReports (GdO passées du périmètre, remarques du chef) et groupView / setPresenceBatch (mêmes règles que chef.html).
const CR_ANN={oui:'Annoncé présent',non:'Annoncé absent',pas_sur:'Annoncé pas sûr','':'Sans réponse'};
const crDay=dt=>{const s=ui.fmtDay(dt);return s.charAt(0).toLowerCase()+s.slice(1)};
// « GdO du sam. 28 nov. » / « Rite du dim. 29 nov. » (le chef note les présences des deux)
const crKind=x=>x&&x.type==='r'?'Rite':'GdO';
const crName=x=>`${crKind(x)} du ${crDay(x.date)}`;
const crThis=x=>x&&x.type==='r'?'ce Rite':'cette GdO';
const crWhen=ts=>{const d=new Date(ts*1000),p=x=>String(x).padStart(2,'0');return `${p(d.getDate())}/${p(d.getMonth()+1)} à ${p(d.getHours())}:${p(d.getMinutes())}`};
const crSent=r=>`<li class="cr-sent-i${r.read?' read':''}" data-id="${esc(r.id)}">
  <p class="cr-txt">${esc(r.text)}</p>
  <div class="cr-meta"><span>Envoyée le ${esc(crWhen(r.ts))}</span>${r.read?ui.badge('Lue par les officiers','ok','Lue'):ui.badge('Envoyée','neutral')}</div>
  ${r.reply?`<div class="cr-reply"><span>Réponse des officiers</span><p>${esc(r.reply)}</p></div>`:''}</li>`;

// Présences non enregistrées de la carte affichée. seq : une carte remplacée (ou quittée pendant un envoi) ne déclare plus rien.
const CR={dirty:false,save:null,seq:0};
const crClear=()=>{CR.dirty=false;CR.save=null;return ++CR.seq};
ER2.guards.push({dirty:()=>CR.dirty,drop(){CR.dirty=false},save:()=>CR.save()});

async function mbChefCard(host,me,want){
  const seq=crClear();
  let info;
  try{info=await api('myReports',{})}
  catch(e){host.innerHTML=ui.card({cls:'chefrep',title:'Mon équipe',body:`<p class="hint">${esc(e.message)}</p>`});return}
  const team=info.team, tname=info.teamName, gdos=info.gdos||[];
  const ev=gdos.find(x=>x.key===want)||gdos[0];
  const eyebrow=`Chef d'équipe${tname?' · Groupe '+esc(tname):''}`;
  if(!ev){
    host.innerHTML=`<section class="card hi chefrep" data-x="chefrep"><p class="eyebrow">${eyebrow}</p><h2 class="ct">Mon équipe ${esc(team)}</h2>
      <p class="hint cr-none">Pas encore de GdO ni de Rite passé pour ton équipe. Après la prochaine, tu noteras ici les présences et tu pourras faire une remarque aux officiers.</p></section>`;
    return;
  }
  let g=null, gErr='';
  try{g=await api('groupView',{event:ev.key})}catch(e){gErr=e.status===403?`Les présences de ${crThis(ev)} sont gérées par les officiers.`:e.message}
  if(seq!==CR.seq)return;
  const mine=(info.reports||[]).filter(r=>r.event===ev.key);
  const base={};if(g)g.rows.forEach(r=>base[r.id]=r.real);
  const cur=Object.assign({},base);
  const swapped=g&&g.part&&g.part!==team;
  const locked=!!(g&&g.info&&g.info.entryLocked);   // saisie fermée (délai passé) : lecture seule
  host.innerHTML=`<section class="card hi chefrep" data-x="chefrep" data-ev="${esc(ev.key)}">
    <div class="cr-head">
      <div class="cr-ttl"><p class="eyebrow">${eyebrow}</p><h2 class="ct">Mon équipe ${esc(team)} · ${esc(crName(ev))}</h2>
        ${swapped?`<p class="hint cr-part">Ton équipe jouait la partie ${esc(g.part)}.</p>`:''}</div>
      ${gdos.length>1?`<label class="cr-pick"><span class="sr">Événement</span><select data-x="crEv" aria-label="Choisir la GdO ou le Rite">${gdos.map(x=>`<option value="${esc(x.key)}"${x.key===ev.key?' selected':''}>${esc(crName(x))}</option>`).join('')}</select></label>`:''}
    </div>
    ${g&&typeof ER2.capRead==='function'&&typeof ER2.capGallery==='function'&&(!locked||+g.captures)?`<div class="gocr cr-ocr"><p class="ocr-h">Captures d'écran</p>${g.info.cancelled||g.info.entryLocked?'':'<div data-x="crOcr"></div>'}<div class="ocr-kept" data-x="crCaps"></div></div>`:''}
    ${g?(g.rows.length?`<p class="cr-sub"><span>Qui était là ? <span class="gcount" data-x="crCount2"></span></span><span class="cr-legend"><i class="cr-ann a-oui"></i>annoncé présent <i class="cr-ann a-non"></i>absent <i class="cr-ann a-pas_sur"></i>pas sûr</span></p><ul class="cr-rows">${g.rows.map(r=>`<li class="cr-row${r.sub?' cr-sub':''}${r.guest?' cr-guest':''}" data-id="${esc(r.id)}"><div class="cr-n"><i class="cr-ann a-${esc(r.ann||'none')}" title="${esc((CR_ANN[r.ann]||CR_ANN[''])+(r.abs&&r.ann==='non'?' (déclaré)':''))}" aria-hidden="true"></i>${ER2.classIcon(r.c)}<b title="${esc(r.n)}">${esc(r.n)}</b>${r.via?`<small class="g-via" title="${esc('Vient avec '+r.via)}">avec ${esc(r.via)}</small>`:''}${r.sub?`<span class="g-subtag">${ui.badge('Remplaçant','gold','Rempl.')}</span>`:r.ext?`<span class="g-subtag">${ui.badge('Non reconnu','no')}</span>`:r.guest?`<span class="g-subtag">${ui.badge('Hors groupe','neutral')}</span>`:''}<span class="sr">${esc((CR_ANN[r.ann]||CR_ANN[''])+(r.abs&&r.ann==='non'?' (déclaré)':''))}</span></div><div class="cr-t">${r.auto?'<span class="g-auto" title="Venu d\'une capture : ta saisie l\'emporte">auto</span>':''}${r.ext?ui.badge('Présent','ok'):r.locked?ui.badge('Présence tenue par son équipe','neutral','Son équipe'):''}${r.guest&&!locked?`<button type="button" class="btn small g-rm" data-rm="${esc(r.id)}" aria-label="Retirer ${esc(r.n)}">Retirer</button>`:''}</div></li>`).join('')}</ul>
      ${locked?'<p class="hint">Saisie fermée : le délai est passé. Pour corriger une présence, demande à un officier.</p>':'<div data-x="crAdd"></div>'}
      <div class="cr-acts"${locked?' hidden':''}><button type="button" class="btn main" data-x="crSave">Enregistrer les présences</button><button type="button" class="btn g-reset" data-x="crReset">Réinitialiser le tableau</button><span class="cr-dirty" data-x="crDirty" aria-live="polite"></span></div>`
      :`<p class="hint">Personne de ton équipe n'était placé sur ${crThis(ev)}.</p>`)
      :`<p class="hint">${esc(gErr)}</p>`}
    <form class="cr-form" data-x="crForm" novalidate>
      <label class="field"><span>Remarque pour les officiers</span>
        <textarea name="text" rows="2" maxlength="${+info.max||500}" placeholder="Ex. : XXXX ne s'est pas mis dans le bon groupe"></textarea></label>
      <div class="cr-fact"><span class="cr-count" data-x="crCount">0 / ${+info.max||500}</span><button type="submit" class="btn" data-x="crSend">Envoyer aux officiers</button></div>
      <p class="err" data-x="crErr" role="alert"></p>
    </form>
    <div class="cr-sent" data-x="crSentBox"${mine.length?'':' hidden'}><p class="eyebrow">Tes remarques sur ${crThis(ev)}</p><ul data-x="crSent">${mine.map(crSent).join('')}</ul></div>
  </section>`;
  const x=n=>$(`[data-x=${n}]`,host);

  // Présences : mêmes composants et même envoi groupé que chef.html#/groupe
  const paintDirty=()=>{
    if(seq!==CR.seq||!host.isConnected)return;
    const n=Object.keys(cur).filter(id=>cur[id]!==base[id]).length;CR.dirty=n>0;
    const d=x('crDirty');if(d)d.textContent=n?`${n} modification${n>1?'s':''} non enregistrée${n>1?'s':''}`:'';
    const c=x('crCount2');
    if(c&&g){const rs=g.rows.filter(r=>!r.locked), v=r=>r.ext?'oui':(cur[r.id]||''), oui=rs.filter(r=>v(r)==='oui').length, non=rs.filter(r=>v(r)==='non').length, sans=rs.length-oui-non;
      c.textContent=`· ${oui} présent${oui>1?'s':''} · ${non} absent${non>1?'s':''} · ${sans} non saisi${sans>1?'s':''}`}
  };
  if(g)g.rows.forEach(r=>{
    if(r.ext||r.locked)return; // pseudo hors clan (présent) ou présence tenue par l'équipe du joueur : sans bouton
    const cell=$(`.cr-row[data-id="${CSS.escape(r.id)}"] .cr-t`,host);
    if(!cell)return;
    // Même logique que chef.html#/groupe : au départ rien n'est coché (« non saisi ») ; un second clic sur le choix actif l'efface
    const t=ui.presenceToggle(r.real||'',v=>{
      cur[r.id]=v;paintDirty();
    },{label:'Présence de '+r.n});
    t.classList.add('g-seg');
    if(locked)$$('button',t).forEach(b=>b.disabled=true);
    const au=$('.g-auto',cell);if(au)au.after(t);else cell.prepend(t);
  });
  paintDirty();
  // Un joueur d'une autre partie est venu : liste du clan ou saisie libre, noté présent dans cette partie
  const addBox=x('crAdd');
  if(addBox&&g&&!g.info.cancelled&&typeof ER2.guestAdd==='function')ER2.guestAdd(addBox,{event:ev.key,part:g.part,
    guard:async()=>!CR.dirty||ui.confirm('Des présences ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'}),
    onDone:()=>mbChefCard(host,me,ev.key)});
  const unsaved=async()=>!CR.dirty||ui.confirm('Des présences ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'});
  // Joueurs ajoutés depuis une capture : « Retirer » (erreur de lecture)
  const rowsBox=$('.cr-rows',host);
  if(rowsBox)rowsBox.addEventListener('click',async e=>{
    const b=e.target.closest('[data-rm]');if(!b||!(await unsaved()))return;
    b.disabled=true;
    try{await api('captureGuestRemove',{event:ev.key,part:g.part,guest:b.dataset.rm});mbChefCard(host,me,ev.key)}
    catch(err){ui.toast(err.message,'err');b.disabled=false}
  });
  // Remplir avec une capture (capread.js) : lecture sur l'appareil, le chef relit puis valide
  const ocr=x('crOcr');
  if(ocr)ER2.capRead(ocr,{event:ev.key,type:ev.type,part:g.part,battle:g.battle,rows:g.rows,result:g.result,capCount:+g.captures||0,compact:true,guard:unsaved,
    setResult:g.team?async result=>{await api('setResult',{event:ev.key,team:g.team,result});g.result=result}:null,
    onApplied:()=>mbChefCard(host,me,ev.key).then(()=>{const t=$('.cr-sub',host);if(t)t.scrollIntoView({block:'start',behavior:'smooth'})}),
    onPreview:p=>{
      $$('.cr-row',host).forEach(li=>{
        const id=li.dataset.id, v=!p?'':p.present.includes(id)?'oui':p.absent.includes(id)?'non':'';
        li.classList.toggle('cr-pre-oui',v==='oui');li.classList.toggle('cr-pre-non',v==='non');
        let tag=$('.cr-pre-tag',li);
        if(!v){if(tag)tag.remove();return}
        if(!tag){tag=document.createElement('span');tag.className='cr-pre-tag';const n=$('.cr-t',li);if(n)n.prepend(tag)}
        tag.textContent=v==='oui'?'lu : présent':'lu : absent';
      });
      const c=x('crCount2');
      if(!p){paintDirty();return}
      if(c){const k=p.present.filter(id=>g.rows.some(r=>r.id===id&&!r.locked)).length;c.textContent=`· ${k} lu${k>1?'s':''} présent${k>1?'s':''}, à valider`}
    }});
  // Captures gardées pour cette GdO (revoir, supprimer les siennes) ; on revient sur une GdO passée avec le choix « GdO »
  const gal=x('crCaps');
  if(gal)ER2.capGallery(gal,{event:ev.key,part:g.part,title:'Captures gardées',empty:`Aucune capture gardée pour ${crThis(ev)}.`,
    onChange:async()=>{if(await unsaved())mbChefCard(host,me,ev.key)}});
  const rz=x('crReset');
  if(rz)rz.addEventListener('click',async()=>{
    if(!(await ui.confirm('Effacer toutes les présences de ce tableau (saisies et venues des captures) et les joueurs ajoutés ? Les captures gardées ne changent pas.',{ok:'Réinitialiser',danger:true})))return;
    rz.disabled=true;
    try{const r=await api('groupReset',{event:ev.key,part:g.part});ui.toast(`Tableau réinitialisé (${r.cleared} présence${r.cleared>1?'s':''} effacée${r.cleared>1?'s':''})`);mbChefCard(host,me,ev.key)}
    catch(e){ui.toast(e.message,'err');rz.disabled=false}
  });
  // Un seul envoi pour le bouton et pour « Enregistrer et continuer » ; false si rien n'a été enregistré
  const sv=x('crSave');
  const send=async()=>{
    const rows=Object.keys(cur).filter(id=>cur[id]!==base[id]).map(id=>({id,v:cur[id]}));
    if(!rows.length){ui.toast('Rien de nouveau à enregistrer.','info');return true}
    sv.disabled=true;
    try{await api('setPresenceBatch',{event:ev.key,part:g.part,rows});rows.forEach(r=>base[r.id]=r.v);paintDirty();ui.toast('Présences enregistrées');return true}
    catch(e){ui.toast(e.message,'err');return false}
    finally{sv.disabled=false}
  };
  if(sv){CR.save=send;sv.addEventListener('click',()=>ER2.sending(send()))}

  const pick=x('crEv');
  if(pick)pick.addEventListener('change',async()=>{
    if(CR.dirty&&!(await ui.confirm('Des présences ne sont pas enregistrées. Changer d\'événement sans les enregistrer ?',{ok:'Changer'}))){pick.value=ev.key;return}
    mbChefCard(host,me,pick.value);
  });

  // Remarque libre
  const f=x('crForm'), ta=f.text, max=+info.max||500;
  const count=()=>{const n=ta.value.length;x('crCount').textContent=`${n} / ${max}`;x('crCount').classList.toggle('full',n>=max)};
  ta.addEventListener('input',count);
  f.addEventListener('submit',async e=>{
    e.preventDefault();x('crErr').textContent='';
    const text=ta.value.trim();
    if(!text){x('crErr').textContent='Écris ta remarque avant de l\'envoyer.';return ta.focus()}
    const b=x('crSend');b.disabled=true;
    try{
      const j=await api('chefReport',{event:ev.key,text});
      ta.value='';count();
      x('crSent').insertAdjacentHTML('afterbegin',crSent(j.report));x('crSentBox').hidden=false;
      ui.toast('Remarque envoyée aux officiers');
    }catch(err){x('crErr').textContent=err.message}
    finally{b.disabled=false}
  });
}

/* ---------- #/evenements : prochains événements et disponibilités par semaine ---------- */
function memberWeeks(root,me){
  const avail=Array.isArray(me.avail)?{}:me.avail;
  const evs=mbEvents(me), byKey={};evs.forEach(e=>byKey[e.key]=e);
  const evOf=(d,k)=>byKey[k==='g'||k==='r'?k+'-'+d:k];
  // Compte avec rerolls : avec quel personnage il vient (le chef le voit, la lecture des captures en tient compte)
  const chSel=e=>mbCharPick(me,e);
  const ask=(d,k,label,ev)=>{
    const e=evOf(d,k), cur=e?mbOwn(e):(avail[d]||{})[k], lk=e&&e.locked;   // verrouillé : réponse figée
    return `<span>${esc(label)}${lk?' <small class="lock-tag" title="Les tableaux sont faits : prévenir sur le canal Discord des absences">🔒 figé</small>':''}</span><div class="choices${lk?' locked':''}" data-date="${d}" data-k="${esc(k)}"${ev?` data-event="${esc(ev)}"`:''}>${CHOICES.map(([v,t])=>{
      const on=cur===v;return `<button type="button" class="${v}${on?' on':''}" data-v="${v}" aria-pressed="${on}"${lk?' disabled':''}>${t}</button>`}).join('')}</div>${chSel(ev?byKey[ev]:null)}`;
  };
  const none=(label,text)=>`<span>${esc(label)}</span><p class="dnone">${esc(text)}</p>`;
  // Jours : dates ouvertes (GdO, Rite), événements créés (eN) à leur date, Rites annulés (« pas de rite »)
  const days=new Map();
  (me.dates||[]).forEach(d=>days.set(d.date,{date:d.date,g:d.g,r:d.r,ex:[]}));
  const mondays=new Set([...days.keys()].map(mbMonday)), last=[...days.keys()].sort().pop()||me.today;
  evs.filter(e=>/^e\d+$/.test(e.key)&&e.st!=='private'&&!e.cancelled).forEach(e=>{
    if(!days.has(e.date))days.set(e.date,{date:e.date,g:false,r:false,ex:[]});
    days.get(e.date).ex.push(e);
  });
  const st=me.settings||{};
  if(st.riteOn!==false)(st.noRite||[]).forEach(dt=>{
    if(typeof dt!=='string'||dt<me.today||dt>last||!(st.riteDays||[]).includes(dayOf(dt))||!mondays.has(mbMonday(dt)))return;
    if(!days.has(dt))days.set(dt,{date:dt,g:false,r:false,ex:[]});
    if(!days.get(dt).r)days.get(dt).noRite=true;
  });
  const lab=(k,dt,def)=>{const e=byKey[k+'-'+dt];return e&&e.st!=='private'?e.label:def};
  const weekTitle=mon=>{
    const first=mbMonday(me.today);
    if(mon===first)return 'Cette semaine';
    if(mon===mbAddDays(first,7))return 'La semaine prochaine';
    const [,m1,d1]=parts(mon), [,m2,d2]=parts(mbAddDays(mon,6));
    return `Semaine du ${d1}${m1!==m2?' '+MOIS[m1-1]:''} au ${d2} ${MOIS[m2-1]}`;
  };
  // Un mois à la fois (le mois en cours d'abord, flèches pour les suivants) ; dans le mois, les jours restent groupés par semaine
  const monthMap=new Map();
  [...days.values()].sort((a,b)=>a.date<b.date?-1:1).forEach(d=>{
    const ym=d.date.slice(0,7), k=mbMonday(d.date);
    if(!monthMap.has(ym))monthMap.set(ym,new Map());
    const w=monthMap.get(ym);if(!w.has(k))w.set(k,[]);w.get(k).push(d);
  });
  const months=[...monthMap].map(([ym,w])=>[ym,[...w]]);
  // Événement privé où le membre n'est pas placé : libellé masqué, pas de réponse (§2.6, §5.3)
  const priv=(k,dt)=>{const e=byKey[k+'-'+dt];return !!e&&e.st==='private'};
  const slot=(k,dt,def)=>{
    const e=byKey[k+'-'+dt];
    if(priv(k,dt))return none('Événement privé',e&&e.cancelled?'Annulé':'Réservé aux joueurs placés');
    if(e&&e.cancelled)return none(lab(k,dt,def),k==='g'?'Annulée':'Annulé');
    return ask(dt,k,lab(k,dt,def),e?e.key:'');   // format {event} : le serveur contrôle la confidentialité
  };
  const day=d=>{
    return `<div class="day"><h3>${fmt(d.date)}${d.date===me.today?' · aujourd\'hui':''}</h3><div class="ask">
    ${d.g?slot('g',d.date,'Guerre des ombres'):''}
    ${d.r?slot('r',d.date,'Veillée / Rite'):''}${d.noRite?none('Veillée / Rite','Pas de rite'):''}
    ${d.ex.sort((a,b)=>(a.time||'')<(b.time||'')?-1:1).map(e=>ask(d.date,e.key,e.label+(e.time?' · '+e.time:''),e.key)).join('')}</div></div>`;
  };
  root.innerHTML=`<div class="member-page ev-page">
    <div class="vbar"><div class="vtitle"><h1 class="vt">Événements</h1></div>${memberCounter(me)}</div>
    ${me.user&&me.user.role==='chef'?'<div class="sb-box" data-x="subsBox" hidden></div><div class="chefrep-slot" data-x="chefCard"></div>':''}
    <div class="intro"><h2>Quand seras-tu là ?</h2><p class="hint" id="missing"></p>${mbChars0(me)?'<p class="hint evch-hint">Sous chaque date, choisis le personnage que tu prends : ton chef le voit.</p>':mbRerollHint(me)}</div>
    ${months.length?`<div class="mnav" data-x="mnav"><h3 class="mnav-t" data-x="mTitle" aria-live="polite"></h3><span class="badge mnav-b" data-x="mBadge"></span>
      <div class="mnav-a"><button type="button" class="btn small mnav-p" data-x="mPrev" aria-label="Mois précédent">‹</button><button type="button" class="btn small mnav-n" data-x="mNext" aria-label="Mois suivant">›</button></div></div>`:''}
    ${months.map(([ym,ws])=>`<div class="weeks month" data-month="${ym}" hidden>${ws.map(([mon,list])=>`<section class="card week"><h2>${weekTitle(mon)}<span class="badge"></span></h2>${list.map(day).join('')}</section>`).join('')}</div>`).join('')
      ||'<div class="weeks"><p class="hint">Aucune date ouverte pour le moment.</p></div>'}
  </div>`;

  // Navigation par mois : mois en cours (ou le premier mois ouvert), mémorisé pendant la visite
  const ymList=months.map(m=>m[0]);
  let mi=ymList.indexOf(String(ER2.mbMonth||''));
  if(mi<0){const cur=ymList.indexOf(me.today.slice(0,7));mi=cur>=0?cur:Math.max(0,ymList.findIndex(ym=>ym>me.today.slice(0,7)))}
  const showMonth=()=>{
    if(!ymList.length)return;
    $$('.month',root).forEach(m=>m.hidden=m.dataset.month!==ymList[mi]);
    const [y,m]=ymList[mi].split('-').map(Number);
    $('[data-x=mTitle]',root).textContent=MOIS[m-1].charAt(0).toUpperCase()+MOIS[m-1].slice(1)+' '+y;
    $('[data-x=mPrev]',root).disabled=mi===0;$('[data-x=mNext]',root).disabled=mi===ymList.length-1;
    ER2.mbMonth=ymList[mi];count();
  };
  const count=()=>{
    const all=$$('.choices',root), miss=all.filter(c=>!$('.on',c)).length;
    const vis=$$('.month:not([hidden]) .choices',root), mb=$('[data-x=mBadge]',root);
    if(mb){const n=vis.filter(c=>$('.on',c)).length;mb.textContent=n===vis.length?'✓ mois complet':`${n}/${vis.length} ce mois-ci`;mb.classList.toggle('done',n===vis.length)}
    $$('.week',root).forEach(w=>{
      const q=$$('.choices',w), n=q.filter(c=>$('.on',c)).length, b=$('.badge',w);
      b.textContent=n===q.length?'✓ complet':`${n}/${q.length}`;b.classList.toggle('done',n===q.length);
    });
    $('#missing',root).textContent=!all.length?'':miss?`Il te reste ${miss} réponse${miss>1?'s':''} à donner. Touche de nouveau un choix pour l'effacer.`:'Tout est renseigné, merci !';
  };
  count();showMonth();
  mbBindCharPick(root,k=>byKey[k]);
  root.addEventListener('click',async e=>{
    const nav=e.target.closest('[data-x=mPrev],[data-x=mNext]');
    if(nav){mi=Math.min(ymList.length-1,Math.max(0,mi+(nav.dataset.x==='mNext'?1:-1)));showMonth();return}
    const b=e.target.closest('.choices button');if(!b)return;
    const box=b.parentElement, was=$('.on',box), v=b.classList.contains('on')?'':b.dataset.v;
    const paint=el=>$$('button',box).forEach(x=>{x.classList.toggle('on',x===el);x.setAttribute('aria-pressed',x===el)});
    paint(v?b:null);count();
    const body=box.dataset.event?{event:box.dataset.event,v}:{date:box.dataset.date,k:box.dataset.k,v};
    if(!await save('setAvail',body)){paint(was);count();return} // échec : on remet l'état d'avant
    (avail[box.dataset.date]=avail[box.dataset.date]||{})[box.dataset.k]=v;
    const ev=evOf(box.dataset.date,box.dataset.k);if(ev){ev.rsvp=v;ev.own=v}
  });
}

/* ---------- #/moi : salut, compteur, faits, profil, alliance, liens ---------- */
/** Mes personnages : classe, personnage principal et rerolls (comptés ensemble dans les classements). */
async function mbChars(host){
  let j;
  try{j=await api('myChars',{})}catch(e){host.innerHTML=`<h2>Mes personnages</h2><p class="err">${esc(e.message)}</p>`;return}
  const cls=(cur,attr)=>`<select ${attr}>${j.classes.map(c=>`<option value="${esc(c)}"${c===cur?' selected':''}>${esc(CLASSES[c]||c)}</option>`).join('')}</select>`;
  const me=j.me;
  host.innerHTML=`<h2>Mes personnages</h2>
    <p class="hint">Ton personnage principal et tes rerolls sont comptés ensemble dans les classements de présence.</p>
    <ul class="mch-list">
      <li class="mch-main"><span class="mch-n">${ER2.classIcon(me.c,{deco:1})}<b>${esc(me.n)}</b> <span class="muted">${j.main?'· reroll':'· personnage principal'}</span></span>${cls(me.c,`data-cls="${esc(me.id)}" aria-label="Classe de ${esc(me.n)}"`)}</li>
      ${j.main?`<li class="mch-up"><span>Reroll de <b>${esc(j.main.n)}</b> <span class="muted">(${esc(CLASSES[j.main.c]||'')})</span></span><button type="button" class="btn small" data-x="unmain">C'est mon personnage principal</button></li>`
        :j.rerolls.map(r=>`<li class="mch-rr"><span class="mch-n">↳ ${ER2.classIcon(r.c,{deco:1})}<b>${esc(r.n)}</b></span>${cls(r.c,`data-cls="${esc(r.id)}" aria-label="Classe de ${esc(r.n)}"`)}<button type="button" class="btn small" data-unlink="${esc(r.id)}" aria-label="Retirer le reroll ${esc(r.n)}">Retirer</button></li>`).join('')}
    </ul>
    ${j.main?'':`<form class="mch-add" data-x="add"><span class="mch-l">Ajouter un reroll</span>
      <input name="n" maxlength="30" placeholder="Pseudo exact du reroll" autocomplete="off" required aria-label="Pseudo du reroll">
      ${cls(me.c,'name="c" aria-label="Classe du reroll"')}
      <button class="btn small main" type="submit">Ajouter</button></form>`}
    ${j.rerolls.length||j.main?'':`<details class="mch-other"><summary>Ce personnage est le reroll d'un autre ?</summary>
      <form class="mch-add" data-x="main"><input name="n" maxlength="30" placeholder="Pseudo exact du personnage principal" autocomplete="off" required aria-label="Pseudo du personnage principal">
      <button class="btn small" type="submit">Lier</button></form></details>`}
    <p class="err" data-x="err" role="alert"></p>`;
  const err=t=>{$('[data-x=err]',host).textContent=t||''};
  const run=async(a,d,ok)=>{err();try{await api(a,d);ui.toast(ok);mbChars(host)}catch(e){err(e.message)}};
  host.addEventListener('change',e=>{const s=e.target.closest('[data-cls]');if(s)run('setMyClass',{id:s.dataset.cls,c:s.value},'Classe enregistrée')},{once:true});
  host.querySelectorAll('[data-unlink]').forEach(b=>b.onclick=async()=>{if(await ui.confirm('Retirer ce reroll de ton compte ? Il reste dans le clan avec son historique.',{ok:'Retirer'}))run('unlinkReroll',{id:b.dataset.unlink},'Reroll retiré')});
  const um=$('[data-x=unmain]',host);if(um)um.onclick=()=>run('setMyMain',{n:''},'Personnage principal enregistré');
  const fa=$('[data-x=add]',host);if(fa)fa.onsubmit=e=>{e.preventDefault();run('linkReroll',{n:fa.n.value.trim(),c:fa.c.value},'Reroll ajouté')};
  const fm=$('[data-x=main]',host);if(fm)fm.onsubmit=e=>{e.preventDefault();run('setMyMain',{n:fm.n.value.trim()},'Lien enregistré')};
}

function memberProfile(root,me){
  const p=me.profile;
  const links=[];
  if(me.user.role==='chef'||(me.leadsEvents||[]).length)links.push(['Chef de guerre','chef.html']);
  root.innerHTML=`<div class="member-page moi-page">
    <section class="card">
      <div class="hellorow"><div class="hello">Salut ${esc(p.n)} ${rankBadge(p.rank)}</div>
        ${memberCounter(me)}</div>
      <div class="facts"><span data-x="cls">Classe : <b class="ci-nm">${ER2.classIcon(p.c,{deco:1})}${esc(CLASSES[p.c]||'—')}</b></span>${memberFact('Groupe',p.team||'pas encore')}${p.leads.length?memberFact('Tu es chef de guerre',p.leads.join(', ')):memberFact('Chef de guerre',p.leader)}</div>
    </section>
    <div data-x="badges"></div>
    <section class="card mchars" data-x="chars"><h2>Mes personnages</h2><p class="hint">Chargement…</p></section>
    <form class="card" id="profile">
      <h2>Mon profil</h2>
      <label class="field"><span>Ma résonance (k)</span><input name="r" maxlength="12" inputmode="decimal" value="${esc(p.r)}"></label>
      <label class="field"><span>Mon tag Discord (nom d'utilisateur)</span><input name="discord" maxlength="40" value="${esc(p.discord)}" placeholder="ex : reaper_42" autocapitalize="off" spellcheck="false"></label>
      <details><summary>Comment trouver mon tag Discord ?</summary>
        <ul><li>Ce n'est <b>pas</b> ton pseudo affiché sur le serveur.</li>
        <li>Ouvre <b>ton profil</b> : sur téléphone, ton avatar en bas à droite ; sur PC, ton avatar en bas à gauche.</li>
        <li>Le tag est la petite ligne sous ton nom : tout en minuscules, sans espace (lettres, chiffres, « . » ou « _ »).</li></ul>
      </details>
      <label class="field"><span>Mon BattleTag (Battle.net)</span><input name="btag" maxlength="40" value="${esc(p.btag)}" placeholder="ex : Reaper#2145" autocapitalize="off" spellcheck="false"></label>
      <details><summary>Comment trouver mon BattleTag ?</summary>
        <ul><li>Dans l'application Battle.net, clique sur ton nom : le BattleTag s'affiche avec un <b>#</b> suivi de chiffres.</li>
        <li>Tu le trouves aussi sur le site de ton compte Battle.net.</li>
        <li>Recopie-le en entier, chiffres compris.</li></ul>
      </details>
      <div class="err" id="profErr"></div>
      <button class="btn main" type="submit">Enregistrer mon profil</button>
    </form>
    <div data-x="alliance"></div>
    <section class="card moi-links"><h2>Mon espace</h2>
      <ul class="plist">${links.map(([l,h])=>`<li><a href="${esc(h)}">${esc(l)}</a></li>`).join('')}
        <li><button type="button" class="danger" data-x="logout">Déconnexion</button></li></ul>
    </section>
  </div>`;
  const chHost=$('[data-x=chars]',root);if(chHost)mbChars(chHost);
  // Séries et badges (lot L13, badges.js) : seulement les siens
  const bd=$('[data-x=badges]',root);
  if(typeof ER2.badgesCard==='function')ER2.badgesCard(bd).catch(e=>{console.warn(e);bd.remove()});else bd.remove();
  $('[data-x=logout]',root).addEventListener('click',()=>ER2.logout());
  // Alliance (lot L7, facultatif) : seulement si les officiers l'ont rendue visible
  const al=$('[data-x=alliance]',root);
  if(me.clan&&me.clan.allianceShow&&typeof ER2.allianceCard==='function'){
    Promise.resolve().then(()=>ER2.allianceCard(al,me)).catch(e=>{console.warn(e);al.remove()});
  }else al.remove();
  $('#profile',root).addEventListener('submit',async e=>{
    e.preventDefault();$('#profErr').textContent='';
    const f=e.target;
    try{
      const j=await api('setProfile',{r:f.r.value,discord:f.discord.value,btag:f.btag.value});
      for(const k in j.saved){f[k].value=j.saved[k];p[k]=j.saved[k]}
      setStatus('✓ Profil enregistré','ok');
    }catch(err){$('#profErr').textContent=err.message}
  });
}

// Page restée ouverte d'un jour sur l'autre (téléphone) : on la recharge pour faire avancer les semaines
document.addEventListener('visibilitychange',()=>{
  const n=new Date(), me=ER2.me;
  if(me&&me.today&&!document.hidden&&ymd(n.getFullYear(),n.getMonth(),n.getDate())>me.today)location.reload();
});

ER2.views.register('ou',{page:'membre',label:'Où aller',short:'Où aller',icon:'diamond',order:10,mobileTab:true,roles:['member'],
  render:(root,ctx)=>memberOu(root,ctx)});
ER2.views.register('evenements',{page:'membre',label:'Événements',short:'Événements',icon:'calendar',order:20,mobileTab:true,roles:['member'],
  render:async(root,ctx)=>{
    crClear();
    if(await mbPendingToken())return;await mbLoadOwn(ctx.me);memberWeeks(root,ctx.me);
    // Chef d'équipe : carte de la dernière GdO au-dessus de « Quand seras-tu là ? »
    const slot=$('[data-x=chefCard]',root);
    // Remplaçants pour les GdO à venir de son équipe (lot L13, subs.js) : au-dessus de la carte du chef
    /* encart « Il manque X joueur(s) pour la GdO » retiré à la demande */
    if(slot)await mbChefCard(slot,ctx.me);
  }});
ER2.views.register('absences',{page:'membre',label:'Absences',short:'Absences',icon:'clock',order:30,mobileTab:true,roles:['member'],
  render:(root,ctx)=>memberAbsences(root,ctx)});
ER2.views.register('moi',{page:'membre',label:'Moi',short:'Moi',icon:'user',order:40,mobileTab:true,roles:['member'],
  render:(root,ctx)=>memberProfile(root,ctx.me)});
