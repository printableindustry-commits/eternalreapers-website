'use strict';
// Thème : « nouveau » (maquette, défaut, libellé « Reapers Theme »), « classique » (ancien visuel) ou « sanctuaire » (pierre, braises et sang).
// Les clés internes ne changent pas (déjà enregistrées dans des profils) ; seuls les libellés affichés sont dans THEMES.
// Connecté : le choix est enregistré dans le profil (membre) ou dans la session (officiers) et suit la personne
// d'un appareil à l'autre ; l'appareil en garde une copie (localStorage) pour afficher le bon thème dès le chargement.
// Le pré-thème est posé par le script inline du <head> de chaque page ; ce fichier gère le choix.
const ER2Theme=(()=>{
  const KEY='er2theme', root=document.documentElement;
  const THEMES=[['nouveau','Reapers Theme'],['classique','Classique'],['sanctuaire','Sanctuaire']];
  const norm=t=>THEMES.some(([k])=>k===t)?t:'nouveau';
  const get=()=>norm(root.dataset.theme);
  let saver=null;   // fonction d'enregistrement côté serveur (posée par la coquille une fois connecté)
  function paint(){
    const t=get();
    document.querySelectorAll('select.thsel-in').forEach(s=>{if(s.value!==t)s.value=t});
    document.querySelectorAll('.thpick').forEach(p=>p.querySelectorAll('button').forEach(b=>{
      const on=b.dataset.theme===t;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)}));
  }
  /** Applique un thème. opts.save === false : sans enregistrement dans le profil (thème reçu du serveur). */
  function set(t,opts){
    t=norm(t);
    const changed=t!==get();
    root.dataset.theme=t;
    try{localStorage.setItem(KEY,t)}catch(e){} // navigation privée : le choix vaut pour la page en cours
    paint();
    if(changed)document.dispatchEvent(new CustomEvent('er2:theme',{detail:t}));
    if(saver&&!(opts&&opts.save===false))Promise.resolve().then(()=>saver(t)).catch(()=>{});
    return t;
  }
  const toggle=()=>{const i=THEMES.findIndex(([k])=>k===get());return set(THEMES[(i+1)%THEMES.length][0])};
  /** Enregistrement côté serveur : fn(theme) → Promise, ou null (invité). */
  const setSaver=fn=>{saver=typeof fn==='function'?fn:null};
  /** Menu déroulant « Thème du site » pour la barre du haut. */
  function button(){
    const l=document.createElement('label');
    l.className='thsel';l.dataset.x='themeSel';
    l.innerHTML=`<span class="thsel-l">Thème du site</span><select class="thsel-in" data-x="theme" aria-label="Thème du site">${
      THEMES.map(([k,n])=>`<option value="${k}">${n}</option>`).join('')}</select>`;
    const s=l.querySelector('select');
    s.value=get();
    s.addEventListener('change',()=>set(s.value));
    return l;
  }
  /** Segmenté « Reapers Theme / Classique / Sanctuaire » (menu Profil, Plus, Paramètres). */
  function picker(){
    const d=document.createElement('div');
    d.className='seg thpick';d.setAttribute('role','group');d.setAttribute('aria-label','Thème du site');
    d.innerHTML=THEMES.map(([k,l])=>`<button type="button" data-theme="${k}">${l}</button>`).join('');
    d.addEventListener('click',e=>{const b=e.target.closest('button[data-theme]');if(b)set(b.dataset.theme)});
    requestAnimationFrame(paint);
    return d;
  }
  // Un autre onglet a changé le thème : on suit (sans réenregistrer)
  addEventListener('storage',e=>{if(e.key===KEY){root.dataset.theme=norm(e.newValue);paint()}});
  return {get,set,toggle,button,picker,paint,setSaver,THEMES:THEMES.map(([k])=>k)};
})();
