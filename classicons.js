'use strict';
// Eternal Reapers V2.5 — icônes de classe : dessins originaux et sobres (SVG au trait, une seule couleur : currentColor).
// ER2.classIcon(code, {deco}) → <svg> avec <title> du nom de classe ; code inconnu → icône neutre « Classe inconnue ».
// deco : le nom de la classe est déjà écrit juste à côté → l'icône est masquée aux lecteurs d'écran (aria-hidden).
// Chargé par les trois pages, juste après app.js et ui.js (lit CLASSES d'app.js).
(()=>{
  const P={
    // Barbare : hache à double tranchant
    B:'<path d="M12 3v18"/><path d="M12 6c-3.5-2-7-.5-7 3s3.5 5 7 3"/><path d="M12 6c3.5-2 7-.5 7 3s-3.5 5-7 3"/>',
    // Croisé : écu frappé d'une croix
    C:'<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M12 7.5v9M8.5 11h7"/>',
    // Demon Hunter : arc bandé et flèche
    Dh:'<path d="M7 3c5 3.5 5 14.5 0 18"/><path d="M7 3v18"/><path d="M3 12h17"/><path d="M17 9l3 3-3 3"/>',
    // Démoniste : tête cornue, œil fendu
    De:'<path d="M7.5 9.5C5 7.5 4.5 5 5.5 2.5 7 5 8.5 6 10 6.6"/><path d="M16.5 9.5C19 7.5 19.5 5 18.5 2.5 17 5 15.5 6 14 6.6"/><circle cx="12" cy="14" r="6.5"/><path d="M9 14c1.5-1.6 4.5-1.6 6 0-1.5 1.6-4.5 1.6-6 0z"/>',
    // Moine : chapelet de perles
    M:'<circle cx="12" cy="4.5" r="1.6"/><circle cx="17.3" cy="6.7" r="1.6"/><circle cx="19.5" cy="12" r="1.6"/><circle cx="17.3" cy="17.3" r="1.6"/><circle cx="6.7" cy="17.3" r="1.6"/><circle cx="4.5" cy="12" r="1.6"/><circle cx="6.7" cy="6.7" r="1.6"/><path d="M12 15v6M10 21h4"/>',
    // Nécromancien : crâne
    Ne:'<path d="M6 11a6 6 0 1 1 12 0v3l-2 1v4H8v-4l-2-1z"/><circle cx="9.5" cy="11" r="1.4"/><circle cx="14.5" cy="11" r="1.4"/><path d="M10.5 19v-2.5M13.5 19v-2.5"/>',
    // Sorcier : chapeau pointu et étincelle
    S:'<path d="M3 20h18"/><path d="M6 20l5-16 2.5 7L18 20"/><path d="M18 3v4M16 5h4"/>',
    // Tempête : rafales de vent
    T:'<path d="M3 8h10a3 3 0 1 0-3-3"/><path d="M3 13h15a3 3 0 1 1-3 3"/><path d="M3 18h6"/>',
    // Blood Knight : lame et goutte
    Bk:'<path d="M8 2.5l1.6 2V14H6.4V4.5z"/><path d="M4.5 14h7M8 14v6"/><path d="M17 11c-2 3-3 4.6-3 6a3 3 0 0 0 6 0c0-1.4-1-3-3-6z"/>',
    // Druide : feuille nervurée
    D:'<path d="M5 19C5 10 10 5 19 5c0 9-5 14-14 14z"/><path d="M5 19l9-9M9.5 14.5h3.5M12 12V8.5"/>'
  };
  // Icône neutre : cercle et point d'interrogation
  const NEUTRAL='<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.7v.6"/><path d="M12 16.8v.2"/>';
  const has=(o,k)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(o,k);
  const name=c=>has(CLASSES,c)?CLASSES[c]:'Classe inconnue';
  const e=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  /** <svg> de la classe (code lettre de CLASSES) ; inconnu → icône neutre. */
  ER2.classIcon=(code,o)=>{
    const known=has(P,code)&&has(CLASSES,code), n=e(name(code)), deco=!!(o&&o.deco);
    return `<svg class="ci ci-${known?code:'x'}" data-cls="${known?code:''}" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false" ${deco?'aria-hidden="true"':`role="img" aria-label="${n}"`}><title>${n}</title>${known?P[code]:NEUTRAL}</svg>`;
  };
  ER2.className=name;
})();
