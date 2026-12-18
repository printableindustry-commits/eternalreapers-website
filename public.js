'use strict';
// Lot L1 — page publique (#/) et accès par code (#/code), flux #e= en attente.
// Invité seulement : dès qu'une session existe, la coquille ouvre l'espace membre (#/ou), ces vues ne lui sont pas visibles.
// Écran 2 : aucune requête réseau avant la soumission (pas de reconnaissance du code en direct), erreur toujours générique.
(()=>{
  if(ER2.page!=='membre')return;
  const PEND='er2.e', WELCOME='er2.welcome';
  const TOK=/^[A-Za-z0-9_-]{22}$/;
  const FORMAT=/^.+-\d{4,6}$/;
  const GENERIC='Pseudo ou mot de passe incorrect. Première fois : entre le code Pseudo-1234 donné par un officier.';
  const ss={
    get:k=>{try{return sessionStorage.getItem(k)}catch(e){return null}},
    set:(k,v)=>{try{sessionStorage.setItem(k,v)}catch(e){}},
    del:k=>{try{sessionStorage.removeItem(k)}catch(e){}}
  };
  /** Jeton d'un lien d'événement (#e=) mémorisé par la coquille, en attente de connexion. */
  const pending=()=>{const t=ss.get(PEND);return t&&TOK.test(t)?t:null};
  /**
   * Consomme le lien d'événement en attente : renvoie la clé de l'événement (via eventByToken) ou null.
   * Le jeton est effacé dans tous les cas (un lien faux, révoqué ou annulé ne bloque pas la navigation).
   */
  ER2.takePendingEvent=async()=>{
    const tok=pending();ss.del(PEND);
    if(!tok)return null;
    try{const r=await api('eventByToken',{tok});return r&&typeof r.key==='string'&&/^[\w-]{1,20}$/.test(r.key)?r.key:null}
    catch(e){return null}
  };

  let info=null, infoAt=0, redirected=false;
  async function loadInfo(){
    if(info&&Date.now()-infoAt<60000)return info;
    info=await api('publicInfo');infoAt=Date.now();
    return info;
  }
  const skeleton='<div class="skel-page pub-skel" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';

  /** Barre du haut invitée : nom du clan et, sur la page publique, « Alliance {nom} » (desktop). */
  function decorateTop(inf,withAlliance){
    // La coquille (app.js) dessine le nom du clan et « Alliance {nom} » à partir de ER2.guestInfo
    if(ER2.drawChrome){ER2.guestInfo=inf;ER2.drawChrome();return}
    const b=$('#top .brand b');
    const name=inf&&inf.clan&&inf.clan.name;
    if(b&&name){b.textContent=name;b.parentElement.setAttribute('aria-label',name)}
    const right=$('#top .tright');
    if(!right)return;
    $$('.pub-ally',right).forEach(x=>x.remove());
    const ally=inf&&inf.clan&&inf.clan.alliance;
    if(withAlliance&&ally&&inf.clan.page!==false)right.insertAdjacentHTML('afterbegin',`<span class="ttxt pub-ally">Alliance ${esc(ally)}</span>`);
  }

  const STEPS=[
    {t:'Un officier te donne un code',d:'Un code par membre, pas besoin de créer de compte.',m:'Un officier te donne un code.'},
    {t:'Tu ouvres le lien de l\'événement',d:'Tu indiques si tu viens, et tu te mets absent si besoin.',m:'Tu ouvres le lien de l\'événement.'},
    {t:'Tu sais où aller',d:'Ton chef de groupe, ton placement, la date et l\'heure. Rien d\'autre.',m:'Tu sais où aller. Rien d\'autre.'}
  ];
  const ROMAN=['I','II','III'];
  const both=(long,short)=>`<span class="l-long">${esc(long)}</span><span class="l-short">${esc(short)}</span>`;

  /* ---------- écran 1 : page publique ---------- */
  ER2.views.register('public',{page:'membre',label:'Accueil',order:0,tab:false,roles:['guest'],
    async render(root,ctx){
      // Lien d'événement ou lien d'invitation refusé : on passe d'abord par l'écran du code (une seule fois)
      if(!redirected&&(pending()||ctx.linkError)){
        redirected=true;
        history.replaceState(null,'',location.pathname+location.search+'#/code');
        return ER2.render();
      }
      redirected=true;
      root.innerHTML=skeleton;
      let inf, failed='';
      try{inf=await loadInfo()}
      catch(e){failed=e.status===429?'Calendrier momentanément indisponible, réessaie dans quelques minutes.':'Calendrier indisponible pour le moment.';inf={clan:{name:'Eternal Reapers',alliance:'',camp:'immortel',page:true},contact:null,events:[]}}
      if(!root.isConnected)return;
      const c=inf.clan||{}, name=c.name||'Eternal Reapers';
      decorateTop(inf,true);
      if(c.page===false){
        root.innerHTML=`<div class="pub pub-min"><span class="pm-logo"><img src="logo.png" alt=""></span><h1 class="pub-h1">${esc(name)}</h1>
          <a class="btn main pub-enter" href="#/code" data-x="enter">Entrer mon code</a></div>`;
        return;
      }
      const badges=[ui.badge(c.camp==='ombre'?'Clan Ombre':'Clan Immortel','gold')];
      if(c.alliance)badges.push(ui.badge('Alliance '+c.alliance,'neutral'));
      const evs=(inf.events||[]).slice(0,6);
      const lines=evs.length
        ?evs.map(e=>ui.evline(e,{badges:[e.vis==='private'?ui.badge('Privé','neutral'):ui.badge('Public','gold')]})).join('')
        :`<p class="pub-empty">${esc(failed||'Aucun événement prévu dans les trois prochaines semaines.')}</p>`;
      const contact=inf.contact?`<a class="btn pub-contact only-desktop" href="${esc(inf.contact)}" target="_blank" rel="noopener noreferrer" data-x="contact">Contacter un officier</a>`:'';
      root.innerHTML=`<div class="pub">
        <div class="pub-hero">
          <div class="pub-intro">
            <div class="pub-badges">${badges.join('')}</div>
            <h1 class="pub-h1">${esc(name)}</h1>
            <p class="pub-lead">${both('Clan de Diablo Immortal. Les placements sont réservés aux membres : demande ton code d\'accès à un officier pour voir où aller.','Clan de Diablo Immortal. Les placements sont réservés aux membres : demande ton code à un officier.')}</p>
            <div class="pub-cta"><a class="btn main pub-enter" href="#/code" data-x="enter">Entrer mon code</a>${contact}</div>
          </div>
          ${ui.card({title:'Prochains événements',cls:'pub-events',body:`<div class="pub-lines">${lines}</div>`,
            foot:both('En tant qu\'invité, tu vois seulement le nom, la date et l\'heure.','Invité : tu vois le nom, la date et l\'heure.')})}
        </div>
        <section class="pub-how">
          <h2 class="pub-h2">Comment ça marche</h2>
          <div class="only-desktop">${ui.romanSteps(STEPS)}</div>
          <ol class="pub-steps-m only-mobile">${STEPS.map((s,i)=>`<li><span class="roman">${ROMAN[i]}</span><span>${esc(s.m)}</span></li>`).join('')}</ol>
        </section>
      </div>`;
    }});

  /* ---------- écran 2 : « J'ai un code » = la connexion unique (connexion.html), qui route selon les droits ---------- */
  ER2.views.register('code',{page:'membre',label:'Mon code',order:1,tab:false,roles:['guest'],
    render(root){
      redirected=true;
      root.innerHTML='<div class="pub-code"><p class="hint">Ouverture de la page de connexion…</p></div>';
      location.replace('connexion.html');
    }});

  /* ---------- après connexion : accueil et lien d'événement en attente ---------- */
  let consuming=false;
  document.addEventListener('er2:render',async()=>{
    if(!ER2.me)return;
    const n=ss.get(WELCOME);
    if(n){ss.del(WELCOME);ui.toast('Bienvenue, '+n)}
    // Membre déjà connecté qui ouvre un lien #e= : on l'amène à l'événement
    if(pending()&&!consuming){
      consuming=true;
      const key=await ER2.takePendingEvent();
      consuming=false;
      if(key)ER2.go('ou?ev='+encodeURIComponent(key));
    }
  });
})();
