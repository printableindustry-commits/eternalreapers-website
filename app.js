'use strict';
// Eternal Reapers V2.5 — socle commun : API, connexion, registres de vues, routeur et coquille (barre du haut, barre basse, menu Moi).
const CLASSES={T:'Tempête',De:'Démoniste',C:'Croisé',Ne:'Nécromancien',Bk:'Blood Knight',M:'Moine',D:'Druide',Dh:'Demon Hunter',B:'Barbare',S:'Sorcier'};
const JOURS=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
const MOIS=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
// Trois coquilles : index.html (public et membre), chef.html (chef de groupe), officiers.html (mot de passe commun)
const PAGE=/officiers\.html$/.test(location.pathname)?'officiers':/chef\.html$/.test(location.pathname)?'chef':'membre';
// La page officiers a sa propre connexion (mot de passe), distincte du code personnel des membres
const SPACE=PAGE==='officiers'?'officiers':'membre';

const $=(s,r)=>(r||document).querySelector(s);
const $$=(s,r)=>[...(r||document).querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const byName=(a,b)=>a.n.localeCompare(b.n,'fr',{sensitivity:'base',numeric:true});
const ymd=(y,m,d)=>y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
const parts=dt=>dt.split('-').map(Number);
// Clés de date pures (results, notes) : écarte les clés d'événement créé « YYYY-MM-DD#eN » (§4.5), comptées à part
const dateKeys=o=>Object.keys(o||{}).filter(k=>/^\d{4}-\d{2}-\d{2}$/.test(k));
const dayOf=dt=>{const [y,m,d]=parts(dt);return new Date(y,m-1,d).getDay()};
const fmt=(dt,year)=>{const [y,m,d]=parts(dt);return JOURS[dayOf(dt)]+' '+d+' '+MOIS[m-1]+(year?' '+y:'')};
// Étiquette d'encadrement (chef de clan, chef adjoint, officier)
const RANKS={chef_clan:['👑','Chef de clan'],chef_adjoint:['⚔️','Chef adjoint'],officier:['🛡️','Officier']};
const rankBadge=r=>RANKS[r]?`<span class="rank-badge ${r}">${RANKS[r][0]} ${RANKS[r][1]}</span>`:'';
const classOpts=sel=>Object.entries(CLASSES).map(([k,v])=>`<option value="${k}"${k===sel?' selected':''}>${v}</option>`).join('');

// Éléments communs créés une fois (les coquilles ne contiennent que #top, #view et #bottom)
(()=>{
  if(!$('#status')){const s=document.createElement('div');s.id='status';s.setAttribute('role','status');document.body.appendChild(s)}
  if(!$('#dlg')){const d=document.createElement('dialog');d.id='dlg';document.body.appendChild(d)}
})();

let statusTimer;
function setStatus(text,kind){
  const el=$('#status');el.textContent=text;
  el.style.color=kind==='ok'?'var(--ok)':kind==='err'?'var(--no)':'var(--text)';
  clearTimeout(statusTimer);
  if(text)statusTimer=setTimeout(()=>el.textContent='',kind==='err'?6000:2500);
}

async function api(action,data,opts){
  let r;
  try{
    r=await fetch('api.php',Object.assign({method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-ER2':'1','X-ER2-Space':SPACE},
      body:JSON.stringify(Object.assign({action},data||{}))},opts||{}));
  }catch(e){throw new Error('Connexion impossible, réessaie.')}
  const j=await r.json().catch(()=>null);
  const rv=(r.headers.get('X-ER2-Rev')||'').split(' ');
  if(rv[1]&&window.ER2&&ER2.live&&ER2.live.rev===rv[0])ER2.live.rev=rv[1];   // ma propre action : pas de « mis à jour par quelqu'un d'autre »
  if(!r.ok||!j){
    if(r.status===401&&!['login','loginPassword','me','publicInfo'].includes(action))location.reload(); // session coupée : retour à la connexion
    const err=new Error((j&&j.error)||'Erreur du serveur');err.status=r.status;throw err;
  }
  return j;
}
/** Enregistrement avec retour visuel. Renvoie null en cas d'échec. */
async function save(action,data,opts){
  setStatus('Enregistrement…');
  try{const j=await api(action,data,opts);setStatus('✓ Enregistré','ok');return j}
  catch(e){setStatus('⚠ '+e.message,'err');return null}
}

async function copyText(text,label){
  try{await navigator.clipboard.writeText(text);setStatus('✓ '+(label||'Copié'),'ok')}
  catch(e){
    const d=document.createElement('dialog');
    d.innerHTML='<h2>Copie ce texte</h2><textarea rows="8" style="width:100%"></textarea><div class="actions"><button class="btn">Fermer</button></div>';
    document.body.appendChild(d);$('textarea',d).value=text;$('button',d).onclick=()=>d.remove();d.showModal();$('textarea',d).select();
  }
}

/** « Bonjour <pseudo> » à l'écran après une connexion réussie, puis rechargement (la coquille ouvre l'espace). */
function showHello(el,n,then){
  el.innerHTML=`<div class="card lid-hello" role="status"><h2>Bonjour ${esc(n||'')}</h2><p class="hint">Ouverture de ton espace…</p></div>`;
  setTimeout(then||(()=>location.reload()),n?900:0);
}
/** Formulaire de connexion existant : pseudo et mot de passe (membre, chef), ou mot de passe commun (officiers). */
function showLogin(message){
  // Une seule page de connexion pour tout le site (connexion.html) : elle route ensuite selon les droits (membre, chef, officiers)
  try{if(message)sessionStorage.setItem('er2.cxmsg',String(message).slice(0,200))}catch(e){}
  const to=PAGE==='officiers'?'officiers':PAGE==='chef'?'chef':'';
  const h=/^#\/[\w\/?=&.%-]{0,100}$/.test(location.hash)&&to?'&r='+encodeURIComponent(location.hash):'';
  location.replace('connexion.html'+(to?'?to='+to+h:''));
}

/* =====================================================================
   Registres (vues, sous-vues, sections de Paramètres) et routeur
   ===================================================================== */
const ER2=window.ER2={
  // Clés reconnues dans avail[id][date] et presence[id][date] : tout autre champ (t, ts…) est ignoré par les lecteurs
  slotKeys:/^(g|r|p|v|e\d+)$/,
  page:PAGE,
  me:null,ctx:null,
  route:{view:'',sub:'',param:'',query:{},hash:''}
};
/** Ne garde que les clés de réponse / présence d'une case de date. */
ER2.slots=cell=>{const o={};for(const k in cell||{})if(ER2.slotKeys.test(k))o[k]=cell[k];return o};

/**
 * Registre générique. Une définition { fallback:true } (vue « Bientôt » ou montage par défaut du socle)
 * ne remplace jamais une définition réelle, quel que soit l'ordre de chargement des scripts.
 */
/**
 * Éléments masqués sans supprimer leur code : 'view:<id>' (onglet et sa route), 'sub:<vue>:<id>' (sous-onglet d'une vue)
 * ou 'settings:<id>' (section de Paramètres).
 * Lu à l'affichage (ordre de chargement des scripts sans importance) ; retirer une entrée suffit pour réafficher.
 */
/** GdO en 25 contre 25 : batailles et issue de la guerre (miroir de er2_round). null si aucun résultat de bataille à cette date. */
ER2.round=(data,date)=>{
  const r=((data.results||{})[date])||{}, list=['8','4','2','1'].map(b=>({b,r:(r['B'+b]||{}).r||''}));
  const won=list.filter(x=>x.r==='gagne').length, lost=list.filter(x=>x.r==='perdu').length;
  if(!won&&!lost)return null;
  const n=(((data.notes||{})[date])||{}).round;
  return {list,won,lost,state:won>2?'gagne':lost>2?'perdu':won===2&&lost===2?(n==='gagne'||n==='perdu'?n:'egalite'):''};
};
ER2.ROUND={gagne:'Guerre gagnée',perdu:'Guerre perdue',egalite:'Égalité, à départager',"":'Guerre en cours'};
/** Places d'une équipe : 8, et une de plus si elle compte le chef de bataille (25e joueur : 3 × 8 + 1). */
ER2.teamSize=(data,t)=>8+((data.battles||[]).some(b=>{const m=b.leader&&(data.members||[]).find(x=>x.id===b.leader);return m&&m.a&&m.team===t})?1:0);
ER2.hidden=new Set();
function makeRegistry(kind){
  const map=new Map();
  const shown=id=>!(kind&&ER2.hidden.has(kind+':'+id));
  return {
    register(id,def){
      def=Object.assign({id},def);
      const cur=map.get(id);
      if(def.fallback&&cur&&!cur.fallback)return cur;
      map.set(id,def);return def;
    },
    get:id=>shown(id)?map.get(id):undefined,
    has:id=>map.has(id)&&shown(id),
    list:()=>[...map.values()].filter(d=>shown(d.id)).sort((a,b)=>(a.order??500)-(b.order??500)),
    remove:id=>map.delete(id)
  };
}
/** ER2.views.register(id, {page, label, short, icon, order, mobileTab, tab, more, roles, href, wide, render(root, ctx)}) */
ER2.views=makeRegistry('view');
ER2.views.forPage=(page,roles)=>ER2.views.list().filter(v=>(v.page||'membre')===page&&(!v.roles||!roles||v.roles.some(r=>roles.includes(r))));
/** ER2.subs.register(viewId, subId, {label, short, order, soon, wide, render(root, ctx)}) — segments data-sub. */
ER2.subs=(()=>{
  const by=new Map();
  const reg=v=>{if(!by.has(v))by.set(v,makeRegistry('sub:'+v));return by.get(v)}; // masquage : ER2.hidden.add('sub:<vue>:<id>')
  return {
    register:(view,id,def)=>reg(view).register(id,def),
    get:(view,id)=>by.has(view)?by.get(view).get(id):undefined,
    list:view=>by.has(view)?by.get(view).list():[]
  };
})();
/** ER2.settingsSections.register(id, {order, title, wide, render(root, ctx), dirty?():bool, save?():Promise}) */
ER2.settingsSections=makeRegistry('settings');

/** Vue « Bientôt » pour un lot pas encore livré. */
ER2.soon=(root,title,text)=>ui.soon(root,title,text);

/** Analyse du fragment : #/vue/param?x=1 */
function parseHash(h){
  h=(h||'').replace(/^#\/?/,'');
  const [path,qs]=h.split('?');
  const seg=path.split('/').filter(Boolean).map(s=>{try{return decodeURIComponent(s)}catch(e){return s}});
  const query={};
  if(qs)new URLSearchParams(qs).forEach((v,k)=>query[k]=v);
  return {view:seg[0]||'',param:seg.slice(1).join('/'),sub:'',query,hash:'#/'+path+(qs?'?'+qs:'')};
}
ER2.go=path=>{const h='#/'+String(path||'').replace(/^#?\/?/,'');if(location.hash===h)ER2.render({nav:true});else location.hash=h};

/* =====================================================================
   Coquille
   ===================================================================== */
const ROLE_BADGE={chef_clan:'Chef',chef_adjoint:'Chef adjoint',officier:'Officier'};
const DEFAULT_VIEW={membre:'evenements',chef:'groupe',officiers:'stats'}; // officiers : arrivée sur Statistiques (choix du propriétaire, prime sur la maquette)
let shell=null, renderSeq=0;

function rolesOf(me){
  if(!me)return ['guest'];
  if(me.user.role==='admin')return ['officer'];
  const r=['member'];
  if(me.user.role==='chef')r.push('chief');
  if((me.leadsEvents||[]).length)r.push('lead');
  return r;
}
function visibleViews(){return ER2.views.forPage(PAGE,shell.roles)}

/** Barre du haut et barre basse, recalculées à chaque navigation (onglet actif). */
function drawChrome(){
  const me=ER2.me, r=ER2.route, views=visibleViews();
  const officer=PAGE==='officiers'&&me;
  // Pastille de nombre (ex. remontées des chefs non lues) : ER2.navCount(id), fournie par les vues qui en ont besoin
  const cnt=id=>{try{return ER2.navCount?(+ER2.navCount(id)||0):0}catch(e){return 0}};
  const tabs=views.filter(v=>v.tab!==false&&!v.mobileOnly).map(v=>({id:v.href?'':v.id,label:v.label,href:v.href||'#/'+v.id,on:!v.href&&v.id===r.view,link:!!v.href,count:v.href?0:cnt(v.id)}));
  // Passage d'un espace à l'autre : bandeau de raccourcis Membre · Chef de guerre · Officier sous l'en-tête (spaces.js)
  let badge=null,user=null,extra=[],back=null;
  const gi=(!me&&ER2.guestInfo&&ER2.guestInfo.clan)||null;
  const clan=(me&&me.clan&&me.clan.name)||(gi&&gi.name)||'Eternal Reapers';
  let text='';
  if(!me){
    if(PAGE==='membre'){
      if(r.view==='code'){extra.push(`<a class="tback" href="#/">Retour à la page du clan</a>`);back={href:'#/',label:'Retour'}}
      else{
        // Page publique : « Alliance {nom} » (desktop) si le nom est renseigné et la page publique ouverte (§2.2)
        if(gi&&gi.alliance&&gi.page!==false)text='Alliance '+gi.alliance;
        extra.push(`<a class="btn small" href="#/code" data-x="haveCode">J'ai un code</a>`);
      }
    }
  }else if(officer){
    const id=me.identity||{rank:'officier',name:'Officiers'};
    badge={text:id.root?'Root':(ROLE_BADGE[id.rank]||'Officier')};
    user={name:id.name||'Officiers',onClick:openMeMenu};
  }else{
    const p=me.profile||{};
    // Sur chef.html, un chef de partie à la volée (sans équipe permanente) porte aussi le badge « Chef de guerre »
    const chief=me.user.role==='chef'||(PAGE==='chef'&&shell.roles.includes('lead'));
    badge={text:me.sys?'Consultation':(ROLE_BADGE[p.rank]||(chief?'Chef de guerre':'Membre')),desktopOnly:true};
    user={name:me.user.n||p.n||'Moi',onClick:openMeMenu};
  }
  $('#top').replaceChildren(ui.topbar({home:'#/',name:clan,text,textCls:'pub-ally',tabs:me?tabs:[],badge,user,extra,back}),...(typeof ER2Spaces==='object'?[ER2Spaces.bar(PAGE)]:[]));
  const mob=me?views.filter(v=>v.mobileTab).sort((a,b)=>(a.mobileOrder??a.order??500)-(b.mobileOrder??b.order??500)):[];
  document.body.classList.toggle('has-bottom',mob.length>0);
  document.body.classList.toggle('officer',!!officer);
  $('#bottom').replaceChildren(...(mob.length?[ui.bottomNav(mob.map(v=>({id:v.id,label:v.short||v.label,href:v.href||'#/'+v.id,icon:v.icon,on:!v.href&&v.id===r.view,count:v.href?0:cnt(v.id)})))]:[]));
}

/** Menu Moi : profil, compteur, liens d'espace, déconnexion. */
function openMeMenu(){
  const me=ER2.me;if(!me)return;
  ui.userMenu(m=>{
    const officer=me.user.role==='admin', items=[];
    if(officer){
      const id=me.identity||{};
      m.insertAdjacentHTML('beforeend',`<div class="uhead"><b>${esc(id.name||'Officiers')}</b>${ui.badge(id.root?'Root':(ROLE_BADGE[id.rank]||'Officier'),'gold')}</div>`);
    }else{
      const p=me.profile||{}, c=me.count||{gdo:0,rite:0,other:0}, n=c.gdo+c.rite+(c.other||0);
      m.insertAdjacentHTML('beforeend',`<div class="uhead"><b>${esc(p.n||me.user.n)}</b><small>${n} présence${n>1?'s':''} · GDO ${c.gdo} · Rite ${c.rite}${c.other?' · Autres '+c.other:''}</small></div>`);
      const home=PAGE==='membre'?'':'index.html';
      // Sur la page membre, les onglets (en-tête ou barre basse) mènent déjà à Où aller, Événements et Absences : pas de doublon ici
      if(PAGE!=='membre')items.push(['Où aller',home+'#/ou'],['Événements',home+'#/evenements'],['Absences',home+'#/absences']);
      items.push(['Mon profil',home+'#/moi']);
      if(PAGE==='chef'){if(shell&&shell.roles.includes('chief'))items.push(['Guerres','#/guerres'])}
      else if(me.user.role==='chef'||(me.leadsEvents||[]).length)items.push(['Chef de guerre','chef.html']);
    }
    // Guide de l'espace ouvert (wiki avec captures)
    items.push(['Aide (guide)','wiki/guide-'+(PAGE==='membre'?'membre':PAGE==='chef'?'chef':'officiers')+'.html']);
    m.insertAdjacentHTML('beforeend',items.map(([l,h])=>`<a href="${esc(h)}" role="menuitem">${esc(l)}</a>`).join(''));
    // Mot de passe personnel : le choisir (s'il manque) ou le changer ; la carte s'ouvre en haut de la page
    if(!officer&&me.loginId){
      m.insertAdjacentHTML('beforeend',`<button type="button" class="mi" data-x="lid" role="menuitem">${me.loginId.set?'Changer mon mot de passe':'Choisir mon mot de passe'}</button>`);
      $('[data-x=lid]',m).onclick=()=>{ui.closeMenu();lidState.force=!!me.loginId.set;lidState.later=false;mountLidCard($('#view'),true)};
    }
    m.insertAdjacentHTML('beforeend','<button type="button" class="mi danger" id="logout" role="menuitem">Déconnexion</button>');
    $('#logout',m).onclick=ER2.logout;
  });
}
ER2.openMeMenu=openMeMenu;

/* =====================================================================
   Mot de passe personnel : carte « Choisis ton mot de passe » en haut des pages membre et chef.
   Jamais bloquante : « Plus tard » la referme jusqu'au prochain chargement de la page.
   ===================================================================== */
const lidState={later:false,force:false};
const lidNorm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
/** Monte (ou remonte) la carte au début de #view si la personne n'a pas encore de mot de passe, ou si elle a demandé à le changer. */
function mountLidCard(view,focus){
  const me=ER2.me;
  if(PAGE==='officiers'||!me||me.user.role==='admin'||!me.loginId||!view)return;
  $$('.lid-card',view).forEach(x=>x.remove());
  const change=lidState.force&&me.loginId.set;
  if(!change&&(me.loginId.set||lidState.later))return;
  const pseudo=(me.profile&&me.profile.n)||me.user.n||'';
  const c=document.createElement('section');
  c.className='card lid-card';c.setAttribute('aria-labelledby','lidT');
  c.innerHTML=`<h2 class="lid-t" id="lidT">${change?'Changer ton mot de passe':'Choisis ton mot de passe'}</h2>
    <p class="lid-sub">${change?'Ton nouveau mot de passe remplace l\'ancien. Tes autres appareils seront déconnectés.'
      :'Tu es entré avec un code d\'activation. Choisis ton mot de passe : tu te reconnecteras avec ton pseudo et lui, et le code ne marchera plus.'}</p>
    <ul class="lid-rules">
      <li>8 à 40 caractères, dont au moins 8 lettres ou chiffres, avec au moins une lettre et un chiffre</li>
      <li>pas d'espace au début ni à la fin</li>
      <li>différent de ton pseudo${pseudo?' ('+esc(pseudo)+')':''} et sans le contenir</li>
      <li>pas un mot trop courant (« diablo2026 », « azerty123 »…)</li>
      <li>secret : personne ne le voit, pas même les officiers. Note-le bien</li>
    </ul>
    <form class="lid-form" novalidate>
      <input type="text" name="username" value="${esc(pseudo)}" autocomplete="username" readonly hidden>
      <div class="lid-fields">
        <label class="field"><span>Ton mot de passe</span><input type="password" name="id" maxlength="40" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <label class="field"><span>Confirme ton mot de passe</span><input type="password" name="id2" maxlength="40" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      </div>
      <div class="err" role="alert"></div>
      <div class="lid-act"><button class="btn main" type="submit">Enregistrer mon mot de passe</button><button class="btn" type="button" data-a="later">${change?'Annuler':'Plus tard'}</button></div>
    </form>`;
  view.prepend(c);
  const f=$('form',c), err=$('.err',c), btn=$('button[type=submit]',c);
  $('[data-a=later]',c).onclick=()=>{lidState.later=true;lidState.force=false;c.remove()};
  f.addEventListener('input',()=>{err.textContent=''});
  f.addEventListener('submit',async e=>{
    e.preventDefault();
    const v=f.id.value, n=lidNorm(v), p=lidNorm(pseudo), len=[...v].length;
    const bad=v!==v.trim()?'Pas d\'espace au début ni à la fin du mot de passe.'
      :len<8||len>40?'Le mot de passe doit faire de 8 à 40 caractères.'
      :n.length<8?'Le mot de passe doit contenir au moins 8 lettres ou chiffres.'
      :!/\p{L}/u.test(n)||!/\p{N}/u.test(n)?'Le mot de passe doit contenir au moins une lettre et un chiffre.'
      :p&&n.includes(p)?'Le mot de passe ne doit pas contenir ton pseudo.'
      :v!==f.id2.value?'Les deux saisies ne sont pas identiques.':'';
    if(bad){err.textContent=bad;return}
    btn.disabled=true;
    try{
      const j=await api('setLoginId',{id:v});
      me.loginId=(j&&j.loginId)||{set:true,since:''};
      lidState.force=false;
      c.innerHTML=`<h2 class="lid-t">Mot de passe enregistré</h2><p class="lid-sub">À ta prochaine connexion, entre ton pseudo${pseudo?' (<b>'+esc(pseudo)+'</b>)':''} et ce mot de passe. Tes autres appareils ont été déconnectés.</p>
        <div class="lid-act"><button class="btn" type="button" data-a="ok">Compris</button></div>`;
      $('[data-a=ok]',c).onclick=()=>c.remove();
      c.scrollIntoView({block:'nearest'});
    }catch(x){err.textContent=x.message;btn.disabled=false}
  });
  if(focus){c.scrollIntoView({block:'start',behavior:'smooth'});f.id.focus({preventScroll:true})}
}
ER2.mountLidCard=mountLidCard;
/** Redessine la barre du haut (après le chargement de publicInfo, par exemple). */
ER2.drawChrome=()=>{if(shell)drawChrome()};
ER2.logout=async()=>{ui.closeMenu();if(!(await ER2.canLeave()))return;try{await api('logout')}catch(e){}location.href=PAGE==='officiers'?'officiers.html':'index.html'};

/** Affiche la route courante (vue, puis sous-vue). opts.nav : vraie navigation (les données sont relues avant l'affichage). */
ER2.render=async function(opts){
  if(!shell)return;
  const seq=++renderSeq, me=ER2.me;
  const r=parseHash(location.hash);
  const views=visibleViews().filter(v=>!v.href);
  let v=views.find(x=>x.id===r.view);
  if(!v){
    const def=me?(shell.defaultView||DEFAULT_VIEW[PAGE]):views[0]&&views[0].id;
    v=views.find(x=>x.id===def)||views[0];
    if(!v){shell.empty&&shell.empty();return}
    // Invité sur « #/ » : la page publique garde l'adresse #/ (§2.2) ; sinon le fragment est réécrit
    const keep=!me&&v.id==='public'&&!r.view;
    r.view=v.id;r.param='';r.hash=keep?'#/':'#/'+v.id;
    if(!keep)history.replaceState(null,'',location.pathname+location.search+'#/'+v.id);
  }
  const subs=ER2.subs.list(v.id).filter(s=>!s.roles||s.roles.some(x=>shell.roles.includes(x)));
  if(subs.length){
    const want=r.param.split('/')[0];
    let s=subs.find(x=>x.id===want);
    if(!s){
      s=subs.find(x=>x.default)||subs.find(x=>!x.soon&&!x.fallbackSoon)||subs[0]; // default:true = sous-vue d'arrivée
      // Sous-vue d'arrivée déclarée : l'adresse la montre (#/stats → #/stats/detail), sans entrée d'historique en plus
      if(s.default&&!want){
        r.param=s.id;r.hash='#/'+v.id+'/'+s.id;
        history.replaceState(null,'',location.pathname+location.search+r.hash);
      }
    }
    r.sub=s.id;
  }
  ER2.route=r;
  drawChrome();
  if(shell.before&&shell.rendered&&opts&&opts.nav){if(!opts.live)$('#view').inert=true;try{await shell.before(r)}catch(e){setStatus('⚠ '+e.message,'err')}if(seq===renderSeq)drawChrome()}
  if(seq!==renderSeq||(opts&&opts.live&&liveBusy()))return;
  shell.rendered=true;
  const view=$('#view'), root=document.createElement('div');
  root.className='vroot v-'+v.id;
  view.className=(v.wide||(subs.length&&ER2.subs.get(v.id,r.sub).wide))?'wide':'';
  view.replaceChildren(root);view.inert=false;
  try{
    if(subs.length){
      const s=ER2.subs.get(v.id,r.sub);
      const head=document.createElement('div');head.className='vbar';
      head.innerHTML=`<div class="vtitle"><h1 class="vt">${esc(v.title||v.label)}</h1></div>`;
      // Nombre éventuel (ex. remontées non lues) accolé au libellé du sous-onglet
      const sc=id=>{try{return ER2.navCount?(+ER2.navCount(v.id+'/'+id)||0):0}catch(e){return 0}};
      if(subs.length>1)head.appendChild(ui.seg(subs.map(x=>{const n=sc(x.id);return {id:x.id,label:x.label+(n?` (${n})`:''),short:(x.short||x.label)+(n?` (${n})`:''),href:'#/'+v.id+'/'+x.id}}),s.id,{label:v.label}));
      // Sous-onglet avec une action en attente (ex. remontées non lues) : il clignote pour attirer l'œil
      subs.forEach(x=>{if(sc(x.id)>0){const b=head.querySelector(`.seg [data-sub="${CSS.escape(x.id)}"]`);if(b)b.classList.add('nav-alert')}});
      // Barre de sous-onglets qui défile (mobile) : l'onglet actif est ramené dans la zone visible (sans faire défiler la page),
      // et un fondu à droite (.seg-more) signale qu'il reste des onglets tant que la fin n'est pas atteinte
      const sg=head.querySelector('.seg');
      if(sg){
        const more=()=>sg.classList.toggle('seg-more',sg.scrollWidth>sg.clientWidth+2&&sg.scrollLeft+sg.clientWidth<sg.scrollWidth-2);
        sg.addEventListener('scroll',more,{passive:true});
        requestAnimationFrame(()=>{
          const son=sg.querySelector('.on');
          if(son&&sg.scrollWidth>sg.clientWidth)sg.scrollLeft+=son.getBoundingClientRect().left-sg.getBoundingClientRect().left-(sg.clientWidth-son.offsetWidth)/2;
          more();
        });
      }
      const body=document.createElement('div');body.className='vsub vs-'+s.id;
      root.append(head,body);
      shell.ctx.head=head;
      await s.render(body,shell.ctx);
    }else{
      shell.ctx.head=null;
      await v.render(root,shell.ctx);
    }
  }catch(e){
    console.warn(e);
    root.insertAdjacentHTML('beforeend',`<div class="card err">${esc(e.message||'Erreur d\'affichage')}</div>`);
  }
  if(seq!==renderSeq)return;
  // Pas encore de mot de passe choisi : carte en haut de la page (membre et chef)
  try{mountLidCard(view)}catch(e){console.warn(e)}
  ER2.renders=(ER2.renders||0)+1;
  document.dispatchEvent(new CustomEvent('er2:render',{detail:r}));
  // Téléphone : un tableau qui défile horizontalement montre un fondu à droite tant qu'il reste des colonnes à voir
  ER2.tblMore();
};
/** Recalcule ce fondu ; à rappeler par une vue qui remplit son tableau après l'affichage (ex. Guerres). */
ER2.tblMore=()=>requestAnimationFrame(()=>$$('#view .tblwrap').forEach(w=>{
  const more=()=>w.classList.toggle('tbl-more',w.scrollWidth>w.clientWidth+2&&w.scrollLeft+w.clientWidth<w.scrollWidth-2);
  if(!w.dataset.more){w.dataset.more='1';w.addEventListener('scroll',more,{passive:true})}
  more();
}));

/* ---------- Saisies non enregistrées ----------
 * Un écran qui garde une saisie avant « Enregistrer » la déclare une seule fois :
 *   ER2.guards.push({dirty():bool, drop(), save?():Promise<bool>})
 * dirty : il reste des modifications ; drop : les oublier ; save : les envoyer (false ou exception = échec, on reste sur la page).
 * La question est posée avant tout changement d'adresse dans la page (onglet, lien, bouton Retour), avant une déconnexion, et le
 * navigateur la pose lui-même avant de charger une autre page. L'actualisation automatique attend aussi la fin de la saisie. */
ER2.guards=[];
const sends=new Set();
ER2.sending=p=>{const end=()=>sends.delete(p);sends.add(p);p.then(end,end);return p};
const unsaved=()=>ER2.guards.filter(g=>{try{return !!g.dirty()}catch(e){return false}});
/** true si on peut quitter l'écran (rien en attente, enregistré, ou abandon choisi). Une seule question à la fois. */
let asking=null;
ER2.canLeave=()=>asking||(asking=askLeave().finally(()=>{asking=null}));
async function askLeave(){
  while(sends.size)await Promise.allSettled([...sends]);
  const l=unsaved();
  if(!l.length)return true;
  const can=l.every(g=>g.save);
  const v=await ui.sheet({title:'Modifications non enregistrées',html:'<p>Que veux-tu faire avant de quitter cet écran ?</p>',
    actions:[{label:'Rester ici',value:'stay'},{label:'Continuer sans enregistrer',value:'drop'}].concat(can?[{label:'Enregistrer et continuer',value:'save',kind:'main'}]:[])}).done;
  if(v==='drop'){l.forEach(g=>g.drop());return true}
  if(v!=='save')return false;
  const view=$('#view');view.inert=true;
  try{for(const g of l)if((await g.save())===false)return false}
  catch(e){ui.toast(e.message||'Enregistrement impossible','err');return false}
  finally{view.inert=false}
  return true;
}
const histPos=()=>window.navigation&&navigation.currentEntry?navigation.currentEntry.index:-1;
let shownHash='', shownPos=-1, undo=false, leaving=false;   // adresse de l'écran affiché ; question en cours
document.addEventListener('er2:render',()=>{shownHash=location.hash;shownPos=histPos()});
async function onNav(){
  if(undo){undo=false;if(location.hash===shownHash)return}
  if(leaving)return;               // deuxième changement pendant la question : la réponse en cours décide
  if(unsaved().length){
    leaving=true;
    let ok=false;
    try{ok=await ER2.canLeave()}finally{leaving=false}
    // On reste : l'écran n'a pas bougé, seule l'adresse est remise
    if(!ok){
      const d=shownPos<0?0:shownPos-histPos();
      if(d&&location.hash!==shownHash){undo=true;return history.go(d)}
      return history.replaceState(history.state,'',location.pathname+location.search+shownHash);
    }
  }
  return ER2.render({nav:true});
}
addEventListener('beforeunload',e=>{if(unsaved().length){e.preventDefault();e.returnValue=''}});

/**
 * Démarre la coquille de la page.
 * opts : {ctx(me) → contexte passé aux vues, before(route) → appelé avant chaque nouvel affichage (rechargement des données)}
 */
ER2.start=async function(opts){
  if(ER2.started)return;ER2.started=true;
  opts=opts||{};
  // Lien d'événement (#e=) ou d'invitation (#c=) collé dans un onglet déjà ouvert : seul le fragment change,
  // la page ne se recharge pas. On recharge pour passer par le traitement de démarrage ci-dessous.
  addEventListener('hashchange',e=>{
    if(location.hash.startsWith('#e=')||location.hash.startsWith('#c=')){e.stopImmediatePropagation();location.reload()}
  });
  $('#view').innerHTML='<div class="skel-page" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';
  // Lien d'invitation : le code est après le « # », il n'est donc jamais envoyé dans les journaux du serveur
  let linkError='', hello='';
  if(SPACE==='officiers'&&location.hash.startsWith('#c=')){location.replace('connexion.html?to=officiers'+location.hash);return}
  if(SPACE==='membre'&&location.hash.startsWith('#c=')){
    let code=location.hash.slice(3);try{code=decodeURIComponent(code)}catch(e){}
    history.replaceState(null,'',location.pathname);
    try{const j=await api('login',{code});hello=j&&j.n?String(j.n).slice(0,40):''}catch(e){linkError=e.message}
    // « Bonjour <pseudo> » après le premier affichage de l'espace
    if(hello)document.addEventListener('er2:render',()=>{ui.toast('Bonjour '+hello)},{once:true});
  }else if(location.hash.startsWith('#e=')){
    // Lien d'événement : gardé le temps de la connexion
    try{sessionStorage.setItem('er2.e',location.hash.slice(3))}catch(e){}
    history.replaceState(null,'',location.pathname+'#/');
  }
  let me=null;
  try{me=await api('me')}
  catch(e){
    if(e.status!==401){$('#view').innerHTML=`<div class="narrow"><div class="card err">${esc(e.message)}</div></div>`;drawGuestBar();return}
  }
  ER2.me=me;
  // Section Sécurité des Paramètres : seulement pour une session root (le serveur refuse aussi les autres)
  if(me&&me.identity&&me.identity.root)ER2.hidden.delete('settings:security');else ER2.hidden.add('settings:security');
  shell={roles:rolesOf(me),rendered:false};
  if(!me){
    // Invité : vues publiques (lot L1) si elles existent, sinon le formulaire de connexion existant
    shell.ctx=ER2.ctx={me:null,linkError};
    if(PAGE!=='membre'||!ER2.views.forPage(PAGE,shell.roles).some(v=>!v.fallback)){
      // Sans lot L1 : formulaire de connexion existant, sur toutes les routes invitées (#/, #/code)
      const guest=msg=>{ER2.route=parseHash(location.hash);drawGuestBar();showLogin(msg);ER2.renders=(ER2.renders||0)+1};
      addEventListener('hashchange',()=>guest(''));
      return guest(linkError);
    }
    addEventListener('hashchange',onNav);
    return ER2.render();
  }
  if(PAGE==='chef'&&!shell.roles.includes('chief')&&!shell.roles.includes('lead')){
    drawGuestBar();
    $('#view').innerHTML='<div class="narrow"><div class="card">Cette page est réservée aux chefs de guerre. <a href="index.html">Retour à mes disponibilités</a></div></div>';return;
  }
  if(PAGE==='officiers'&&me.user.role!=='admin'){drawGuestBar();return showLogin()}
  shell.ctx=ER2.ctx=opts.ctx?await opts.ctx(me):{me};
  shell.before=opts.before||null;
  addEventListener('hashchange',onNav);
  await ER2.render();
};
/* ---------- Actualisation automatique ----------
 * Sur les écrans où plusieurs personnes saisissent en même temps (tableau de présence du chef, « GdO par équipe » et
 * « Historique » des officiers), la page demande toutes les 25 s si les données ont changé et se met à jour toute seule,
 * sauf si une saisie est en cours (modifications non enregistrées, fenêtre ouverte, champ actif). Onglet masqué : rien. */
const LIVE_ROUTES={chef:['groupe'],officiers:['stats/gdo','stats/activity']};
const LIVE_MS=25000;
ER2.live={rev:null};
ER2.dirtyFns=[];   // fonctions renvoyant true si l'écran a des modifications non enregistrées
const liveHere=()=>{const r=ER2.route||{}, k=(r.view||'')+'/'+(r.sub||r.param||'');return !!ER2.me&&(LIVE_ROUTES[PAGE]||[]).some(x=>x===k||x===r.view)};
const liveBusy=()=>{
  if(document.querySelector('dialog[open]'))return true;
  if(document.querySelector('#view .ocr-list, #view .gadd[open]'))return true;
  const a=document.activeElement, v=$('#view');
  if(a&&v&&v.contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return true;
  if($$('#view .grenfort textarea').some(t=>t.value.trim()))return true;
  return unsaved().length>0||ER2.dirtyFns.some(f=>{try{return !!f()}catch(e){return false}});
};
async function liveBase(){if(!liveHere())return;try{ER2.live.rev=(await api('pulse')).rev}catch(e){}}
async function livePulse(){
  if(document.hidden||!shell||!shell.rendered||!liveHere()||$('#view').inert)return;
  let j;try{j=await api('pulse')}catch(e){return}
  if(ER2.live.rev===null){ER2.live.rev=j.rev;return}
  if(j.rev===ER2.live.rev||liveBusy())return;
  const y=scrollY, n=ER2.renders;
  await ER2.render({nav:true,live:true});if(ER2.renders===n)return;          // relit les données ; la ligne de base est reprise à la fin de l'affichage
  scrollTo(0,y);
  ui.toast('Mis à jour : des modifications ont été faites par quelqu\'un d\'autre');
}
setInterval(livePulse,LIVE_MS);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(livePulse,300)});
document.addEventListener('er2:render',()=>{liveBase()});

/* ---------- Appli installée : jamais à réinstaller, et fermée dès que la personne quitte le clan ----------
 * Au retour sur l'appli (et toutes les 5 min à l'écran) : 1. session coupée côté serveur (membre retiré, nouveau code) → api()
 * recharge la page, qui repasse en invité ; 2. des fichiers plus récents sont en ligne (?v= de la page) → la page se recharge,
 * jamais pendant une saisie, et une seule fois par version. */
let verAt=0;
async function appCheck(){
  if(document.hidden||!shell||!shell.rendered)return;
  if(ER2.me)try{await api('pulse')}catch(e){if(e.status===401)return}
  if(Date.now()-verAt<60000||liveBusy())return;
  verAt=Date.now();
  try{
    const r=await fetch(location.pathname,{cache:'no-store'});if(!r.ok)return;
    const html=await r.text(), have=new Set($$('script[src],link[href]').map(x=>x.getAttribute('src')||x.getAttribute('href')));
    const neuf=[...html.matchAll(/(?:src|href)="([^"]+\?v=[^"]+)"/g)].map(m=>m[1]).filter(u=>!have.has(u)).join(' ');
    if(!neuf||liveBusy()||sessionStorage.getItem('er2.maj')===neuf)return;
    sessionStorage.setItem('er2.maj',neuf);location.reload();
  }catch(e){}                                            // hors ligne : on réessaiera
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(appCheck,300)});
addEventListener('pageshow',e=>{if(e.persisted)appCheck()});
setInterval(appCheck,300000);

/** Barre du haut sans onglets (invité, erreur, page refusée). */
function drawGuestBar(){
  const me=ER2.me, extra=[];
  let back=null;
  if(!me&&PAGE==='membre'){
    if(ER2.route.view==='code'){extra.push('<a class="tback" href="#/">Retour à la page du clan</a>');back={href:'#/',label:'Retour'}}
    else extra.push(`<a class="btn small" href="#/code" data-x="haveCode">J'ai un code</a>`);
  }
  $('#top').replaceChildren(ui.topbar({name:(me&&me.clan&&me.clan.name)||(ER2.guestInfo&&ER2.guestInfo.clan&&ER2.guestInfo.clan.name)||'Eternal Reapers',tabs:[],extra,back}));
  document.body.classList.remove('has-bottom');
}

/* =====================================================================
   Vues par défaut des pages membre et chef (remplacées par les lots)
   ===================================================================== */
const SOON=(title,text)=>(root)=>ui.soon(root,title,text);
// Membre (index.html)
ER2.views.register('ou',{fallback:true,page:'membre',label:'Où aller',short:'Où aller',icon:'diamond',order:10,mobileTab:true,tab:false,roles:['member'],
  render(root){
    ui.soon(root,'Où aller ?','Ton prochain événement, ton placement et ton chef de groupe s\'afficheront ici.');
    root.insertAdjacentHTML('beforeend','<p class="hint" style="text-align:center"><a href="#/evenements">Donner mes disponibilités</a> · <a href="#/moi">Mon profil</a></p>');
  }});
ER2.views.register('evenements',{fallback:true,page:'membre',label:'Événements',short:'Événements',icon:'calendar',order:20,mobileTab:true,tab:false,roles:['member'],render:SOON('Événements')});
ER2.views.register('absences',{fallback:true,page:'membre',label:'Absences',short:'Absences',icon:'clock',order:30,mobileTab:true,tab:false,roles:['member'],
  render:SOON('Mes absences','Tu pourras bientôt déclarer tes absences à l\'avance.')});
ER2.views.register('moi',{fallback:true,page:'membre',label:'Moi',order:40,tab:false,roles:['member'],render:SOON('Mon profil')});
// Chef de groupe (chef.html)
ER2.views.register('ou-link',{page:'chef',href:'index.html#/ou',label:'Où aller',short:'Où aller',icon:'diamond',order:90,mobileTab:true,mobileOrder:0,roles:['chief','lead']});
ER2.views.register('groupe',{fallback:true,page:'chef',label:'Mon groupe',short:'Mon groupe',icon:'users',order:10,mobileTab:true,roles:['chief','lead'],
  render:SOON('Mon groupe','La saisie des présences de ton groupe pour chaque événement arrive bientôt. En attendant, utilise les onglets Équipe et Guerres.')});
ER2.views.register('equipe',{fallback:true,page:'chef',label:'Équipe',short:'Équipe',icon:'grid',order:20,mobileTab:true,roles:['chief'],render:SOON('Équipe')});
ER2.views.register('guerres',{fallback:true,page:'chef',label:'Guerres',short:'Guerres',icon:'swords',order:30,roles:['chief'],wide:true,
  render(root,ctx){root.innerHTML='<div id="war"></div>';warView($('#war',root),ctx.me)}});
ER2.views.register('contacts',{fallback:true,page:'chef',label:'Contacts',short:'Contacts',icon:'phone',order:40,mobileTab:true,roles:['chief'],render:SOON('Contacts')});

// Pages membre et chef : la coquille démarre une fois tous les scripts chargés. La page officiers est démarrée par officiers.js.
if(PAGE!=='officiers')document.addEventListener('DOMContentLoaded',()=>ER2.start({
  // Les données du membre sont relues à chaque changement d'onglet (réponses données entre-temps)
  before:async()=>{const j=await api('me');for(const k of Object.keys(ER2.me))delete ER2.me[k];Object.assign(ER2.me,j)}
}));

/** Ancienne entrée (compatibilité) : boot(page, render) monte un rendu unique dans #view. */
async function boot(page,render){
  ER2.views.register('main',{page:PAGE,label:'Accueil',order:0,render:(root,ctx)=>render(ctx.me)});
  return ER2.start();
}
