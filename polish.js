'use strict';
// Lot L13 — finitions sur téléphone, communes aux trois pages (chargé après ui.js et avant les vues) :
//   ui.haptic(kind)  légère vibration (tap | ok | err), jamais avec prefers-reduced-motion ni sans navigator.vibrate
//   transitions      fondu court (160 ms) du contenu à chaque changement de vue ou de sous-onglet (classe CSS er2-enter)
//   défilement       haut de page sur une nouvelle vue ; position gardée sur un sous-onglet, un mois, un nouvel affichage ;
//                    position retrouvée au retour arrière / avant (historique) et après un rechargement de l'onglet
// Aucun code partagé n'est modifié : ER2.render et api sont enveloppés ici.
(()=>{
  const reduced=()=>{try{return matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){return false}};

  /* ---------- vibration ---------- */
  // Motifs courts : un toucher, un enregistrement réussi, une erreur (double impulsion, reconnaissable)
  const PATTERNS={tap:8,ok:12,err:[10,60,10]};
  ui.haptic=kind=>{
    if(reduced())return false;
    const nav=navigator;
    if(!nav||typeof nav.vibrate!=='function')return false;
    try{return nav.vibrate(PATTERNS[kind]||PATTERNS.tap)!==false}catch(e){return false}
  };
  // Choix Présent / Absent / Pas sûr : page membre (.choices, .rsvp), carte du chef et chef.html (.toggle-pa)
  const CHOICE='.choices button,.rsvp button[data-v],.toggle-pa button[data-v]';
  document.addEventListener('click',e=>{
    const b=e.target&&e.target.closest&&e.target.closest(CHOICE);
    if(b&&!b.disabled)ui.haptic('tap');
  },true);
  // Enregistrements de réponses, présences et profil : vibration au succès, motif d'erreur à l'échec
  const WRITES=new Set(['setAvail','setPresence','setPresenceBatch','setResult','setMemberAvail','setMemberReso',
    'addAbsence','removeAbsence','setProfile','chefReport','subTake','subDrop']);
  if(typeof window.api==='function'){
    const apiOrig=window.api;
    window.api=async function(action){
      if(!WRITES.has(action))return apiOrig.apply(this,arguments);
      try{const j=await apiOrig.apply(this,arguments);ui.haptic('ok');return j}
      catch(e){if(e&&e.status!==401)ui.haptic('err');throw e}
    };
  }

  /* ---------- défilement et transitions ---------- */
  if(!window.ER2||typeof ER2.render!=='function')return;
  try{history.scrollRestoration='manual'}catch(e){}
  const STORE='er2.scroll.'+(ER2.page||'membre');
  let pos={};
  try{pos=JSON.parse(sessionStorage.getItem(STORE)||'{}')||{}}catch(e){pos={}}
  let saveTimer=null;
  const persist=()=>{clearTimeout(saveTimer);saveTimer=setTimeout(()=>{
    // 60 entrées au plus (les plus récentes)
    const keys=Object.keys(pos);if(keys.length>60)keys.slice(0,keys.length-60).forEach(k=>delete pos[k]);
    try{sessionStorage.setItem(STORE,JSON.stringify(pos))}catch(e){}
  },150)};
  // Chaque entrée de l'historique porte une clé (history.state.er2k), posée après son premier affichage
  const keyOf=()=>{const s=history.state;return s&&typeof s==='object'&&typeof s.er2k==='string'?s.er2k:null};
  const stamp=()=>{
    let k=keyOf();
    if(!k){
      k=Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      const s=history.state&&typeof history.state==='object'?history.state:{};
      try{history.replaceState(Object.assign({},s,{er2k:k}),'')}catch(e){}
    }
    return k;
  };
  let curKey=null, shown='', busy=0, seq=0, first=true, pending=null;
  addEventListener('scroll',()=>{if(!busy&&curKey){pos[curKey]=Math.round(scrollY);persist()}},{passive:true});
  const to=y=>{try{scrollTo({top:y,left:0,behavior:'instant'})}catch(e){scrollTo(0,y)}};
  // Restauration : le contenu peut encore grandir (cartes chargées après coup) ; on réessaie ~1 s sauf si l'utilisateur bouge
  let follow=null;
  const restore=y=>{
    if(follow)follow();
    to(y);
    if(Math.abs(scrollY-y)<2)return;
    let stop=false;const t0=performance.now();
    const quit=()=>{stop=true;['wheel','touchstart','keydown','pointerdown'].forEach(ev=>removeEventListener(ev,quit,true));follow=null};
    ['wheel','touchstart','keydown','pointerdown'].forEach(ev=>addEventListener(ev,quit,{capture:true,passive:true}));
    follow=quit;
    const step=()=>{
      if(stop)return;
      to(y);
      if(Math.abs(scrollY-y)<2||performance.now()-t0>1000)return quit();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  // Insertion du nouveau contenu dans #view : fondu, haut de page ou hauteur gardée (pas de saut pendant l'affichage)
  const view=document.getElementById('view');
  if(view)new MutationObserver(()=>{
    const p=pending;if(!p||p.seen)return;
    const root=view.firstElementChild;
    if(!root||!root.classList.contains('vroot'))return;
    p.seen=true;
    if(p.fade&&!reduced()){
      root.classList.add('er2-enter');
      root.addEventListener('animationend',()=>root.classList.remove('er2-enter'),{once:true});
    }
    if(p.mode==='top')to(0);
    else if(p.minH)view.style.minHeight=p.minH+'px';
  }).observe(view,{childList:true});

  const renderOrig=ER2.render;
  ER2.render=async function(opts){
    const my=++seq, r=ER2.route||{}, y=Math.round(scrollY);
    const seg=String(location.hash||'').replace(/^#\/?/,'').split('?')[0].split('/');
    const fromParam=String(r.param||'').split('/')[0];
    const k=keyOf();
    // Entrée déjà vue (retour ou avance dans l'historique, rechargement) : on reprend sa position
    // (adresse inchangée : l'écran n'a pas été quitté, « Rester ici » a seulement remis l'adresse sur une autre entrée)
    const back=!!k&&k!==curKey&&typeof pos[k]==='number'&&location.hash!==shown;
    if(curKey&&!first)pos[curKey]=y;                     // position de la page qu'on quitte
    const changed=!first&&(seg[0]!==(r.view||'')||(seg[1]||'')!==fromParam);
    const viewChanged=!first&&seg[0]!==(r.view||'');
    const mode=back?'restore':first?'none':viewChanged?'top':'keep';
    pending={seq:my,fade:changed,mode,minH:mode==='keep'||mode==='restore'?Math.max(view?view.offsetHeight:0,0):0,seen:false};
    if(mode==='restore')pending.minH=0;
    busy++;
    try{return await renderOrig.apply(this,arguments)}
    finally{
      busy--;
      if(my===seq){
        const p=pending;pending=null;
        if(view)view.style.minHeight='';
        const wasFirst=first;first=false;
        curKey=stamp();shown=location.hash;
        if(mode==='restore')restore(pos[k]);
        else if(mode==='top'){if(!p||!p.seen)to(0);pos[curKey]=0}
        else if(mode==='keep'){if(Math.abs(scrollY-y)>1)restore(y);pos[curKey]=y}
        else if(wasFirst&&typeof pos[curKey]==='number'&&pos[curKey]>0)restore(pos[curKey]);
        persist();
      }
    }
  };
})();
