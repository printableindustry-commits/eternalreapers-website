'use strict';
// Lot L8 — Captures et analyse IA : vue officiers #/captures[/<événement>] (écran 9) et widget ER2.captureDrop(el, {event, part})
// pour le chef de groupe (écran 4). Les pseudos et noms viennent du serveur, déjà filtrés selon le rôle ; tout texte passe par esc().
(()=>{
  const MAXB=3*1024*1024;
  const partLabel=p=>p==='T'?'Partie unique':'Partie '+p;
  const partShort=p=>p==='T'?'Unique':p;
  const capLong=c=>partLabel(c.part)+(c.partName?' · '+c.partName:'');
  const capShort=c=>partShort(c.part)+(c.partName?' · '+c.partName:'');
  const imgUrl=id=>'capture.php?id='+encodeURIComponent(id)+'&s='+(SPACE==='officiers'?'officiers':'membre');
  const plural=(n,one,many)=>n+' '+(n>1?many:one);
  /** « il y a 12 min » (secondes serveur) */
  const ago=(ts,now)=>{
    if(!ts)return 'jamais';
    const s=Math.max(0,(now||Date.now()/1000)-ts);
    if(s<90)return 'à l\'instant';
    if(s<3600)return 'il y a '+Math.round(s/60)+' min';
    if(s<172800)return 'il y a '+Math.round(s/3600)+' h';
    return 'il y a '+Math.round(s/86400)+' j';
  };
  const dateOf=ts=>{const d=new Date(ts*1000);return ui.fmtDay(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'))};
  const iaOn=(last,now)=>!!last&&(now-last)<900;
  const iaBadge=on=>on?ui.badge('IA connectée','ok'):ui.badge('IA non connectée','neutral','Sans IA'); // court en mobile : la marque du clan reste entière
  ER2.capIaBadge=iaBadge;

  /* ---------- envoi ---------- */
  /** Réduction côté client : 2000 px, WebP 0,85 (repli JPEG) ; au-delà de 3 Mo, 1600 px et 0,75. */
  async function prepare(file){
    let b;
    try{b=await ui.prepareImage(file,{max:2000,type:'image/webp',quality:.85})}
    catch(e){throw new Error('« '+(file.name||'fichier')+' » n\'est pas une image lisible.')}
    let type='image/webp';
    if(!b||b.type!=='image/webp'){type='image/jpeg';b=await ui.prepareImage(file,{max:2000,type,quality:.85})}
    if(b&&b.size>MAXB)b=await ui.prepareImage(file,{max:1600,type,quality:.75});
    if(!b)throw new Error('Image illisible.');
    return b;
  }
  async function uploadOne(event,part,file){
    const blob=await prepare(file);
    const fd=new FormData();
    fd.append('event',event);fd.append('part',part);fd.append('file',blob,'capture.'+(blob.type==='image/jpeg'?'jpg':'webp'));
    let r;
    try{r=await fetch('upload.php',{method:'POST',cache:'no-store',headers:{'X-ER2':'1','X-ER2-Space':SPACE},body:fd})}
    catch(e){throw new Error('Connexion impossible, réessaie.')}
    const j=await r.json().catch(()=>null);
    if(!r.ok||!j){const err=new Error((j&&j.error)||'Envoi impossible');err.status=r.status;throw err}
    return j;
  }
  /** Envoie des fichiers (3 en parallèle) avec une barre de progression dans prog. Renvoie {ok, errors}. */
  async function uploadMany(event,part,files,prog){
    files=[...files].slice(0,40);
    let done=0,ok=0;const errors=[];
    const paint=()=>{if(prog)prog.innerHTML=`<div class="cap-prog" role="progressbar" aria-valuemin="0" aria-valuemax="${files.length}" aria-valuenow="${done}"><div class="cap-bar"><i></i></div><span>${done} / ${files.length}</span></div>`;
      if(prog)$('.cap-bar i',prog).style.width=Math.round(100*done/Math.max(1,files.length))+'%'};
    paint();
    const queue=files.slice();
    const worker=async()=>{
      while(queue.length){
        const f=queue.shift();
        try{await uploadOne(event,part,f);ok++}
        catch(e){errors.push(e.message);if(e.status===429||e.status===409||e.status===507)queue.length=0}
        done++;paint();
      }
    };
    await Promise.all([worker(),worker(),worker()]);
    if(prog)setTimeout(()=>{prog.innerHTML=''},400);
    if(ok)ui.toast(ok>1?ok+' captures envoyées':'Capture envoyée');
    if(errors.length)ui.toast([...new Set(errors)].join(' · '),'err');
    return {ok,errors};
  }
  /** Sélecteur de fichiers ouvert depuis un geste de l'utilisateur. */
  function chooseFiles(){
    return new Promise(res=>{
      const i=document.createElement('input');
      i.type='file';i.accept='image/png,image/jpeg,image/webp';i.multiple=true;i.hidden=true;
      i.addEventListener('change',()=>{const f=[...i.files];i.remove();res(f)},{once:true});
      document.body.appendChild(i);i.click();
    });
  }
  /** Grande image dans une feuille. */
  function viewImage(c,o){
    o=o||{};
    const acts=[{label:'Fermer',value:false}];
    if(o.canDelete)acts.unshift({label:'Supprimer',value:'del',kind:'danger'});
    return ui.sheet({title:capLong(c),html:`<img class="cap-big" src="${esc(imgUrl(c.id))}" alt="${esc(capLong(c))}"><p class="hint">${c.by?'Déposée par '+esc(c.by)+' · ':''}${esc(dateOf(c.ts))}${c.w?' · '+c.w+' × '+c.h:''}</p>`,actions:acts}).done;
  }
  async function delCapture(c){
    if(!await ui.confirm('Supprimer cette capture ('+capLong(c)+') ?',{ok:'Supprimer',danger:true}))return false;
    try{await api('deleteCapture',{id:c.id});ui.toast('Capture supprimée');return true}
    catch(e){ui.toast(e.message,'err');return false}
  }

  // Outils partagés avec « Remplir avec une capture » (capread.js) et la vue officiers « GdO par équipe »
  ER2.capApi={upload:uploadMany,view:viewImage,del:delCapture,img:imgUrl};

  /** Galerie des captures d'une partie : ER2.capGallery(el, {event, part, caps?, title?, canDelete?, onChange(n)?}).
   *  caps fournies (vue officiers) ou relues avec listCaptures ; « Supprimer » seulement sur ses propres captures. */
  ER2.capGallery=function(el,o){
    let caps=o.caps||null;
    async function load(){
      if(!o.caps){try{caps=(await api('listCaptures',{event:o.event})).filter(c=>!o.part||c.part===o.part)}catch(e){caps=[]}}
      draw();
    }
    function draw(){
      const list=caps||[];
      el.innerHTML=`${o.title!==false?`<p class="capg-ttl">${esc(o.title||'Captures de la partie')}${list.length?` <span class="muted">(${list.length})</span>`:''}</p>`:''}
        ${list.length?`<div class="cap-mini capg">${list.map(c=>`<button type="button" class="cap-mt" data-id="${esc(c.id)}" aria-label="${esc('Voir la capture · '+capLong(c))}"><img src="${esc(imgUrl(c.id))}" alt="" loading="lazy"></button>`).join('')}</div>`
          :`<p class="hint capg-none">${esc(o.empty||'Aucune capture déposée.')}</p>`}`;
      el.querySelectorAll('.cap-mt').forEach(b=>b.onclick=async()=>{
        const c=list.find(x=>x.id===b.dataset.id);if(!c)return;
        if(await viewImage(c,{canDelete:o.canDelete==='all'||(o.canDelete!==false&&c.mine)})==='del'&&await delCapture(c)){
          if(o.caps)caps=o.caps=o.caps.filter(x=>x.id!==c.id);
          await load();if(o.onChange)o.onChange(caps.length);
        }
      });
    }
    if(caps)draw();else{el.innerHTML='';load()}
    return {refresh:load};
  };

  /* =====================================================================
     Widget du chef de groupe : ER2.captureDrop(el, {event, part})
     ===================================================================== */
  ER2.captureDrop=function(el,o){
    o=o||{};
    if(!el||!o.event)return null;
    const inCard=el.classList.contains('card');
    const box=inCard?el:document.createElement('section');
    if(!inCard){box.className='card capdrop';el.replaceChildren(box)}else box.classList.add('capdrop');
    // Dans une feuille (mobile du chef) : contenu complet sans titre ni bouton « Déposer des captures (n) »
    box.classList.toggle('cap-insheet',!!el.closest('dialog'));
    let caps=[],loaded=false;
    const parts=()=>o.part?[o.part]:[...new Set(caps.map(c=>c.part).concat(o.parts||[]))];
    const mine=()=>o.part?caps.filter(c=>c.part===o.part):caps;
    async function load(){
      try{caps=await api('listCaptures',{event:o.event})}catch(e){caps=[];box.dataset.err=e.message}
      loaded=true;
      draw();
    }
    async function send(files){
      if(!files||!files.length)return;
      let part=o.part;
      if(!part){const ps=parts();part=ps.length===1?ps[0]:await ui.pickPart(ps.length?ps:['T'],{title:'Pour quelle partie ?'});if(!part)return}
      await uploadMany(o.event,part,files,$('[data-x=prog]',box));
      await load();
      if(o.onChange)o.onChange(mine().length);
    }
    function draw(){
      const list=mine(),n=loaded?list.length:(+o.count||0);
      box.innerHTML=`<h2 class="ct">Captures d'écran</h2>
        <p class="hint">${SPACE==='officiers'?'Captures de la partie.':'Deux captures au plus pour ton groupe, gardées avec l\'événement : tu les retrouves ici, et les officiers aussi.'}</p>
        <div data-x="zone" class="cap-zone"></div>
        <button type="button" class="btn cap-pick" data-x="pick">Choisir des images</button>
        <div data-x="prog"></div>
        <p class="cap-count" data-x="count">${n?plural(n,'capture déposée','captures déposées'):'Aucune capture déposée'}</p>
        ${n?`<div class="cap-mini">${list.map(c=>`<button type="button" class="cap-mt" data-id="${esc(c.id)}" aria-label="${esc(capLong(c))}"><img src="${esc(imgUrl(c.id))}" alt="" loading="lazy"></button>`).join('')}</div>`:''}
        <button type="button" class="btn cap-mobile" data-x="mob">Déposer des captures (${n})</button>`;
      $('[data-x=zone]',box).appendChild(ui.dropzone({text:'Glisse tes images ici',sub:'ou touche pour choisir',onFiles:send}));
      $('[data-x=pick]',box).onclick=async()=>send(await chooseFiles());
      $('[data-x=mob]',box).onclick=async()=>send(await chooseFiles());
      box.querySelectorAll('.cap-mt').forEach(b=>b.onclick=async()=>{
        const c=caps.find(x=>x.id===b.dataset.id);if(!c)return;
        if(await viewImage(c,{canDelete:c.mine})==='del'&&await delCapture(c)){await load();if(o.onChange)o.onChange(mine().length)}
      });
    }
    draw();load();
    return {refresh:load,el:box};
  };

  /* =====================================================================
     Vue officiers : Captures et analyse (écran 9)
     ===================================================================== */
  const STB={present:['Présent','ok'],assoc:['À associer','gold'],notseen:['Non vu','neutral'],ignored:['Ignoré','line']};

  async function capturesView(root,ctx){
    root.innerHTML='<div class="skel-page" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>';
    let L;
    try{L=await api('captureEvents')}catch(e){root.innerHTML=`<div class="card err">${esc(e.message)}</div>`;return}
    let key=ER2.route.param&&/^(g|r)-\d{4}-\d{2}-\d{2}$|^e\d{1,6}$/.test(ER2.route.param)?ER2.route.param:L.default;
    if(!key){
      root.innerHTML=`<div class="vbar"><div class="vtitle"><h1 class="vt">Captures et analyse</h1></div></div>${ui.soonCard('Aucun événement récent','Les captures se déposent après chaque événement, jusqu\'à 14 jours après.')}`;
      return;
    }
    let D=null,unseen='keep';
    const evOf=k=>L.events.find(e=>e.key===k);
    const pick=async k=>{
      key=k;
      history.replaceState(null,'',location.pathname+location.search+'#/captures/'+encodeURIComponent(k));
      await load();
    };
    async function load(){
      try{D=await api('detections',{event:key})}
      catch(e){root.innerHTML=`<div class="card err">${esc(e.message)}</div>`;return}
      draw();
    }
    /** Badge IA dans la barre du haut (mobile : à la place du badge de rôle). */
    function topBadge(on){
      const tb=$('#top .tbadge:not(.cap-iab)');if(!tb)return;
      tb.classList.add('only-desktop');
      const old=$('#top .cap-iab');if(old)old.remove();
      tb.insertAdjacentHTML('afterend',`<span class="tbadge cap-iab only-mobile">${iaBadge(on)}</span>`);
    }
    function rowHtml(r){
      const [lab,kind]=STB[r.st]||STB.assoc;
      const grp=r.mid?(r.group||partLabel(r.home)):'inconnu';
      const alias=r.mid&&r.n&&norm(r.n).replace(/[^a-z0-9]/g,'')!==norm(r.read).replace(/[^a-z0-9]/g,'')?` <span class="cap-to">→ ${esc(r.n)}</span>`:'';
      const away=r.mid&&r.part&&r.home&&r.part!==r.home?` <small class="cap-away">vu en ${esc(r.part)}</small>`:'';
      const sug=r.st==='assoc'&&r.sn?` <small class="cap-sugg">suggestion : ${esc(r.sn)}</small>`:'';
      const act=r.st==='ignored'?`<button type="button" class="cap-ign" data-undo="${r.i}">Rétablir</button>`:`<button type="button" class="cap-ign" data-ign="${r.i}" aria-label="Ignorer ${esc(r.read)}">Ignorer</button>`;
      return `<div class="cap-row st-${r.st}" data-i="${r.i}"><div class="cr-n"><b>${esc(r.read)}</b>${alias} <span class="muted">· ${esc(grp)}</span>${away}${sug}</div>
        <div class="cr-a">${act}<button type="button" class="bdg bdg-${kind} cap-st" data-st="${r.i}">${esc(lab)}</button></div></div>`;
    }
    function draw(){
      const ev=evOf(key)||{key,label:D.label,date:D.date,time:D.time};
      const on=iaOn(D.mcpLast,D.now);
      const items=D.items.filter(r=>r.st!=='ignored'), ign=D.items.filter(r=>r.st==='ignored');
      const virt=D.notseen.filter(m=>!m.item);
      const many=virt.length>8;
      const clan=D.clan||D.noteClan||'';
      const shown=D.items.length||D.exists;
      const opts=L.events.some(e=>e.key===key)?L.events:[{key,label:D.label,date:D.date,caps:D.captures.length,det:'none'}].concat(L.events);
      root.innerHTML=`<div class="vbar cap-head">
          <div class="vtitle cap-title"><label class="eyebrow cap-evsel" title="Changer d'événement"><span class="cap-sr">Événement</span><select data-x="ev" aria-label="Événement">${opts.map(e=>`<option value="${esc(e.key)}"${e.key===key?' selected':''}>${esc(e.label)} · ${esc(ui.fmtDay(e.date))}${e.caps?' ('+e.caps+')':''}${e.det==='validated'?' ✓':''}</option>`).join('')}</select></label><h1 class="vt">Captures et analyse</h1></div>
          <div class="cap-tools only-desktop"><span data-x="ia">${iaBadge(on)}</span>
            <button type="button" class="btn" data-x="mcp">Connecter mon IA (MCP)</button></div>
        </div>
        <button type="button" class="btn main cap-addm only-mobile" data-x="addM">Ajouter des captures</button>
        <div class="cols cap-cols">
          <section class="card cap-shots">
            <div class="cap-ch"><h2 class="ct">Captures déposées</h2><button type="button" class="btn main only-desktop" data-x="add">Ajouter des captures</button></div>
            <div class="cap-grid">${D.captures.map(c=>`<figure class="cap-th" data-id="${esc(c.id)}"><button type="button" class="cap-open" aria-label="Agrandir : ${esc(capLong(c))}"><img src="${esc(imgUrl(c.id))}" alt="" loading="lazy"></button>
                <figcaption><span class="l-long">${esc(capLong(c))}</span><span class="l-short">${esc(capShort(c))}</span></figcaption>
                <button type="button" class="cap-del xb" data-del="${esc(c.id)}" aria-label="Supprimer la capture ${esc(capLong(c))}">✕</button></figure>`).join('')}<div class="cap-dz only-desktop" data-x="dz"></div></div>
            ${D.captures.length?'':'<p class="hint cap-none">Aucune capture pour cet événement. Les chefs de groupe peuvent aussi en déposer depuis leur page.</p>'}
            <div data-x="prog"></div>
            <label class="field cap-clan"><span>Clan en face (optionnel)</span><input type="text" data-x="clan" maxlength="40" value="${esc(clan)}" placeholder="Nom du clan adverse" autocomplete="off"></label>
            <p class="hint cap-clanhelp">Si tu indiques le clan en face, les pseudos adverses relevés créent ou mettent à jour ce clan et ses membres.</p>
          </section>
          <section class="card cap-det">
            <div class="cap-ch"><h2 class="ct">Pseudos détectés</h2>${D.validated?ui.badge('Validé '+dateOf(D.validated),'ok'):''}</div>
            ${shown&&D.items.length?`<p class="hint cap-verif">Vérifie avant de valider : l'IA peut se tromper sur un pseudo.</p>`:''}
            ${D.items.length?'':`<p class="cap-ask">Demande à ton IA : “Analyse les captures de ${esc(D.label)} du ${esc(ui.fmtDay(D.date))}”</p>
              <p class="hint">Elle lit les captures et propose les pseudos. Rien n'est enregistré avant ta validation.${on?'':' <button type="button" class="cap-link" data-x="mcp2">Connecter mon IA</button>'}</p>`}
            <div class="cap-rows">${items.map(rowHtml).join('')}
              ${D.items.length?virt.map(m=>`<div class="cap-row st-notseen virt${many?' more':''}" data-mid="${esc(m.id)}"><div class="cr-n"><b>${esc(m.n)}</b> <span class="muted">· ${esc(m.group||partLabel(m.part))}</span></div>
                <div class="cr-a"><button type="button" class="bdg bdg-neutral cap-st" data-seen="${esc(m.id)}" title="Marquer présent">Non vu</button></div></div>`).join(''):''}
              ${many&&D.items.length?`<button type="button" class="cap-link cap-more" data-x="more">Voir les ${virt.length} membres non vus</button>`:''}
              ${ign.length?`<details class="cap-ignored"><summary>${plural(ign.length,'ligne ignorée','lignes ignorées')}</summary>${ign.map(rowHtml).join('')}</details>`:''}
            </div>
            ${D.enemies.length?`<p class="cap-enemies">Adversaires relevés : ${plural(D.enemies.length,'pseudo','pseudos')}${clan?` pour « ${esc(clan)} »`:''}</p>`:''}
            ${D.items.length?`<fieldset class="cap-unseen"><legend>Membres non vus (${D.notseen.length})</legend>
              <label><input type="radio" name="unseen" value="keep"${unseen==='keep'?' checked':''}> ne rien changer</label>
              <label><input type="radio" name="unseen" value="absent"${unseen==='absent'?' checked':''}> les marquer absents</label></fieldset>
            <button type="button" class="btn main cap-validate" data-x="validate">${D.validated?'Valider de nouveau':'Valider les présences'}</button>`:''}
          </section>
        </div>`;
      topBadge(on);
      // Sélecteur d'événement
      $('[data-x=ev]',root).onchange=e=>pick(e.target.value);
      // IA : section Paramètres > IA connectée dans une feuille
      root.querySelectorAll('[data-x=mcp],[data-x=mcp2]').forEach(b=>b.onclick=()=>openMcp(ctx));
      // Ajout : choix de la partie, puis des fichiers
      const add=async files=>{
        const parts=D.parts.map(p=>({id:p.p,label:p.label,sub:p.name}));
        const part=parts.length===1?parts[0].id:await ui.pickPart(parts,{title:'Captures de quelle partie ?',current:add.last});
        if(!part)return;
        add.last=part;
        if(!files)files=await chooseFiles();
        if(!files||!files.length)return;
        await uploadMany(key,part,files,$('[data-x=prog]',root));
        await load();
      };
      $('[data-x=add]',root).onclick=()=>add();
      $('[data-x=addM]',root).onclick=()=>add();
      $('[data-x=dz]',root).appendChild(ui.dropzone({text:'Glisse des images ici',sub:'ou clique pour choisir',onFiles:f=>add(f)}));
      // Vignettes : agrandir, supprimer
      root.querySelectorAll('.cap-th').forEach(f=>{
        const c=D.captures.find(x=>x.id===f.dataset.id);
        $('.cap-open',f).onclick=async()=>{if(await viewImage(c,{canDelete:true})==='del'&&await delCapture(c))load()};
        $('.cap-del',f).onclick=async()=>{if(await delCapture(c))load()};
      });
      // Clan en face (enregistré en quittant le champ)
      const ci=$('[data-x=clan]',root);
      ci.onchange=async()=>{try{await api('setOpponentClan',{event:key,clan:ci.value});D.clan=ci.value.trim();ui.toast('Clan enregistré')}catch(e){ui.toast(e.message,'err')}};
      // Lignes
      const rows=$('.cap-rows',root);
      rows.addEventListener('click',async e=>{
        const st=e.target.closest('[data-st]'),seen=e.target.closest('[data-seen]'),ig=e.target.closest('[data-ign]'),un=e.target.closest('[data-undo]');
        if(e.target.closest('[data-x=more]')){rows.classList.add('all');e.target.remove();return}
        if(seen)return resolve({mid:seen.dataset.seen,st:'present'});
        if(ig)return resolve({i:+ig.dataset.ign,st:'ignored'});
        if(un){const r=D.items.find(x=>x.i===+un.dataset.undo);return resolve({i:r.i,st:r.mid?'present':'assoc'})}
        if(st){
          const r=D.items.find(x=>x.i===+st.dataset.st);if(!r)return;
          if(r.st==='assoc')return associate(r);
          if(r.st==='present')return resolve({i:r.i,st:'notseen'});
          if(r.st==='notseen')return r.mid?resolve({i:r.i,st:'present'}):associate(r);
        }
      });
      root.querySelectorAll('input[name=unseen]').forEach(i=>i.onchange=()=>{unseen=i.value});
      const vb=$('[data-x=validate]',root);
      if(vb)vb.onclick=()=>validate(false);
    }
    async function resolve(body){
      try{D=Object.assign(D,await api('resolveDetection',Object.assign({event:key},body)));draw()}
      catch(e){ui.toast(e.message,'err')}
    }
    /** Feuille « Associer » : suggestion, recherche parmi les membres placés, mémoriser l'alias. */
    function associate(r){
      const list=D.roster;
      const s=ui.sheet({title:'Associer « '+r.read+' »',
        html:`${r.sn?`<div class="cap-sug"><span>Suggestion</span><button type="button" class="btn" data-mid="${esc(r.suggest)}">${esc(r.sn)} <small class="muted">· ${esc(r.sgroup||'')}</small></button></div>`:''}
          <label class="field"><span>Chercher parmi les membres placés</span><input type="search" data-x="q" placeholder="Pseudo" autocomplete="off"></label>
          <ul class="plist cap-pl" data-x="list"></ul>
          <label class="cap-learn"><input type="checkbox" data-x="learn"> Mémoriser cet alias (« ${esc(r.read)} »)</label>`,
        actions:[{label:'Ignorer cette ligne',value:'ign'},{label:'Annuler',value:null}],
        body:(b,close)=>{
          const paint=q=>{
            const n=norm(q||'');
            const hits=list.filter(m=>!n||norm(m.n).includes(n)).slice(0,60);
            $('[data-x=list]',b).innerHTML=hits.map(m=>`<li><button type="button" class="chev" data-mid="${esc(m.id)}"><span>${esc(m.n)} <small class="muted">· ${esc(m.group||partLabel(m.part))}</small></span></button></li>`).join('')||'<li class="pitem muted">Aucun membre placé ne correspond.</li>';
          };
          paint('');
          $('[data-x=q]',b).addEventListener('input',e=>paint(e.target.value));
          b.addEventListener('click',e=>{const x=e.target.closest('[data-mid]');if(x)close({mid:x.dataset.mid,learn:$('[data-x=learn]',b).checked})});
        }});
      s.done.then(v=>{
        if(v==='ign')return resolve({i:r.i,st:'ignored'});
        if(v&&v.mid)return resolve({i:r.i,st:'present',mid:v.mid,learn:!!v.learn}).then(()=>{if(v.learn)ui.toast('Alias mémorisé')});
      });
    }
    async function validate(force,keep){
      const vb=$('[data-x=validate]',root);if(vb)vb.disabled=true;
      try{
        const j=await api('validateDetections',{event:key,unseen,force:!!force,keep:!!keep});
        if(!j.ok&&j.conflicts&&j.conflicts.length){
          const lab=v=>v==='oui'?'présent':v==='non'?'absent':'—';
          const go=await ui.sheet({title:'Saisies déjà enregistrées',
            html:`<p>${plural(j.conflicts.length,'présence a','présences ont')} déjà été saisie${j.conflicts.length>1?'s':''} autrement (par un chef ou un officier). Elle${j.conflicts.length>1?'s':''} n'${j.conflicts.length>1?'ont':'a'} pas été modifiée${j.conflicts.length>1?'s':''}.</p>
              <ul class="plist">${j.conflicts.map(c=>`<li class="pitem"><span>${esc(c.n)}</span><span class="muted">${lab(c.cur)} → ${lab(c.want)}</span></li>`).join('')}</ul>
              ${j.written?`<p class="hint">${plural(j.written,'autre présence enregistrée','autres présences enregistrées')}.</p>`:''}`,
            actions:[{label:'Garder les saisies',value:false},{label:'Remplacer quand même',value:true,kind:'danger'}]}).done;
          if(go===true)return validate(true);
          if(go===false)return validate(false,true);
          await load();return;
        }
        ui.toast(j.written?plural(j.written,'présence enregistrée','présences enregistrées'):'Présences validées');
        L.events.forEach(e=>{if(e.key===key)e.det='validated'});
        await load();
      }catch(e){ui.toast(e.message,'err')}
      finally{const b=$('[data-x=validate]',root);if(b)b.disabled=false}
    }
    await load();
  }

  /** Paramètres > IA connectée (MCP) dans une feuille. */
  function openMcp(ctx){
    const sec=ER2.settingsSections.get('mcp');
    ui.sheet({title:'Connecter mon IA (MCP)',html:'',body:b=>{
      b.classList.add('cap-mcpsheet');
      if(sec&&sec.render&&!sec.fallback)sec.render(b,ctx);
      else b.innerHTML='<p class="hint">Ouvre Paramètres > IA connectée (MCP).</p>';
    }});
  }

  ER2.views.register('captures',{page:'officiers',label:'Captures',short:'Captures',icon:'camera',order:50,more:true,roles:['officer'],render:capturesView});
})();
