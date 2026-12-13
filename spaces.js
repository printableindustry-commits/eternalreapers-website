'use strict';
// Raccourcis d'espace : Membre · Chef de guerre · Officier, sous l'en-tête de toutes les pages (la barre de navigation n'a
// pas d'autre moyen de passer d'un espace à l'autre). Chaque lien ouvre la page ; sans accès, la page renvoie à la
// connexion unique (connexion.html), qui route selon les droits. Sans dépendance : app.js n'a qu'à insérer ER2Spaces.bar(PAGE).
const ER2Spaces=(()=>{
  const LINKS=[['membre','Membre','index.html#/evenements'],['chef','Chef de guerre','chef.html'],['officiers','Officier','officiers.html']];
  /** Barre de raccourcis ; page = 'membre' | 'chef' | 'officiers' (la page courante est en vert), '' sur la connexion. */
  function bar(page){
    const n=document.createElement('nav');
    n.className='spaces';n.setAttribute('aria-label','Espaces');
    n.innerHTML=LINKS.map(([k,l,h])=>`<a href="${h}"${k===page?' class="on" aria-current="page"':''}>${l}</a>`).join('');
    return n;
  }
  return {bar};
})();
