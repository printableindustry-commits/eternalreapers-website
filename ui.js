'use strict';
// Composants d'interface de la maquette (socle L0), communs aux trois pages. Tout texte venant des données passe par esc().
const ui=(()=>{
  const ICONS={
    diamond:'<path d="M12 3l9 9-9 9-9-9z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 9l3 3-3 3-3-3z" fill="currentColor"/>',
    calendar:'<rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.7"/>',
    clock:'<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    grid:'<rect x="4" y="4" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="13" y="4" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="4" y="13" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="13" y="13" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    user:'<circle cx="12" cy="8.5" r="3.8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4.5 20c1-4 4-6 7.5-6s6.5 2 7.5 6" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    users:'<circle cx="9" cy="9" r="3.3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3 19c.8-3.4 3.2-5 6-5s5.2 1.6 6 5M15.5 5.8a3.2 3.2 0 0 1 0 6.3M17 14.2c2 .5 3.4 2 4 4.8" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    chart:'<path d="M6 20V11M12 20V5M18 20v-6" stroke="currentColor" stroke-width="2" fill="none"/>',
    dots:'<circle cx="5.5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor"/>',
    swords:'<path d="M4 4l10 10M20 4L10 14M7 17l-3 3M17 17l3 3M6 15l3 3M18 15l-3 3" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    camera:'<rect x="3.5" y="7" width="17" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="13" r="3.3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9 7l1.5-2.5h3L15 7" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    gear:'<circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" stroke="currentColor" stroke-width="1.7"/>',
    phone:'<path d="M6 4h4l1.5 4-2.2 1.6a11 11 0 0 0 5 5L16 12.5l4 1.5v4a2 2 0 0 1-2 2A15 15 0 0 1 4 6a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.7"/>'
  };
  const icon=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]||ICONS.diamond}</svg>`;
  /** Pastille de nombre sur un onglet (barre du haut, barre basse) ; rien si 0. */
  const count=(n,cls)=>{n=+n||0;return n>0?`<span class="${cls||'tcount'}" aria-label="${n} à lire">${n>99?'99+':n}</span>`:''};
  const el=(html)=>{const t=document.createElement('template');t.innerHTML=html.trim();return t.content.firstElementChild};

  /** Badge pilule. kind : gold | neutral | ok | no | ombre | line. short : libellé court (mobile). */
  const badge=(text,kind,short)=>`<span class="bdg bdg-${kind||'gold'}">${short?`<span class="l-long">${esc(text)}</span><span class="l-short">${esc(short)}</span>`:esc(text)}</span>`;
  /** Carte : title (texte), hi (mise en avant), body (HTML déjà échappé), foot (HTML). */
  const card=({title,hi,cls,body,foot,attrs})=>`<section class="card${hi?' hi':''}${cls?' '+cls:''}"${attrs||''}>${title?`<h2 class="ct">${esc(title)}</h2>`:''}${body||''}${foot?`<div class="cfoot">${foot}</div>`:''}</section>`;
  const kpi=(label,value,tone)=>`<div class="kpi${tone?' '+tone:''}"><span class="kl">${esc(label)}</span><span class="kv">${esc(value)}</span></div>`;

  /** Segmenté. items : [{id,label,short,href}] ; active : id ; opts.attr : attribut porté (data-sub par défaut) ; opts.onPick(id). */
  function seg(items,active,opts){
    const o=Object.assign({attr:'data-sub'},opts||{});
    const n=document.createElement('nav');
    n.className='seg'+(o.full?' full':'');n.setAttribute('aria-label',o.label||'Sous-onglets');
    n.innerHTML=items.map(i=>{
      const lab=i.short&&i.short!==i.label?`<span class="l-long">${esc(i.label)}</span><span class="l-short">${esc(i.short)}</span>`:esc(i.label);
      const on=i.id===active;
      return i.href!==undefined||o.href
        ?`<a href="${esc(i.href!==undefined?i.href:o.href(i.id))}" ${o.attr}="${esc(i.id)}" class="${on?'on':''}"${on?' aria-current="page"':''}>${lab}</a>`
        :`<button type="button" ${o.attr}="${esc(i.id)}" class="${on?'on':''}" aria-pressed="${on}">${lab}</button>`;
    }).join('');
    if(o.onPick)n.addEventListener('click',e=>{
      const b=e.target.closest(`[${o.attr}]`);if(!b)return;
      $$('.on',n).forEach(x=>{x.classList.remove('on');x.removeAttribute('aria-current');if(x.tagName==='BUTTON')x.setAttribute('aria-pressed','false')});
      b.classList.add('on');if(b.tagName==='BUTTON')b.setAttribute('aria-pressed','true');
      o.onPick(b.getAttribute(o.attr),e);
    });
    return n;
  }

  /**
   * Barre du haut. opts : {home, name, text (texte discret, desktop), tabs:[{id,label,href,on,link}], badge:{text,kind}, user:{name,onClick}, extra:[HTML], back:{href,label}}
   * Le nom s'affiche « Profil - Pseudo » (préfixe masqué sur mobile).
   */
  function topbar(o){
    const t=document.createElement('div');
    t.className='topbar';
    t.innerHTML=`${o.back?`<a class="tchev" href="${esc(o.back.href)}" aria-label="${esc(o.back.label)}">‹</a>`:''}<a class="brand" href="${esc(o.home||'#/')}" aria-label="${esc(o.name||'Eternal Reapers')}"><span class="bmark"><img src="logo.png" alt=""></span><b>${esc(o.name||'Eternal Reapers')}</b></a>
      <nav class="tnav" aria-label="Navigation">${(o.tabs||[]).map(x=>`<a class="ttab${x.on?' on':''}${x.link?' link':''}" href="${esc(x.href)}"${x.id?` data-tab="${esc(x.id)}"`:''}${x.on?' aria-current="page"':''}>${esc(x.label)}${count(x.count)}</a>`).join('')}</nav>
      <div class="tright">${o.text?`<span class="ttxt${o.textCls?' '+esc(o.textCls):''}">${esc(o.text)}</span>`:''}${(o.extra||[]).join('')}${o.badge?`<span class="tbadge${o.badge.desktopOnly?' tbadge-d':''}">${badge(o.badge.text,o.badge.kind||'gold')}</span>`:''}${o.user?`<button type="button" class="tname" data-x="me" aria-haspopup="true"><span class="tname-p">Profil - </span>${esc(o.user.name)}</button>`:''}</div>`;
    if(o.user&&o.user.onClick)$('[data-x=me]',t).addEventListener('click',o.user.onClick);
    return t;
  }
  /** Barre basse mobile. items : [{id,label,href,icon,on}] */
  function bottomNav(items){
    const n=document.createElement('div');
    n.className='bottomnav';
    n.innerHTML=items.map(i=>`<a href="${esc(i.href)}" data-btab="${esc(i.id)}" class="${i.on?'on':''}"${i.on?' aria-current="page"':''}>${icon(i.icon)}<span>${esc(i.label)}</span>${count(i.count,'bcount')}</a>`).join('');
    return n;
  }

  /** Menu Moi : menu déroulant (desktop) ou feuille (mobile). build(menuEl) remplit le menu. Renvoie {close}. */
  function userMenu(build){
    closeMenu();
    const bg=document.createElement('div');bg.className='umenu-bg';
    const m=document.createElement('div');m.className='umenu';m.setAttribute('role','menu');m.id='umenu';
    document.body.append(bg,m);
    build(m);
    const close=()=>{bg.remove();m.remove();removeEventListener('keydown',key);removeEventListener('hashchange',close)};
    const key=e=>{if(e.key==='Escape')close()};
    bg.addEventListener('click',close);
    m.addEventListener('click',e=>{if(e.target.closest('a[href]'))close()});
    addEventListener('keydown',key);addEventListener('hashchange',close);
    menuClose=close;
    const first=$('a,button',m);if(first)first.focus({preventScroll:true});
    return {close,el:m};
  }
  let menuClose=null;
  function closeMenu(){if(menuClose){menuClose();menuClose=null}}

  /**
   * Feuille (bas d'écran en mobile, fenêtre centrée en desktop).
   * opts : {title, html, body(el), actions:[{label,value,kind:'main'|'danger'|''}], onClose}
   * Renvoie {el, body, close(value), done:Promise<value>}
   */
  function sheet(o){
    const d=document.createElement('dialog');
    d.className='sheet';d._at=location.href;
    d.innerHTML=`<div class="shead"><h2>${esc(o.title||'')}</h2><button type="button" class="sx xb" aria-label="Fermer">✕</button></div><div class="sbody">${o.html||''}</div>${o.actions&&o.actions.length?`<div class="sacts">${o.actions.map((a,i)=>`<button type="button" class="btn${a.kind?' '+a.kind:''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>`:''}`;
    document.body.appendChild(d);
    let resolve;const done=new Promise(r=>resolve=r);
    let value=null;
    const close=v=>{value=v===undefined?null:v;if(d.open)d.close();else finish()};
    const finish=()=>{d.remove();if(o.onClose)o.onClose(value);resolve(value)};
    d.addEventListener('close',finish);
    $('.sx',d).onclick=()=>close(null);
    d.addEventListener('click',e=>{
      if(e.target===d)return close(null); // clic hors de la feuille
      const b=e.target.closest('.sacts [data-i]');if(b){const a=o.actions[+b.dataset.i];close(a.value===undefined?a.label:a.value)}
    });
    const body=$('.sbody',d);
    if(o.body)o.body(body,close);
    d.showModal();
    return {el:d,body,close,done};
  }
  // Retour du téléphone, lien ou onglet : l'écran change dessous, la fenêtre se ferme (valeur null). Écouteur posé avant celui du
  // routeur : la question « Modifications non enregistrées », ouverte ensuite par celui-ci, n'est pas concernée. Une feuille ouverte
  // une fois l'adresse déjà changée (_at) non plus.
  addEventListener('hashchange',()=>$$('dialog[open]').forEach(d=>{if(d._at!==location.href)d.close()}));
  /** Confirmation. Renvoie une promesse booléenne. */
  function confirm_(text,o){
    o=o||{};
    return sheet({title:o.title||'Confirmer',html:`<p>${esc(text).replace(/\n/g,'<br>')}</p>`,
      actions:[{label:o.cancel||'Annuler',value:false},{label:o.ok||'Confirmer',value:true,kind:o.danger?'danger':'main'}]}).done.then(v=>v===true);
  }

  /** Présent / Absent ; un nouveau clic sur le choix actif l'efface. onChange(v) reçoit 'oui' | 'non' | ''. */
  function presenceToggle(value,onChange,o){
    o=o||{};
    const w=document.createElement('div');
    w.className='toggle-pa';w.setAttribute('role','group');w.setAttribute('aria-label',o.label||'Présence réelle');
    const paint=v=>$$('button',w).forEach(b=>{const on=b.dataset.v===v;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)});
    w.innerHTML=[['oui',o.yes||'Présent'],['non',o.no||'Absent']].map(([v,l])=>`<button type="button" data-v="${v}">${esc(l)}</button>`).join('');
    let cur=value||'';paint(cur);
    w.addEventListener('click',e=>{
      const b=e.target.closest('button[data-v]');if(!b)return;
      cur=cur===b.dataset.v?'':b.dataset.v;paint(cur);
      if(onChange)onChange(cur);
    });
    w.value=()=>cur;
    w.set=v=>{cur=v||'';paint(cur)};
    return w;
  }

  const DAYS=['Dim.','Lun.','Mar.','Mer.','Jeu.','Ven.','Sam.'];
  const MONTHS=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
  /** « Sam. 29 nov. » ; opts.year ajoute l'année. */
  function fmtDay(date,o){
    if(!date)return '';
    const [y,m,d]=parts(date);
    return `${DAYS[dayOf(date)]} ${d} ${MONTHS[m-1]}${o&&o.year?' '+y:''}`;
  }
  /** « Sam. 29 nov. · 20:30 » */
  const fmtEvent=ev=>ev?fmtDay(ev.date)+(ev.time?' · '+ev.time:''):'';

  /** Ligne d'événement : libellé, date et heure, badges à droite (HTML déjà construit avec ui.badge). */
  function evline(ev,o){
    o=o||{};
    const priv=ev.vis==='private'&&!o.showPrivate;
    return `<div class="evline${priv?' private':''}${ev.cancelled?' cancelled':''}"${ev.key?` data-ev="${esc(ev.key)}"`:''}><div class="el"><span class="t">${esc(ev.label)}</span><span class="s">${esc(fmtEvent(ev))}${o.sub?' · '+esc(o.sub):''}</span></div><div class="eb">${(o.badges||[]).join('')}</div></div>`;
  }
  /** Étapes numérotées en chiffres romains : [{t, d}] */
  const ROMAN=['I','II','III','IV','V','VI'];
  const romanSteps=steps=>`<div class="steps">${steps.map((s,i)=>`<div class="step"><span class="roman">${ROMAN[i]}</span><b>${esc(s.t)}</b><p>${esc(s.d||'')}</p></div>`).join('')}</div>`;

  /** Zone de dépôt. opts : {text, sub, accept, multiple, onFiles(files)} */
  function dropzone(o){
    o=o||{};
    const z=document.createElement('label');
    z.className='dropzone';
    z.innerHTML=`${esc(o.text||'Glisse tes images ici')}<small>${esc(o.sub||'ou touche pour choisir')}</small><input type="file" accept="${esc(o.accept||'image/png,image/jpeg,image/webp')}"${o.multiple===false?'':' multiple'}>`;
    const send=files=>{files=[...files||[]];if(files.length&&o.onFiles)o.onFiles(files)};
    $('input',z).addEventListener('change',e=>{send(e.target.files);e.target.value=''});
    z.addEventListener('dragover',e=>{e.preventDefault();z.classList.add('over')});
    z.addEventListener('dragleave',()=>z.classList.remove('over'));
    z.addEventListener('drop',e=>{e.preventDefault();z.classList.remove('over');send(e.dataTransfer.files)});
    return z;
  }

  /** Feuille « Choisir sa partie ». parts : [{id,label,sub}] ou ['8.1',…]. Renvoie l'id choisi ou null. */
  function pickPart(parts,o){
    o=o||{};
    const list=parts.map(p=>typeof p==='string'?{id:p,label:'Partie '+p}:p);
    return sheet({title:o.title||'Choisir sa partie',
      html:`<ul class="plist">${list.map(p=>`<li><button type="button" class="chev" data-part="${esc(p.id)}"${p.id===o.current?' aria-current="true"':''}><span>${esc(p.label)}${p.sub?` <small class="muted">${esc(p.sub)}</small>`:''}</span></button></li>`).join('')}</ul>`,
      body:(b,close)=>b.addEventListener('click',e=>{const x=e.target.closest('[data-part]');if(x)close(x.dataset.part)})}).done;
  }

  /** Réduit une image côté client avant envoi (côté plus long ≤ max), en WebP si possible. Renvoie un Blob. */
  async function prepareImage(file,o){
    o=Object.assign({max:1920,type:'image/webp',quality:.86},o||{});
    const bmp=await createImageBitmap(file);
    const k=Math.min(1,o.max/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');
    c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    if(bmp.close)bmp.close();
    const blob=await new Promise(r=>c.toBlob(r,o.type,o.quality));
    return blob||new Promise(r=>c.toBlob(r,'image/jpeg',o.quality));
  }

  /* Une fenêtre ouverte par showModal() passe devant tout z-index et rend inerte le reste de la page. Les messages (toast et
     #status) vont donc dans la même couche du navigateur (popover manuel), remontés à chaque message et à chaque fenêtre
     ouverte. Navigateur sans popover : comme avant. Ils restent hors de la fenêtre : un toucher les traverse. */
  const raise=el=>{
    if(!el||!el.isConnected||typeof el.showPopover!=='function')return;
    try{
      if(!el.hasAttribute('popover'))el.setAttribute('popover','manual');
      if(el.matches(':popover-open'))el.hidePopover();
      if(el.textContent)el.showPopover();
    }catch(e){el.removeAttribute('popover')}
  };
  const opened=[];   // fenêtres modales, dans l'ordre d'ouverture
  /** Lecteur d'écran : hors de la fenêtre ouverte rien n'est annoncé, le message est donc répété (invisible) dedans. */
  const say=text=>{if(text)setTimeout(()=>{
    const d=opened.filter(x=>x.isConnected&&x.open).pop();if(!d)return;
    let r=$('.say',d);
    if(!r){r=document.createElement('div');r.className='say';r.setAttribute('role','status');d.appendChild(r)}
    r.textContent='';setTimeout(()=>{r.textContent=text},80);
  })};
  const statusEl=$('#status');
  if(statusEl)new MutationObserver(()=>{raise(statusEl);say(statusEl.textContent)}).observe(statusEl,{childList:true});
  new MutationObserver(list=>{
    const add=list.map(m=>m.target).filter(d=>d.tagName==='DIALOG'&&d.open);if(!add.length)return;
    add.forEach(d=>{const i=opened.indexOf(d);if(i>=0)opened.splice(i,1);opened.push(d)});
    for(let i=opened.length;i--;)if(!opened[i].isConnected)opened.splice(i,1);
    if(statusEl&&statusEl.textContent)raise(statusEl);
    raise($('.toast'));
  }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});

  /** Message bref (vert par défaut). kind : ok | err | info */
  let toastTimer;
  function toast(text,kind,ms){
    let t=$('.toast');
    if(!t){t=document.createElement('div');t.setAttribute('role','status');document.body.appendChild(t)}
    t.className='toast'+(kind&&kind!=='ok'?' '+kind:'');t.textContent=text;
    raise(t);say(text);
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.remove(),ms||(kind==='err'?6000:3000));
  }

  /** Vue d'un lot pas encore livré. */
  function soon(root,title,text){
    root.innerHTML=`<div class="vbar"><div class="vtitle"><h1 class="vt">${esc(title)}</h1></div></div>
      <div class="soon">${badge('Bientôt','neutral')}<h2>${esc(title)}</h2><p>${esc(text||'Cet écran arrive bientôt. Les fonctions actuelles restent disponibles dans les autres onglets.')}</p></div>`;
  }
  const soonCard=(title,text)=>`<div class="soon">${badge('Bientôt','neutral')}<h2>${esc(title)}</h2><p>${esc(text||'Cette partie arrive bientôt.')}</p></div>`;

  return {icon,el,badge,card,kpi,seg,topbar,bottomNav,userMenu,closeMenu,sheet,confirm:confirm_,presenceToggle,evline,romanSteps,dropzone,pickPart,prepareImage,fmtDay,fmtEvent,toast,soon,soonCard};
})();
