'use strict';
// Page chef de groupe : « Remplir avec une capture ». Le chef dépose une ou plusieurs captures d'écran du jeu
// (fin de partie, « Mon assaut »…) ; le texte est lu SUR SON APPAREIL par Tesseract (WebAssembly), sans IA et sans
// envoyer l'image. Seuls les mots lus partent au serveur, qui les rapproche des pseudos du clan (captureMatch).
// Le chef relit, décoche si besoin, puis valide (captureApply) : présents, joueurs hors du groupe, remontée aux officiers.
// Les captures lues (2 au plus par partie et par GdO, 4 en 25 contre 25) sont envoyées au serveur à la validation (upload.php, ER2.capApi de
// captures.js) : le chef les revoit ensuite avec la GdO, les officiers dans Statistiques › GdO par équipe.
// ER2.capRead(el, {event, part, rows, result, capCount, setResult(r)?, guard()?, compact?, onApplied(j), onPreview({present, absent} | null)?})
//   onPreview : dès la lecture, le tableau des présences montre ce qui sera noté (aperçu, rien n'est enregistré avant « Valider »).
// Chargé par chef.html (Mon groupe) et index.html (carte chef d'équipe de #/evenements).
(()=>{
  const TESS='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let lib=null, worker=null, onStatus=()=>{};
  let running=false; // une seule lecture à la fois sur la page (le moteur de lecture est partagé)
  // Journal de lecture : chaque étape du moteur WASM, affichée au chef (« Journal de lecture ») et dans la console
  let log=()=>{}, told=false; // told : état du moteur déjà écrit dans le journal de cette lecture
  let lastErr=null;            // échec d'envoi des captures, réaffiché après le rafraîchissement de la carte
  const short=(t,n=60)=>{t=String(t).replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n)+'…':t};

  function loadLib(){
    if(window.Tesseract)return Promise.resolve();
    if(!lib)lib=new Promise((ok,ko)=>{const s=document.createElement('script');s.src=TESS;s.async=true;s.onload=ok;
      s.onerror=()=>{lib=null;s.remove();ko(new Error('Le moteur de lecture n\'a pas pu être chargé (connexion ?).'))};document.head.appendChild(s)});
    return lib;
  }
  async function getWorker(){
    await loadLib();
    // fra : accents ; rus : pseudos en cyrillique. Le modèle (environ 6 Mo) est gardé en cache par le navigateur.
    if(!worker){
      log('Moteur WASM (Tesseract 5, modèles fra + rus) : démarrage…');
      const t0=performance.now();let last='';
      worker=Tesseract.createWorker(['fra','rus'],1,{logger:m=>{
        if(m.status&&m.progress<1)onStatus(`Préparation de la lecture… ${Math.round(m.progress*100)} %`);
        if(m.status&&m.status!==last){last=m.status;log('Moteur : '+m.status)}
      }}).then(w=>{log(`Moteur prêt en ${((performance.now()-t0)/1000).toFixed(1)} s`);return w})
        .catch(e=>{worker=null;log('Moteur : échec du chargement ('+(e&&e.message||e)+')');throw e});
    }else if(!told)log('Moteur WASM déjà prêt (gardé depuis la lecture précédente)');
    told=true;
    return worker;
  }

  /* ---------- image ---------- */
  function loadImage(file){
    return new Promise((ok,ko)=>{const u=URL.createObjectURL(file),im=new Image();
      im.onload=()=>{URL.revokeObjectURL(u);ok(im)};im.onerror=()=>{URL.revokeObjectURL(u);ko(new Error('Image illisible : '+file.name))};im.src=u});
  }
  function toCanvas(im){
    const k=Math.min(1,2400/im.naturalWidth), c=document.createElement('canvas');
    c.width=Math.round(im.naturalWidth*k);c.height=Math.round(im.naturalHeight*k);
    c.getContext('2d',{willReadFrequently:true}).drawImage(im,0,0,c.width,c.height);
    return c;
  }
  /** Découpe agrandie, passée en noir sur blanc (seuil d'Otsu propre à la zone sur le canal le plus sombre), marge blanche. */
  function crop(src,x,y,w,h,k){
    x=Math.max(0,Math.round(x));y=Math.max(0,Math.round(y));w=Math.round(Math.min(w,src.width-x));h=Math.round(Math.min(h,src.height-y));
    const c=document.createElement('canvas');c.width=Math.max(1,w*k);c.height=Math.max(1,h*k);
    const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(src,x,y,w,h,0,0,c.width,c.height);
    const id=g.getImageData(0,0,c.width,c.height),d=id.data,L=new Uint8Array(d.length/4),hist=new Array(256).fill(0);
    for(let i=0,j=0;i<d.length;i+=4,j++){L[j]=Math.min(d[i],d[i+1],d[i+2]);hist[L[j]]++} // canal le plus sombre : texte blanc ou crème clair, fonds rouges et bleus sombres
    let sum=0;for(let t=0;t<256;t++)sum+=t*hist[t];
    let wB=0,sB=0,best=0,th=128;
    for(let t=0;t<256;t++){wB+=hist[t];if(!wB)continue;const wF=L.length-wB;if(!wF)break;sB+=t*hist[t];
      const v=wB*wF*(sB/wB-(sum-sB)/wF)**2;if(v>best){best=v;th=t}}
    for(let i=0,j=0;i<d.length;i+=4,j++){const v=L[j]>th?0:255;d[i]=d[i+1]=d[i+2]=v}
    g.putImageData(id,0,0);
    const m=Math.round(Math.min(c.height,120)*0.4),o=document.createElement('canvas');o.width=c.width+2*m;o.height=c.height+2*m;
    const og=o.getContext('2d');og.fillStyle='#fff';og.fillRect(0,0,o.width,o.height);og.drawImage(c,m,m);
    return o;
  }
  /** Lignes de joueurs de l'écran de fin de partie : bandes horizontales au fond coloré dans une moitié de l'écran. */
  function bands(src,x0,x1){
    const W=src.width,H=src.height;x0=Math.max(0,Math.round(x0));x1=Math.min(W,Math.round(x1));
    const w=x1-x0,d=src.getContext('2d',{willReadFrequently:true}).getImageData(x0,0,w,H).data,out=[];let cur=null;
    for(let y=0;y<=H;y++){
      let on=false;
      if(y<H){let n=0,t=0;for(let x=0;x<w;x+=4){const i=(y*w+x)*4,r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b);t++;if(mx-Math.min(r,g,b)>45&&mx>70)n++}on=n/t>0.5}
      if(on&&cur===null)cur=y;
      if(!on&&cur!==null){if(y-cur>H*0.025&&y-cur<H*0.2)out.push([cur,y]);cur=null}
    }
    return out;
  }
  const alnum=s=>(s.match(/[\p{L}\p{N}]/gu)||[]).length, letters=s=>(s.match(/\p{L}/gu)||[]).length;

  async function ocr(canvas,psm){
    const w=await getWorker();
    await w.setParameters({tessedit_pageseg_mode:psm});
    const r=await w.recognize(canvas);
    const words=(r.data.words||[]).map(x=>({t:x.text.trim(),c:x.confidence})).filter(x=>x.t);
    return {text:r.data.text||'',words};
  }

  /** Lit une capture : lignes de joueurs (mots de chaque ligne, pseudo supposé en tête), mots épars, résultat (victoire / défaite). */
  async function readShot(file,i,n,sure){
    const tag=n>1?` (capture ${i+1}/${n})`:'';
    onStatus('Lecture'+tag+'…');
    const im=await loadImage(file);
    const src=toCanvas(im), W=src.width, H=src.height, cx=W/2, half=W/2;
    log(`Capture ${i+1}/${n} : « ${short(file.name||'image',40)} », ${im.naturalWidth}×${im.naturalHeight} px${W!==im.naturalWidth?` (réduite à ${W}×${H})`:''}`);
    const rows=[];
    // Écran de fin de partie : seul le camp allié (moitié droite, lignes à fond coloré) est lu ; le camp adverse n'est jamais proposé
    const sides=[[cx+0.1*half,cx+0.6*half,cx,Math.min(W,cx+0.95*half)]];
    let top=H;
    for(const [b0,b1,s0,s1] of sides){
      const bs=bands(src,b0,b1);
      log(bs.length?`Tableau de fin de partie : ${bs.length} ligne(s) de joueur détectée(s) dans le camp allié`:'Pas de tableau de fin de partie reconnu : lecture de toute l\'image seulement');
      for(const [y0,y1] of bs){
        top=Math.min(top,y0);
        const h=y1-y0, k=Math.max(1,Math.min(5,Math.round(140/h)));
        const r=await ocr(crop(src,s0,y0+h*0.08,s1-s0,h*0.84,k),'7');
        // Pseudo supposé : le mot le plus « nom » de la moitié gauche de la ligne (après le portrait, avant les chiffres)
        const cand=r.words.filter(w=>alnum(w.t)>=3&&letters(w.t)>=2);
        if(!cand.length){log(`  Ligne ${rows.length+1} : rien de lisible (texte brut « ${short(r.text)} »)`);continue}
        const best=cand.slice().sort((a,b)=>alnum(b.t)*b.c-alnum(a.t)*a.c)[0];
        log(`  Ligne ${rows.length+1} : pseudo lu « ${best.t} » (confiance ${Math.round(best.c)} %) · ligne entière « ${short(r.text)} »`);
        rows.push([best.t,...cand.filter(w=>w!==best).map(w=>w.t)].slice(0,12));
        // Pseudo vraisemblable (pour proposer un joueur hors clan coché d'office) : lettres et chiffres, lecture sûre
        if(best.c>=60&&letters(best.t)>=3&&/^[\p{L}\p{N}][\p{L}\p{N}_.\-]*$/u.test(best.t))sure.add(best.t);
      }
    }
    // Résultat : titre au-dessus du tableau (VICTOIRE / DÉFAITE)
    let result='';
    const th=top<H?Math.max(H*0.08,top-(H*0.06)):H*0.3;
    const title=await ocr(crop(src,cx-0.25*W,0,0.5*W,th,2),'6');
    // Mots épars de toute l'image (autres écrans : « Mon assaut », listes défilées…)
    onStatus('Lecture'+tag+' : recherche des pseudos…');
    const full=await ocr(crop(src,0,0,W,H,W<1000?3:W<1600?2:1),'11');
    // Sosies cyrilliques ramenés au latin (le modèle russe lit parfois « VICTOIRE » en cyrillique)
    const CY={'А':'A','В':'B','С':'C','Е':'E','Ё':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','Т':'T','У':'Y','Х':'X','И':'N','Ф':'O','Д':'A'};
    const all=(title.text+' '+full.text).toUpperCase().replace(/[А-ЯЁ]/g,c=>CY[c]||c).normalize('NFD').replace(/[̀-ͯ]/g,'');
    if(/VICT|ICT[O0@Q]|CT[O0@Q]IR|[1Y]CT[O0@Q]/.test(all))result='gagne';else if(/DEFAI|EFAIT|FAITE/.test(all))result='perdu';
    const words=full.words.filter(w=>alnum(w.t)>=3&&w.c>=40).map(w=>w.t);
    log(`Titre lu « ${short(title.text,40)||'(rien)'} » → ${result==='gagne'?'Victoire':result==='perdu'?'Défaite':'résultat non trouvé'}`);
    log(`Image entière : ${full.words.length} mot(s) lu(s), ${words.length} gardé(s) pour la recherche des pseudos`);
    return {rows,words,result};
  }

  ER2.capReadShot=(f,st)=>{if(st)onStatus=st;return readShot(f,0,1,new Set())}; // lecture seule (tests et diagnostic)

  /* ---------- carte « Remplir avec une capture » ---------- */
  /**
   * Un joueur d'une autre partie est venu : le chef le note présent dans sa partie, au choix dans la liste des membres du clan
   * ou en saisie libre (pseudo non reconnu, à associer plus tard par un officier). o : {event, part, onDone()}.
   */
  ER2.guestAdd=function(el,o){
    el.innerHTML=`<details class="gadd"><summary>Un joueur d'une autre partie est venu ?</summary>
      <div class="gadd-body">
        <label class="field"><span>Membre du clan</span><select data-x="who" aria-label="Membre du clan à noter présent"><option value="">Chargement de la liste…</option></select></label>
        <button type="button" class="btn small main" data-x="addOne" disabled>Noter présent</button>
        <label class="field"><span>Saisie libre (pseudo en jeu)</span><input data-x="free" maxlength="30" placeholder="Pseudo non reconnu" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
        <button type="button" class="btn small" data-x="addFree" disabled>Ajouter</button>
        <p class="err" data-x="err" role="alert"></p>
      </div></details>`;
    const x=n=>$(`[data-x=${n}]`,el), d=$('details',el);
    let loaded=false;
    const load=async()=>{
      if(loaded)return;loaded=true;
      try{
        const j=await api('clanRoster',{event:o.event,part:o.part});
        x('who').innerHTML='<option value="">Choisir un membre du clan…</option>'+j.members.map(m=>`<option value="${esc(m.id)}">${esc(m.n)}${m.team?' · '+esc(m.team):''}</option>`).join('');
      }catch(e){x('who').innerHTML='<option value="">Liste indisponible</option>';x('err').textContent=e.message}
    };
    d.addEventListener('toggle',()=>{if(d.open)load()});
    x('who').addEventListener('change',()=>{x('addOne').disabled=!x('who').value});
    x('free').addEventListener('input',()=>{x('addFree').disabled=!x('free').value.trim()});
    const send=async(body,btn)=>{
      x('err').textContent='';
      if(o.guard&&!(await o.guard()))return;
      btn.disabled=true;
      try{await api('captureApply',Object.assign({event:o.event,part:o.part,manual:true},body));ui.toast('Joueur noté présent');o.onDone&&o.onDone()}
      catch(e){x('err').textContent=e.message;btn.disabled=false}
    };
    x('addOne').addEventListener('click',()=>send({ids:[x('who').value]},x('addOne')));
    x('addFree').addEventListener('click',()=>send({others:[x('free').value.trim()]},x('addFree')));
  };

  ER2.capRead=function(el,o){
    // compact : bloc dans une carte existante (carte chef de l'espace membre) plutôt qu'une carte à part
    el.innerHTML=`${o.compact?'<p class="ocr-ttl">Remplir avec une capture</p>':'<h2 class="ct">Remplir avec une capture</h2>'}
      <p class="ocr-hint"><b>Saisie manuelle, ou dépose tes captures (glisser-déposer) pour remplir automatiquement le tableau des présences.</b> Fin de partie, ${o.battle?'4 captures au plus : les joueurs reconnus des trois équipes de la bataille sont cochés présents, chacun dans son équipe.':'2 captures au plus : les joueurs reconnus sont cochés présents.'} Lecture sur ton appareil ; les captures sont gardées à la validation.</p>
      <div class="ocr-drop" data-x="drop" tabindex="0" role="button" aria-label="Choisir des captures">
        <svg class="ocr-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>
        <span class="ocr-dt"><b>Déposer mes captures</b><span class="muted">glisser ici ou toucher pour choisir</span></span>
        <input type="file" accept="image/*" multiple hidden data-x="file"></div>
      <p class="ocr-st muted" data-x="st" aria-live="polite"></p>
      <div data-x="out"></div>
      <details class="ocr-log" data-x="logBox" hidden><summary>Journal de lecture</summary><pre data-x="log"></pre></details>`;
    const x=n=>$(`[data-x=${n}]`,el), drop=x('drop'), file=x('file');
    // « la GdO » / « le Rite » (clé r-… ou o.type 'r')
    const rite=o.type==='r'||/^r-/.test(String(o.event||'')), the=rite?'le Rite':'la GdO', thiz=rite?'ce Rite':'cette GdO';
    // GdO pas encore jouée : le serveur n'accepte les captures qu'à partir de la veille. On propose la dernière GdO jouée.
    if(o.future){
      drop.hidden=true;$('.ocr-hint',el).hidden=true;
      x('st').innerHTML=`<span class="ocr-future">${rite?'Ce Rite':'Cette GdO'} n'a pas encore eu lieu : les captures se déposent après la partie.</span>${o.lastPlayed?` <button type="button" class="btn small" data-x="toLast">Aller à la GdO du ${esc(o.lastPlayed.label)}</button>`:''}`;
      if(x('toLast'))x('toLast').onclick=()=>o.onSwitch&&o.onSwitch(o.lastPlayed.key);
      return;
    }
    let busy=false, shots=[], mine=+o.capCount||0; // captures de la dernière lecture (envoyées à la validation), déjà gardées
    const MAX=o.battle?4:2, room=()=>Math.max(0,MAX-mine);
    const st=(t,err)=>{x('st').textContent=t;x('st').classList.toggle('err',!!err)};
    if(lastErr&&lastErr.key===o.event+'|'+o.part){st('⚠ '+lastErr.text,true);lastErr=null}
    drop.addEventListener('click',()=>{if(!busy)file.click()});
    drop.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&!busy){e.preventDefault();file.click()}});
    drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('over')});
    drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
    drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');run([...e.dataTransfer.files])});
    file.addEventListener('change',()=>{run([...file.files]);file.value=''});

    async function run(files){
      files=files.filter(f=>/^image\//.test(f.type));
      if(!files.length||busy)return;
      const extra=files.length>MAX;
      files=files.slice(0,MAX);
      if(running)return st('Une autre lecture est en cours : attends qu’elle se termine.',true);
      busy=running=true;drop.classList.add('busy');x('out').innerHTML='';
      const sure=new Set(); // pseudos lus avec assurance pendant cette lecture
      onStatus=t=>st(t);
      const t0=performance.now(), pre=x('log');
      pre.textContent='';x('logBox').hidden=false;told=false;
      log=line=>{const l=`[${((performance.now()-t0)/1000).toFixed(1).padStart(5)} s] ${line}`;pre.textContent+=l+'\n';try{console.info('[capread] '+line)}catch(e){}};
      log(`Lecture de ${files.length} capture(s)${extra?` (${MAX} au plus : les suivantes sont ignorées)`:''}, sur cet appareil`);
      // Captures déjà gardées par ce chef pour sa partie (2 au plus)
      try{mine=(await api('listCaptures',{event:o.event})).filter(c=>c.part===o.part&&c.mine).length}catch(e){mine=+o.capCount||0}
      try{
        const rows=[],words=[],res=new Set();
        for(let i=0;i<files.length;i++){const r=await readShot(files[i],i,files.length,sure);rows.push(...r.rows);words.push(...r.words);if(r.result)res.add(r.result)}
        st('Recherche des pseudos dans le clan…');
        log(`Envoi au serveur des mots lus seulement (pas de l'image) : ${Math.min(rows.length,60)} ligne(s), ${Math.min(new Set(words).size,300)} mot(s)`);
        const m=await api('captureMatch',{event:o.event,part:o.part,rows:rows.slice(0,60),words:[...new Set(words)].slice(0,300)});
        for(const f of m.found)log(`  « ${f.seen} » → ${f.n}${f.via?` (personnage ${f.via} du même compte)`:''} (${f.where==='group'?'dans la liste':f.where==='battle'?'même bataille, équipe '+f.part:'autre groupe du clan'}, ${f.src==='row'?'ligne du tableau':'mot de l\'image'})`);
        for(const u of m.unknown)log(`  « ${u.seen} » → aucun membre du clan`);
        log(`Terminé : ${m.found.length} reconnu(s), ${m.unknown.length} non reconnu(s)`);
        shots=files;
        st(`Lu en ${Math.round((performance.now()-t0)/1000)} s. Vérifie puis valide.${extra?` (${MAX} captures au plus : seules les ${MAX} premières sont lues.)`:''}`);
        review(m,res.size===1?[...res][0]:'',sure);
      }catch(e){st('⚠ '+(e.message||'Lecture impossible'),true);log('Erreur : '+(e.message||e))}
      finally{busy=running=false;drop.classList.remove('busy');log=()=>{}}
    }

    /** Barre fixe « Valider » (téléphone, relecture ouverte) ; retirée à la validation, à l'annulation ou au changement de vue. */
    function dock(on,go){
      const old=document.querySelector('.ocr-dock');if(old)old.remove();
      if(!on||!matchMedia('(max-width:759px)').matches)return;
      const d=document.createElement('div');d.className='ocr-dock';
      d.innerHTML='<span>Lecture de capture à valider</span><button type="button" class="btn main">Valider</button>';
      d.querySelector('button').addEventListener('click',go);
      document.body.append(d);
      const gone=()=>{if(!el.isConnected||!x('ok')){d.remove();document.removeEventListener('er2:render',gone)}};
      document.addEventListener('er2:render',gone);
    }
    const toSend=()=>window.ER2.capApi?shots.slice(0,room()):[];
    function capNote(){
      if(!window.ER2.capApi||!shots.length)return '';
      const n=toSend().length, left=shots.length-n;
      return `<p class="muted ocr-cap">${n?`${n>1?`Les ${n} captures seront gardées`:'La capture sera gardée'} avec ${the}.`:''}${left?` ${left>1?left+' captures ne seront pas gardées':'1 capture ne sera pas gardée'} : tu en as déjà gardé ${mine} sur ${MAX} pour ${thiz} (supprimes-en une pour la remplacer).`:''}</p>`;
    }
    function review(m,result,sure){
      try{o.onPreview&&o.onPreview(null)}catch(e){}
      const known=new Set(o.rows.filter(r=>!r.ext).map(r=>r.id));
      const seen=new Set(m.found.map(f=>f.id));
      // Joueurs de la liste non vus : seuls ceux sans présence saisie seront notés absents (une saisie à la main l'emporte)
      const missing=o.rows.filter(r=>!r.ext&&!r.guest&&!seen.has(r.id)&&!r.real);
      const line=(k,v,label,note,cls,on=true)=>`<li class="${cls}"><label><input type="checkbox" data-${k}="${esc(v)}"${on?' checked':''}> <b>${esc(label)}</b></label> <span class="muted">${note}</span></li>`;
      const inG=m.found.filter(f=>known.has(f.id)), out=m.found.filter(f=>!known.has(f.id)&&f.where!=='battle');
      // 25 contre 25 : joueurs des deux autres équipes de la bataille, notés dans leur propre tableau
      const mates=m.found.filter(f=>!known.has(f.id)&&f.where==='battle').sort((a,b)=>a.part.localeCompare(b.part)||byName(a,b)), unseen=m.unseen||[];
      // Joueurs de la liste (placés, remplaçants, ajoutés à la main ou par une capture) pas encore reconnus : choix d'association
      const pick=o.rows.filter(r=>!r.locked&&!seen.has(r.id)).sort((a,b)=>(!!a.ext-!!b.ext)||a.n.localeCompare(b.n,'fr'));
      x('out').innerHTML=`<ul class="ocr-list">
          ${inG.map(f=>{const lk=o.rows.some(r=>r.id===f.id&&r.locked);
            return line('id',f.id,f.n,(f.via?'vient avec '+esc(f.via)+' · ':f.seen!==f.n?'lu « '+esc(f.seen)+' » · ':'')+(lk?'vu (présence tenue par son équipe)':'présent'),'ok')}).join('')}
          ${mates.map(f=>line('id',f.id,f.n,`équipe ${esc(f.part)} · ${f.seen!==f.n?'lu « '+esc(f.seen)+' » · ':''}présent dans son équipe`,'ok')).join('')}
          ${out.map(f=>line('id',f.id,f.n,f.src==='row'?'pas dans ce groupe : ajouté et signalé aux officiers':'vu ailleurs sur la capture : coche s’il a joué avec ton groupe','warn',f.src==='row')).join('')}
        </ul>
        ${m.unknown.length?`<p class="ocr-sub">Pseudos non reconnus : associe-les à un joueur de la liste, sinon ajoute-les tels quels (un officier les identifiera).</p>
        <ul class="ocr-list ocr-assoc">${m.unknown.map((u,i)=>`<li><b>« ${esc(u.seen)} »</b>
          <select data-assoc="${i}" aria-label="${esc('Associer « '+u.seen+' »')}">
            <option value="">Ignorer</option>
            <option value="x"${sure.has(u.seen)&&!u.guest?' selected':''}>Non reconnu : ajouter « ${esc(u.seen)} » et le signaler aux officiers</option>
            ${pick.map(r=>`<option value="${esc(r.id)}"${u.guest===r.id?' selected':''}>${esc(r.n)}${r.sub?' (remplaçant)':r.ext?' (non reconnu, déjà ajouté)':r.guest?' (ajouté)':''}</option>`).join('')}
          </select>${u.guest?' <span class="muted">déjà dans la liste</span>':sure.has(u.seen)?'':' <span class="muted">lecture douteuse</span>'}</li>`).join('')}</ul>`:''}
        ${!m.found.length&&!m.unknown.length?'<p class="muted">Aucun pseudo reconnu sur ces captures.</p>':''}
        ${result&&o.setResult?`<label class="ocr-res"><input type="checkbox" data-x="res" checked> Résultat lu : <b>${result==='gagne'?'Victoire':'Défaite'}</b></label>`:''}
        ${missing.length?`<label class="ocr-res ocr-miss"><input type="checkbox" data-x="abs" checked> <span>Noter absents s'ils n'ont pas de présence saisie : <b>${missing.map(r=>esc(r.n)).join(', ')}</b>.
          <span class="muted">Ils repassent présents s'ils apparaissent sur une autre capture ; ta saisie à la main l'emporte toujours.</span></span></label>`:''}
        ${unseen.length?`<label class="ocr-res ocr-miss"><input type="checkbox" data-x="absB"> <span>Toute la bataille est sur mes captures : noter aussi absents <b>${unseen.length} joueur${unseen.length>1?'s':''}</b> des autres équipes.
          <span class="muted">${unseen.map(r=>esc(r.n)+' ('+esc(r.part)+')').join(', ')}</span></span></label>`:''}
        ${capNote()}
        <div data-x="prog"></div>
        <p class="ocr-pre muted" data-x="pre"></p>
        <div class="gacts"><button type="button" class="btn main" data-x="ok">Valider et remplir le tableau</button><button type="button" class="btn" data-x="no">Annuler</button></div>`;
      const ok=x('ok');
      // Aperçu : joueurs cochés (ou associés à un pseudo) présents, joueurs non vus absents si la case est cochée
      const absents=ids=>[...(x('abs')&&x('abs').checked?missing:[]),...(x('absB')&&x('absB').checked?unseen:[])].map(r=>r.id).filter(id=>!ids.includes(id));
      const chosen=()=>{
        const ids=$$('input[data-id]:checked',el).map(i=>i.dataset.id);
        $$('select[data-assoc]',el).forEach(s=>{if(s.value&&s.value!=='x'&&!s.value.startsWith('x:')&&!ids.includes(s.value))ids.push(s.value)});
        return {present:ids,absent:absents(ids)};
      };
      const preview=()=>{
        const c=chosen(), n=c.present.filter(id=>known.has(id)).length, nb=c.present.filter(id=>mates.some(f=>f.id===id)).length;
        if(x('pre'))x('pre').textContent=`Aperçu dans le tableau : ${n} présent${n>1?'s':''}${c.absent.length?`, ${c.absent.length} absent${c.absent.length>1?'s':''}`:''}${nb?`, ${nb} présent${nb>1?'s':''} dans les autres équipes de la bataille`:''}. Rien n'est enregistré tant que tu n'as pas validé.`;
        try{o.onPreview&&o.onPreview(c)}catch(e){}
      };
      x('out').addEventListener('change',preview);
      preview();
      // Téléphone : le tableau est loin sous la relecture ; une barre fixe permet de valider en regardant le tableau
      dock(true,()=>{ok.scrollIntoView({block:'center'});ok.click()});
      if(x('no'))x('no').onclick=()=>{x('out').innerHTML='';st('');dock(false);try{o.onPreview&&o.onPreview(null)}catch(e){}};
      if(ok)ok.onclick=async()=>{
        const ids=$$('input[data-id]:checked',el).map(i=>i.dataset.id), others=[];
        // Association : « x » = hors clan (nouveau), « x:… » = hors clan déjà ajouté (rien à envoyer), sinon un joueur de la liste
        $$('select[data-assoc]',el).forEach(s=>{const u=m.unknown[+s.dataset.assoc];if(!u||!s.value||s.value.startsWith('x:'))return;if(s.value==='x')others.push(u.seen);else if(!ids.includes(s.value))ids.push(s.value)});
        const seenOf={};m.found.forEach(f=>{if(ids.includes(f.id))seenOf[f.id]=f.seen});
        const withRes=result&&x('res')&&x('res').checked;
        const send=toSend();
        // Absents : exactement les joueurs listés à l'écran, moins ceux que le chef a associés à un pseudo
        const absentIds=absents(ids);
        const absentUnseen=absentIds.length>0;
        if(!ids.length&&!others.length&&!withRes&&!send.length&&!absentUnseen)return ui.toast('Rien de coché.','info');
        if(o.guard&&!(await o.guard()))return;
        ok.disabled=true;
        let j=null;
        try{if(ids.length||others.length||absentUnseen)j=await api('captureApply',{event:o.event,part:o.part,ids,others,seen:seenOf,absentIds})}
        catch(e){ui.toast(e.message,'err');st('⚠ Présences non enregistrées : '+(e.message||'erreur'),true);ok.disabled=false;return}
        let resErr='';
        if(withRes&&result!==o.result&&o.setResult){try{await o.setResult(result)}catch(e){resErr=e.message}}
        const out=(j&&j.absent?` · ${j.absent} noté${j.absent>1?'s':''} absent${j.absent>1?'s':''}`:'')+(j&&j.outside&&j.outside.length?` · ${j.outside.length} signalé${j.outside.length>1?'s':''} aux officiers`:'');
        if(resErr)ui.toast(`${j?'Présences enregistrées, mais r':'R'}ésultat non enregistré : ${resErr}`,'err');
        else if(j||withRes)ui.toast(j?'Présences enregistrées'+out:'Résultat enregistré');
        // Captures gardées avec la GdO (le module d'envoi affiche lui-même « Capture envoyée » ou l'erreur)
        if(send.length){
          const up=await window.ER2.capApi.upload(o.event,o.part,send,x('prog'));
          log(up.ok?`${up.ok} capture(s) gardée(s) avec ${the}`:'Aucune capture gardée');
          // Échec : le message reste dans la carte après son rafraîchissement (pas seulement un toast)
          if(up.errors&&up.errors.length)lastErr={key:o.event+'|'+o.part,text:`Capture non gardée : ${[...new Set(up.errors)].join(' · ')}`};
        }
        shots=[];dock(false);
        o.onApplied&&o.onApplied(j);
      };
    }
  };
})();
