'use strict';
// Page de connexion UNIQUE et autonome (connexion.html) : c'est elle qui ouvre les accès et route vers la bonne page
// (membre, chef de guerre, officiers) selon les droits de la personne. Aucune autre page n'embarque de formulaire de connexion :
// elles redirigent ici. Aucune dépendance.
(()=>{
  const $=(s,r)=>(r||document).querySelector(s);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const qs=new URLSearchParams(location.search);
  const TO=['membre','chef','officiers'].includes(qs.get('to'))?qs.get('to'):'';
  const BACK=/^#\/[\w\/?=&.%-]{0,100}$/.test(qs.get('r')||'')?qs.get('r'):'';
  const root=$('#cx');
  const PAGES={membre:'index.html',chef:'chef.html',officiers:'officiers.html'};

  async function api(action,data,space){
    let r;
    try{r=await fetch('api.php',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-ER2':'1','X-ER2-Space':space||'membre'},body:JSON.stringify(Object.assign({action},data||{}))})}
    catch(e){throw Object.assign(new Error('Connexion impossible, réessaie.'),{status:0})}
    const j=await r.json().catch(()=>null);
    if(!r.ok||!j)throw Object.assign(new Error((j&&j.error)||'Erreur du serveur'),{status:r.status});
    return j;
  }
  const ss={get:k=>{try{return sessionStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{sessionStorage.setItem(k,v)}catch(e){}}};
  /** Dernier pseudo connecté sur cet appareil, proposé à la connexion suivante (jamais le mot de passe). */
  const last={get:()=>{try{return localStorage.getItem('er2.pseudo')||''}catch(e){return ''}},set:v=>{try{localStorage.setItem('er2.pseudo',v)}catch(e){}}};
  const go=(page,hash)=>{location.replace(page+(hash||''))};

  /** Droits d'un compte membre connecté : { n, officer (rang), chief (chef de guerre), officerSession }. */
  const rights=me=>({
    n:(me.profile&&me.profile.n)||(me.user&&me.user.n)||'',
    id:me.sys?'':(me.user&&me.user.id)||'',
    officer:!!(me.profile&&me.profile.rank),
    chief:!!(me.user&&me.user.role==='chef')||!!(me.leadsEvents&&me.leadsEvents.length),
    officerSession:!!me.officerSession,
    sys:!!me.sys,                                                  // comptes Root Membre / Root Chef : toujours leur propre espace
  });

  /** Où envoyer la personne : la page demandée si elle y a droit, sinon la plus haute qu'elle peut ouvrir. */
  function dest(R,officerOk){
    if(ss.get('er2.e'))return {page:PAGES.membre,hash:'#/'};       // lien d'événement en attente : l'espace membre le consomme
    if(R.sys)return R.chief&&TO!=='membre'?{page:PAGES.chef,hash:TO==='chef'?BACK:''}:{page:PAGES.membre,hash:'#/evenements'};
    const can={membre:true,chef:R.chief,officiers:officerOk};
    if(TO&&can[TO])return {page:PAGES[TO],hash:BACK&&TO!=='membre'?BACK:(TO==='membre'?'#/evenements':'')};
    if(officerOk&&R.officer)return {page:PAGES.officiers,hash:''};   // session root d'un autre compte : on ouvre l'espace de la personne qui vient d'entrer
    if(R.chief)return {page:PAGES.chef,hash:''};
    return {page:PAGES.membre,hash:'#/evenements'};
  }

  /** Champ secret avec bouton Afficher / Masquer (on recopie souvent un code au pouce). */
  const secret=(id,attrs)=>`<div class="cx-pass"><input type="password" id="${id}" ${attrs}><input type="button" class="cx-eye" aria-controls="${id}" value="Afficher"></div>`;
  root.addEventListener('click',e=>{
    const b=e.target.closest('.cx-eye');if(!b)return;
    const i=b.previousElementSibling,show=i.type==='password';
    i.type=show?'text':'password';b.value=show?'Masquer':'Afficher';
  });

  function card(html){root.innerHTML=`<section class="card cx-card">${html}</section>`}
  function hello(n,then){card(`<h1 class="cx-h">Bonjour ${esc(n)}</h1><p class="hint">Ouverture de ton espace…</p>`);setTimeout(then,n?700:0)}

  /* ---------- connexion ---------- */
  function showForm(message,logged){
    card(`<p class="eyebrow">${(location.hostname.startsWith('dev.')?'DEV · ':'')+(TO==='officiers'?'Espace officiers':TO==='chef'?'Espace chef de guerre':'Eternal Reapers')}</p>
      <h1 class="cx-h">Connexion</h1>
      ${logged?`<p class="hint cx-logged" data-x="logged">Tu es connecté en tant que <b>${esc(logged.n)}</b>. ${TO!=='officiers'?'':logged.officer?'Pour ouvrir l\'espace officiers, entre ton mot de passe ci-dessous.':'Ton compte n\'a pas de rang d\'officier : l\'espace officiers ne lui est pas ouvert.'}</p>`:''}
      <form id="login" novalidate>
        <label for="pseudo">Ton pseudo</label>
        <input id="pseudo" name="username" maxlength="40" value="${esc((logged&&logged.id&&logged.n)||last.get())}" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next">
        <label for="code">Ton mot de passe</label>
        ${secret('code','name="code" aria-describedby="cxHelp" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"')}
        <div class="err" id="loginErr" role="alert">${esc(message||'')}</div>
        <button class="btn main" type="submit">Entrer</button>
        <p class="cx-forgot"><button type="button" class="cx-link" data-x="forgot">Pseudo ou mot de passe oublié ?</button></p>
      </form>
      <p class="hint" id="cxHelp">Première fois ? Entre ton pseudo et le code donné par un officier (Pseudo-1234). Ensuite tu choisiras ton mot de passe. Tu avais un ID de connexion ? C'est maintenant ton mot de passe.${TO==='officiers'?' Officiers : le mot de passe commun de l\'espace marche aussi.':''}</p>
      ${logged?'<div class="cx-go" data-x="go"></div>':''}`);
    const f=$('#login'),input=$('#code'),who=$('#pseudo'),err=$('#loginErr'),btn=$('button[type=submit]',f);
    $('[data-x=forgot]',f).addEventListener('click',()=>showForgot(who.value.trim(),logged));
    let busy=false;
    f.addEventListener('submit',async e=>{
      e.preventDefault();if(busy)return;
      const v=input.value.trim();err.textContent='';
      if(!v){err.textContent='Entre ton mot de passe (ou ton code d\'activation).';input.focus();return}
      busy=true;btn.disabled=true;btn.textContent='Vérification…';
      try{await attempt(v,who.value.trim(),logged)}
      catch(x){const no=!who.value.trim()&&x.status!==429&&x.status!==0;
        err.textContent=no?'Entre aussi ton pseudo : il faut les deux pour te connecter.':x.message;busy=false;btn.disabled=false;btn.textContent='Entrer';if(no)who.focus();else{input.focus();input.select()}}
    });
    if(logged&&$('[data-x=go]')){
      const links=[['Espace membre',PAGES.membre+'#/evenements',true],['Chef de guerre',PAGES.chef,logged.chief],['Officiers',PAGES.officiers,logged.officerSession]].filter(x=>x[2]);
      $('[data-x=go]').innerHTML=links.map(([l,h])=>`<a class="btn small" href="${esc(h)}">${esc(l)}</a>`).join('');
    }
    if(matchMedia('(min-width:760px)').matches)(who.value?input:who).focus({preventScroll:true});
  }

  /* ---------- pseudo ou mot de passe oublié : demande d'un nouvel accès ---------- */
  // Le code n'est jamais donné ici : un officier ou le chef de guerre l'envoie au joueur qu'il connaît. Même réponse que le pseudo existe ou non.
  function showForgot(n,logged){
    card(`<p class="eyebrow">Connexion</p><h1 class="cx-h">Accès oublié</h1>
      <ul class="cx-ways">
        <li><b>Encore connecté sur un autre appareil ?</b> Ouvre le site dessus, touche ton pseudo en haut de la page, puis « Changer mon mot de passe ». L'ancien ne t'est pas demandé.</li>
        <li><b>Pseudo oublié ?</b> C'est ton pseudo en jeu. Tu en as changé ? L'ancien ou le nouveau peut marcher.</li>
      </ul>
      <form id="forgot" novalidate>
        <label for="fp">Sinon, demande un nouveau code avec ton pseudo</label>
        <input id="fp" name="username" maxlength="40" value="${esc(n||last.get())}" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send">
        <div class="err" id="fErr" role="alert"></div>
        <div class="cx-acts"><button class="btn main" type="submit">Demander un nouveau code</button><button class="btn" type="button" data-x="back">Retour</button></div>
      </form>
      <p class="hint">Ton chef de guerre ou un officier t'enverra un nouveau code en message privé. Ton mot de passe actuel reste valable en attendant.</p>`);
    const f=$('#forgot'),i=$('#fp'),err=$('#fErr'),btn=$('button[type=submit]',f),back=()=>showForm('',logged);
    $('[data-x=back]',f).addEventListener('click',back);
    f.addEventListener('submit',async e=>{
      e.preventDefault();if(btn.disabled)return;
      const v=i.value.trim();err.textContent='';
      if(!v){err.textContent='Entre ton pseudo.';i.focus();return}
      btn.disabled=true;btn.textContent='Envoi…';
      try{await api('forgot',{n:v})}
      catch(x){err.textContent=x.message;btn.disabled=false;btn.textContent='Demander un nouveau code';return}
      card(`<p class="eyebrow">Accès oublié</p><h1 class="cx-h">Demande envoyée</h1>
        <p class="lid-sub" role="status" tabindex="-1" data-x="sent">Si <b>${esc(v)}</b> est bien un pseudo du clan, les officiers et ton chef de guerre voient ta demande. Tu recevras un code en message privé, sur Discord ou en jeu.</p>
        <p class="hint">Entre ensuite ce code à la place du mot de passe : tu en choisiras un nouveau. Rien reçu ? Écris directement à un officier sur Discord.</p>
        <div class="cx-acts"><button class="btn main" type="button" data-x="back">Retour à la connexion</button></div>`);
      $('[data-x=back]').addEventListener('click',back);$('[data-x=sent]').focus();
    });
    i.focus({preventScroll:true});
  }

  /**
   * Essaie le compte membre (pseudo + mot de passe, ou code d'activation), puis le mot de passe commun des officiers ou le mot de
   * passe root. Espace officiers demandé par une personne déjà connectée : l'ordre inverse, pour ne pas compter d'essai raté sur son compte.
   */
  async function attempt(v,n,logged){
    const officers=()=>api('loginPassword',{password:v,n},'officiers').then(()=>true,e=>{if(e.status===429||e.status===0)throw e;return false});
    const open=()=>hello('',()=>go(PAGES.officiers,BACK&&TO==='officiers'?BACK:''));
    const first=TO==='officiers'&&!!logged&&logged.officer&&(!n||n===logged.n);
    if(first&&await officers())return open();
    let j=null;
    try{j=await api('login',{n,code:v},'membre')}
    catch(e){
      if(e.status===429||e.status===0)throw e;
      if(!first&&await officers())return open();
      throw e;
    }
    const me=await api('me',{},'membre');
    const R=rights(me);
    ss.set('er2.welcome',String(j.n||R.n||'').slice(0,40));
    if(!R.sys)last.set(String(j.n||R.n||'').slice(0,40));
    let secret=j.via==='id'?v:null;
    if(j.needId){
      // Première connexion (code d'activation) : on propose de choisir son mot de passe ; « Plus tard » laisse entrer sans
      secret=await chooseId(R,j.n||R.n)||secret;
    }
    await finish(R,secret);
  }

  /** Ouvre l'espace officiers avec le mot de passe personnel si la personne a un rang, puis redirige. */
  async function finish(R,secret){
    let officerOk=R.officerSession;
    if(R.officer&&!officerOk&&secret){
      try{await api('loginPassword',{password:secret,n:R.n},'officiers');officerOk=true}catch(e){officerOk=false}
    }
    const d=dest(R,officerOk);
    // Page officiers demandée mais pas ouverte : on le dit au lieu de renvoyer en silence ailleurs
    if(TO==='officiers'&&(!officerOk||R.sys)){
      ss.set('er2.cxmsg',R.officer?'Pour ouvrir l\'espace officiers, entre ton pseudo et ton mot de passe personnel.':'Ton compte n\'a pas de rang d\'officier : tu as été envoyé vers ton espace.');
    }
    hello(R.n,()=>go(d.page,d.hash));
  }

  /* ---------- choix du mot de passe personnel (proposé à la première connexion) ---------- */
  function chooseId(R,pseudo){
    return new Promise(resolve=>{
      const lead=R.officer?'Tu te reconnecteras avec ton pseudo et ce mot de passe : il t\'ouvrira aussi l\'espace officiers.':'Tu te reconnecteras avec ton pseudo et ce mot de passe ; le code d\'activation ne marchera plus.';
      card(`<p class="eyebrow">Bonjour ${esc(pseudo)}</p><h1 class="cx-h">Choisis ton mot de passe personnel</h1>
        <p class="lid-sub">${esc(lead)}</p>
        <ul class="lid-rules"><li>8 à 40 caractères, avec au moins une lettre et un chiffre</li><li>pas d'espace au début ni à la fin</li><li>différent de ton pseudo (${esc(pseudo)}) et sans le contenir</li><li>pas un mot trop courant (« diablo2026 », « azerty123 »…)</li><li>secret : personne ne le voit, pas même les officiers. Note-le bien.</li></ul>
        <form id="lid" novalidate>
          <input type="text" name="username" value="${esc(pseudo)}" autocomplete="username" readonly hidden>
          <label for="id1">Ton mot de passe</label>${secret('id1','autocomplete="new-password" autocapitalize="off" spellcheck="false"')}
          <label for="id2">Confirme ton mot de passe</label>${secret('id2','autocomplete="new-password" autocapitalize="off" spellcheck="false"')}
          <div class="err" id="lidErr" role="alert"></div>
          <div class="cx-acts"><button class="btn main" type="submit">Enregistrer mon mot de passe</button><button class="btn" type="button" data-x="later">Plus tard</button></div>
        </form>`);
      const f=$('#lid'),err=$('#lidErr');
      $('[data-x=later]').addEventListener('click',()=>resolve(null));
      f.addEventListener('submit',async e=>{
        e.preventDefault();err.textContent='';
        const a=$('#id1').value,b=$('#id2').value;
        if(a!==b){err.textContent='Les deux saisies ne sont pas identiques.';return}
        const btn=$('button[type=submit]',f);btn.disabled=true;
        try{await api('setLoginId',{id:a},'membre');resolve(a)}
        catch(x){err.textContent=x.message;btn.disabled=false}
      });
      $('#id1').focus();
    });
  }

  /* ---------- démarrage ---------- */
  (async()=>{
    // Lien d'invitation (#c=CODE) : connexion directe
    let code=location.hash.startsWith('#c=')?location.hash.slice(3):'';
    if(code){try{code=decodeURIComponent(code)}catch(e){}history.replaceState(null,'',location.pathname+location.search)}
    // Lien d'événement (#e=) : gardé le temps de la connexion
    if(location.hash.startsWith('#e=')){ss.set('er2.e',location.hash.slice(3));history.replaceState(null,'',location.pathname+location.search)}
    const note=ss.get('er2.cxmsg');try{sessionStorage.removeItem('er2.cxmsg')}catch(e){}
    // Déjà connecté ?
    let logged=null;
    try{
      const [me,off]=await Promise.all([api('me',{},'membre').catch(()=>null),api('me',{},'officiers').catch(()=>null)]);
      if(me){const R=rights(me);R.officerSession=!!off;logged=R}   // preuve : l'espace officiers répond vraiment
      else if(off&&off.identity){logged={n:off.identity.name||'Officiers',officer:true,chief:false,officerSession:true}}
      // Session officiers déjà ouverte et page officiers demandée : on y va
      if(logged&&logged.officerSession&&TO==='officiers')return go(PAGES.officiers,BACK);
      if(logged&&TO==='chef'&&logged.chief)return go(PAGES.chef,BACK);
    }catch(e){}
    showForm(note||'',logged);
    if(code){
      const input=$('#code');input.value=code;
      try{await attempt(code,'',null)}catch(x){$('#loginErr').textContent=x.message;const b=$('button[type=submit]');if(b){b.disabled=false;b.textContent='Entrer'}}
    }
  })();
})();
