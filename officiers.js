'use strict';
// Coquille de l'espace officiers (socle L0) : contexte partagé (vue admin), six onglets et leurs sous-vues,
// montage des écrans existants, vues « Bientôt » des lots, page Paramètres (sections), page Plus (mobile). Chargé en dernier.

/* ---------- contexte partagé par toutes les vues officiers ---------- */
function offContext(me){
  let data=null;
  const ctx={
    me,
    get data(){return data},
    set data(v){
      const before=data;data=v;if(v&&v.settings)me.settings=v.settings;
      // Une fenêtre après l'autre (un chef nommé remplace souvent l'ancien : deux messages à envoyer)
      if(before&&v&&typeof invitePopup==='function')offChiefChanges(before,v).forEach(([m,became])=>{offInvQ=offInvQ.then(()=>invitePopup(ctx,m,became)).catch(()=>{})});
    },
    /** Relit la vue admin (après une écriture faite hors de la réponse). */
    reload:async()=>{ctx.data=await api('admin');return data},
    /** Réaffiche la route courante sans relire les données. */
    render:()=>ER2.render(),
    get:id=>data.members.find(m=>m.id===id),
    active:()=>data.members.filter(m=>m.a),
    teamIds:()=>data.teams.map(t=>t.t),
    leaderOf:t=>(data.teams.find(a=>a.t===t)||{}).leader,
    codeOf:m=>m.pin?`${m.login||m.n}-${m.pin}`:''
  };
  ctx.leads=id=>{const t=(ctx.get(id)||{}).team;return t&&ctx.leaderOf(t)===id?[t]:[]}; // un chef ne dirige que sa propre équipe
  ctx.teamOptions=(cur,none)=>`<option value="">${esc(none||'Sans équipe')}</option>`+ctx.teamIds().map(t=>`<option value="${esc(t)}"${t===cur?' selected':''}>${esc(t)}</option>`).join('');
  return ctx;
}

let offInvQ=Promise.resolve(); // file des fenêtres « nouveau message d'accès »
/** Joueurs (toujours dans le clan) devenus chefs de guerre ou qui ne le sont plus entre deux lectures : [[membre, devenu]]. */
function offChiefChanges(a,b){
  const lead=d=>new Set((d.teams||[]).map(t=>t.leader).filter(Boolean));
  const was=lead(a), now=lead(b), out=[];
  const active=id=>(b.members||[]).find(m=>m.id===id&&m.a);
  now.forEach(id=>{const m=active(id);if(!was.has(id)&&m&&(a.members||[]).some(x=>x.id===id&&x.a))out.push([m,true])});
  was.forEach(id=>{const m=active(id);if(!now.has(id)&&m)out.push([m,false])});
  return out;
}

/* ---------- onglets (ordre de la maquette ; arrivée sur Statistiques) ---------- */
const OFF='officiers';
// Masqués à la demande du propriétaire (code conservé) : retirer une ligne pour réafficher l'élément.
// Les remontées des chefs sont dans Statistiques (#/stats/reports).
ER2.hidden.add('view:events');     // onglet Événements (création d'événements, suivi des guerres)
ER2.hidden.add('view:captures');   // onglet Captures (dépôt et analyse des captures)
ER2.hidden.add('settings:mcp');    // Paramètres › IA connectée (MCP)
ER2.hidden.add('settings:camp');   // Paramètres › Camp du clan
ER2.hidden.add('settings:notify'); // Paramètres › Notifications Discord
ER2.hidden.add('settings:diag');   // Paramètres › Diagnostic
ER2.hidden.add('field:retentionDays'); // Paramètres › Clan et page publique › Conservation des captures (jours) : valeur gardée telle quelle
ER2.hidden.add('view:placement');      // onglet Placement : les équipes permanentes sont dans Membres et groupes › Groupes
ER2.hidden.add('sub:stats:player');    // Statistiques › Par joueur : déjà dans les autres statistiques
ER2.hidden.add('sub:stats:clan');      // Statistiques › Clan : doublon de Détail
// Anciennes adresses du placement (favoris, liens) : vers Membres et groupes › Groupes
const offPlcRedirect=()=>{if(ER2.hidden.has('view:placement')&&/^#\/placement(\/|$|\?)/.test(location.hash))history.replaceState(null,'',location.pathname+location.search+'#/members/groups')};
offPlcRedirect();addEventListener('hashchange',offPlcRedirect,true);
ER2.hidden.add('sub:placement:event'); // Placement › Événement (placement par événement, échange de parties, Non placés) : #/placement = équipes permanentes (V1)
ER2.views.register('events',{fallback:true,page:OFF,label:'Événements',short:'Événements',icon:'calendar',order:10,mobileTab:true,roles:['officer']});
ER2.views.register('placement',{fallback:true,page:OFF,label:'Placement',short:'Placement',icon:'grid',order:20,mobileTab:true,roles:['officer']});
ER2.views.register('members',{fallback:true,page:OFF,label:'Membres et groupes',short:'Membres',icon:'user',order:30,mobileTab:true,roles:['officer']});
ER2.views.register('stats',{fallback:true,page:OFF,label:'Statistiques',short:'Stats',icon:'chart',order:40,mobileTab:true,roles:['officer']});
ER2.views.register('captures',{fallback:true,page:OFF,label:'Captures',short:'Captures',icon:'camera',order:50,more:true,roles:['officer'],
  render:root=>ui.soon(root,'Captures et analyse','Le dépôt des captures d\'écran et leur analyse par ton IA arrivent bientôt.')});
ER2.views.register('settings',{fallback:true,page:OFF,label:'Paramètres',short:'Paramètres',icon:'gear',order:60,more:true,roles:['officer'],render:settingsView});
ER2.views.register('plus',{page:OFF,label:'Plus',short:'Plus',icon:'dots',order:99,mobileTab:true,tab:false,roles:['officer'],render:plusView});

/* ---------- sous-vues : écrans existants montés, et « Bientôt » pour les lots ---------- */
const offSoon=(title,text)=>({fallback:true,soon:true,render:root=>{root.innerHTML=ui.soonCard(title,text)}});
// Événements
ER2.subs.register('events','upcoming',Object.assign(offSoon('Événements à venir','La liste des événements, leur création et les liens membres arrivent bientôt.'),{label:'À venir',order:10}));
ER2.subs.register('events','war',{fallback:true,label:'Suivi des guerres',short:'Guerres',order:20,wide:true,render:(root,ctx)=>warView(root,ctx.me)});
// Placement
ER2.subs.register('placement','event',Object.assign(offSoon('Placement d\'un événement','Le placement par partie (glisser-déposer, échange de parties) arrive bientôt. Les équipes permanentes restent modifiables.'),{label:'Événement',order:10}));
ER2.subs.register('placement','teams',Object.assign(offSoon('Équipes permanentes'),{label:'Équipes permanentes',short:'Équipes',order:20,soon:false}));
// Membres et groupes
ER2.subs.register('members','list',Object.assign(offSoon('Membres'),{label:'Membres',order:10,soon:false}));
ER2.subs.register('members','groups',Object.assign(offSoon('Groupes','Le nom d\'affichage, le nom technique et le chef de chaque groupe arrivent bientôt.'),{label:'Groupes',order:20}));
ER2.subs.register('members','invite',{fallback:true,label:'Message d\'invitation',short:'Invitation',order:30,
  render:(root,ctx)=>inviteEditors(root,()=>ctx.data.settings,j=>{ctx.data=j})});
// Statistiques
ER2.subs.register('stats','clan',Object.assign(offSoon('Statistiques du clan','Points Immortel et Ombre, présence par semaine et par joueur arrivent bientôt.'),{label:'Clan',order:10}));
ER2.subs.register('stats','player',Object.assign(offSoon('Par joueur'),{label:'Par joueur',short:'Joueur',order:20}));
ER2.subs.register('stats','account',Object.assign(offSoon('Par compte','Un joueur et ses rerolls regroupés.'),{label:'Par compte',short:'Compte',order:30}));
ER2.subs.register('stats','alliance',Object.assign(offSoon('Alliance','Les points des clans de l\'alliance, saisis par les officiers.'),{label:'Alliance',order:40}));
// default:true : l'arrivée des officiers sur #/stats affiche Détail, placé en premier pour que l'onglet actif soit visible
ER2.subs.register('stats','detail',{fallback:true,default:true,label:'Détail',order:5,wide:true,render:(root,ctx)=>statsView(root,ctx.data,ctx.me)});
ER2.subs.register('stats','publi',{fallback:true,label:'Publication Discord',short:'Publication',order:60,wide:true,
  render:(root,ctx)=>publicationView(root,ctx.data,ctx.me,j=>{ctx.data=j})});

/* ---------- Paramètres : sections enregistrées (registre ER2.settingsSections) ---------- */
const secSoon=(order,title,text)=>({fallback:true,soon:true,order,title,render:v=>{v.innerHTML=`<p class="hint">${esc(text)}</p>${ui.badge('Bientôt','neutral')}`}});
ER2.settingsSections.register('camp',secSoon(10,'Camp du clan','Bascule Immortel / Ombre, avec un délai de 7 jours.'));
ER2.settingsSections.register('clan',secSoon(20,'Clan et page publique','Nom du clan, alliance, lien de contact, heures et libellés par défaut.'));
ER2.settingsSections.register('notify',secSoon(50,'Notifications Discord','Salons des absences et des rappels, délai du rappel.'));
ER2.settingsSections.register('mcp',secSoon(60,'IA connectée (MCP)','Relie ton Claude pour analyser les captures d\'écran.'));
ER2.settingsSections.register('log',secSoon(80,'Journal','Les dernières actions sensibles, filtrables par type.'));
ER2.settingsSections.register('diag',secSoon(90,'Diagnostic','Versions, extensions du serveur et état des tâches planifiées.'));

/** Toutes les sections en cartes (2 colonnes en desktop) ; #/settings/<id> n'affiche que cette section (liens de la page Plus). */
function settingsView(root,ctx){
  const all=ER2.settingsSections.list(), one=all.find(s=>s.id===ER2.route.param);
  // Section inconnue ou masquée (ex. ancien lien #/settings/mcp) : retour sur #/settings, comme une vue masquée
  if(ER2.route.param&&!one){
    ER2.route.param='';ER2.route.hash='#/settings';
    history.replaceState(null,'',location.pathname+location.search+'#/settings');
  }
  const list=one?[one]:all;
  // ctx.render() d'une section (ex. Rôles) redessine tout l'écran ; si une autre a des réglages modifiés, la section se redessine seule
  const drawSec=s=>{
    const body=document.createElement('div');body.className='sbody';
    $(`[data-sec="${CSS.escape(s.id)}"] .sbody`,root).replaceWith(body);
    try{s.render(body,Object.create(ctx,{render:{value:()=>setDirty().some(x=>x.id!==s.id)?drawSec(s):ctx.render()}}))}
    catch(e){body.innerHTML=`<p class="err">${esc(e.message)}</p>`}
  };
  root.innerHTML=`<div class="vbar"><div class="vtitle"><h1 class="vt">${one?esc(one.title):'Paramètres du clan'}</h1></div>${one?'<a class="btn small" href="#/settings">Toutes les sections</a>':''}</div>
    <div class="sgrid">${list.map(s=>`<section class="card sset${s.wide||one?' wide':''}" data-sec="${esc(s.id)}"><h2 class="ct">${esc(s.title)}</h2><div class="sbody"></div></section>`).join('')}</div>
    <div class="sfoot"><button type="button" class="btn main" data-x="saveAll">Enregistrer les paramètres</button></div>`;
  list.forEach(drawSec);
  // Aucune section à enregistrer, ou seulement des sections qui ont leur bouton d'envoi (Clan, Conservation) : le pied global ferait doublon, il est masqué.
  // Camp (bouton « Changer de camp » réservé au bureau) et Notifications (#/settings/notify) gardent le bouton global.
  const savers=list.filter(s=>s.save);
  if(savers.every(s=>$(`[data-sec="${CSS.escape(s.id)}"] .sbody [type=submit]`,root)))$('.sfoot',root).hidden=true;
  // Bouton global : save() des sections modifiées, dans l'ordre ; les sections à enregistrement automatique n'en déclarent pas
  $('[data-x=saveAll]',root).addEventListener('click',async e=>{
    const dirty=list.filter(s=>s.save&&s.dirty&&s.dirty());
    if(!dirty.length)return ui.toast('Rien à enregistrer : les autres réglages sont enregistrés automatiquement.','info');
    e.target.disabled=true;
    try{for(const s of dirty)if((await s.save())===false)return;ui.toast('Paramètres enregistrés')}
    catch(err){ui.toast(err.message,'err')}
    finally{e.target.disabled=false}
  });
}
/** Sections affichées (Paramètres, page Plus) avec des réglages modifiés ; une section démontée ne compte jamais. */
const secBody=s=>$(`#view [data-sec="${CSS.escape(s.id)}"] .sbody`);
const setDirty=()=>ER2.settingsSections.list().filter(s=>s.save&&s.dirty&&secBody(s)&&s.dirty());
// Quitter l'écran avec des réglages modifiés : question commune (app.js). Abandonner redessine la section avec les valeurs enregistrées.
ER2.guards.push({dirty:()=>setDirty().length>0,drop:()=>setDirty().forEach(s=>s.render(secBody(s),ER2.ctx)),
  async save(){for(const s of setDirty())if((await s.save())===false)return false;return true}});

/* ---------- en-tête collant ---------- */
// --head-h : hauteur prise en haut de l'écran par l'en-tête. Les cartes vers
// lesquelles la page saute s'en servent (scroll-margin-top) pour ne pas finir dessous.
const offHeadH=()=>{const t=$('#top');document.documentElement.style.setProperty('--head-h',(getComputedStyle(t).position==='sticky'?t.offsetHeight:0)+'px')};
new ResizeObserver(offHeadH).observe($('#top'));

/* ---------- page Plus (mobile) : générée à partir des registres ---------- */
function plusView(root){
  const links=[];
  const cap=ER2.views.get('captures');
  if(cap)links.push(['#/captures','Captures et analyse IA']);
  links.push(...ER2.settingsSections.list().map(s=>['#/settings/'+s.id,s.title]));
  const sub=(v,id,label)=>{if(ER2.subs.get(v,id))links.push([`#/${v}/${id}`,label])};
  sub('stats','alliance','Statistiques de l\'alliance');
  sub('stats','publi','Publication Discord');
  sub('stats','reports','Remontées des chefs');
  sub('stats','gdo','GdO par équipe');
  if(ER2.views.get('events'))sub('events','war','Suivi des guerres');
  sub('members','invite','Message d\'invitation');
  root.innerHTML=`<div class="vbar"><div class="vtitle"><h1 class="vt">Plus</h1></div></div>
    <ul class="plist">${links.map(([h,l])=>`<li><a href="${esc(h)}">${esc(l)}</a></li>`).join('')}</ul>
    <ul class="plist"><li><button type="button" class="danger" data-x="logout">Déconnexion</button></li></ul>`;
  $('[data-x=logout]',root).onclick=ER2.logout;
}

ER2.start({ctx:async me=>{const c=offContext(me);await c.reload();return c},before:async()=>{await ER2.ctx.reload()}});
