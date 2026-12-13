'use strict';
// Officiers : lot workbook (classeur ↔ V2). Paramètres › Import / export Excel.
// Export : workbookExport → ER2XlsxExport.build → ER2Xlsx.write → téléchargement « Eternal Reapers - export AAAA-MM-JJ.xlsx ».
// I. Le navigateur lit le classeur .xlsx (ER2Xlsx.read → ER2XlsxImport.toPack, rapport de lecture affiché) ou le fichier .json préparé,
//    vérifie le format du paquet, le découpe (≤ 48 Ko par morceau) et l'envoie (workbookStage).
// II. Aperçu en lecture seule (workbookPreview). III. Import avec l'empreinte de l'aperçu (workbookImport). Rien d'existant n'est écrasé.

const WB_FORMAT='er2-workbook-1';
const WB_MAX=48000;          // octets d'un morceau, une fois mis en JSON (la requête reste sous 64 Ko)
const WB_PARTS=40;           // comme ER2_WB_PARTS (lib_workbook.php) : 1,9 Mo au plus
const WB_FIELD={pseudo:'Pseudo',statut:'Statut',team:'Équipe',c:'Classe',r:'Résonance',since:'Date d\'entrée',x:'Date de sortie',
  tdg:'Clan de Guerre des tours',loan:'Prêt à un clan allié',oflag:'Avis des officiers',om:'Rang Ombre',omp:'Points d\'Ombre',
  omh:'Historique Ombre',aka:'Autres écritures',main:'Compte principal'};
const WB_KIND={member:'Membre',main:'Compte principal',presence:'Présence',archive:'Archive',ally:'Joueur allié',draft:'Brouillon'};
const wbDate=d=>{const p=String(d||'').split('-');return p.length===3?`${p[2]}/${p[1]}/${p[0]}`:String(d||'')};
const wbClass=c=>c?(typeof ER2.className==='function'?ER2.className(c):c):'classe inconnue';
/** Ce que le plan écrit (ou a écrit) : [nombre, singulier, pluriel], sans les lignes à zéro. */
const wbParts=c=>[[c.createActive+c.createOld,'membre créé','membres créés'],[c.fill,'case complétée','cases complétées'],[c.presence,'présence','présences'],
  [c.events,'événement d\'archive','événements d\'archive'],[c.att,'présence d\'archive','présences d\'archive'],[c.allies,'joueur allié','joueurs alliés'],
  [c.clans,'clan allié','clans alliés'],[c.draft,'mouvement de brouillon','mouvements de brouillon']].filter(x=>x[0]);

/** Découpe un texte en morceaux dont la forme JSON (guillemets et barres échappés) tient en WB_MAX octets. */
function wbChunks(text){
  const out=[];let cur='',size=0;
  for(const ch of text){
    const cp=ch.codePointAt(0);
    const n=ch==='"'||ch==='\\'?2:cp<0x20?6:cp<0x80?1:cp<0x800?2:cp<0x10000?3:4;
    if(size+n>WB_MAX){out.push(cur);cur='';size=0}
    cur+=ch;size+=n;
  }
  if(cur)out.push(cur);
  return out;
}
async function wbSha(text){
  if(!window.crypto||!crypto.subtle)throw new Error('Ce navigateur ne peut pas vérifier le fichier (connexion non sécurisée).');
  const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
const WB_OLD='Navigateur trop ancien pour lire un fichier Excel : utilise Chrome, Edge, Firefox ou Safari à jour';
const wbIsXlsx=f=>/\.xlsx$/i.test(f.name||'')||f.type==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Lit un classeur .xlsx dans le navigateur → {pack, report, errors} (scripts vendor/xlsx-lite.js et off-xlsx-import.js). */
async function wbFromXlsx(f){
  if(typeof DecompressionStream!=='function')throw new Error(WB_OLD+'.');
  if(!window.ER2Xlsx||!window.ER2XlsxImport)throw new Error('Module Excel absent : recharge la page.');
  let book;
  try{book=await ER2Xlsx.read(f)}catch(e){throw new Error('Lecture du classeur impossible : '+((e&&e.message)||'fichier illisible.'))}
  return ER2XlsxImport.toPack(book,{source:f.name});
}
/** Télécharge un Blob sous un nom donné (lien temporaire vers une adresse objet). */
function wbSave(blob,name){
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url;a.download=name;a.hidden=true;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const wbRead=file=>new Promise((ok,ko)=>{const r=new FileReader();r.onload=()=>ok(String(r.result||''));r.onerror=()=>ko(new Error('Lecture du fichier impossible.'));r.readAsText(file,'utf-8')});

function drawWorkbook(host,ctx){
  const v=document.createElement('div');host.replaceChildren(v);
  v.className='wb';
  v.innerHTML=`<div class="wb-exp">
      <div class="wb-exp-t"><b>Exporter en Excel</b>
        <p class="hint">Un classeur avec les mêmes feuilles que celui du clan (S1, GDO NovDec, Liste joueur + reso, Sortie, brouillon), plus les membres V2, l'historique et les alliés. Il peut être réimporté ci-dessous.</p>
        <p class="wb-warn" role="note">Ce fichier contient des données personnelles et les notes privées des officiers : ne le partage pas hors des officiers.</p>
      </div>
      <button type="button" class="btn" data-x="exp">Exporter en Excel</button>
    </div>
    <p class="hint">Reprend dans la V2 ce que contient le classeur Excel du clan : membres (actifs et anciens), cases de fiche encore vides, présences depuis le 26/11,
    historique d'avant le 26/11, joueurs et clans alliés, brouillon d'équipes. Rien de ce qui est déjà renseigné en V2 n'est remplacé : les écarts sont listés.
    Les remarques libres du classeur ne sont jamais importées.</p>
    <ol class="wb-steps">
      <li><b>Choisir le classeur</b>
        <p class="hint">Le classeur .xlsx (celui du clan ou un export de la V2), lu dans ton navigateur, ou le fichier .json déjà préparé.</p>
        <label class="btn wb-pick"><input type="file" accept=".xlsx,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/json" data-x="file">Choisir le fichier</label>
        <div class="wb-prog" data-x="prog" hidden><div class="wb-bar"><i data-x="bar"></i></div><span class="wb-pt" data-x="pt"></span></div>
        <div data-x="rep"></div>
      </li>
      <li><b>Analyser</b>
        <p class="hint">Compare le fichier envoyé à la V2, sans rien écrire.</p>
        <div class="wb-acts"><button type="button" class="btn" data-x="scan">Analyser</button><button type="button" class="btn small wb-clear" data-x="clear">Retirer le fichier envoyé</button></div>
      </li>
      <li><b>Importer</b>
        <p class="hint">Une sauvegarde de la base est faite avant. Un second import n'ajoute rien.</p>
      </li>
    </ol>
    <div data-x="out" aria-live="polite"></div>`;
  const out=$('[data-x=out]',v), prog=$('[data-x=prog]',v), bar=$('[data-x=bar]',v), pt=$('[data-x=pt]',v), scanB=$('[data-x=scan]',v);
  const setProg=(i,n,txt)=>{prog.hidden=false;bar.style.width=(n?Math.round(i*100/n):0)+'%';pt.textContent=txt};
  const rep=$('[data-x=rep]',v);

  // Export Excel (lecture seule côté serveur)
  const expB=$('[data-x=exp]',v);
  expB.addEventListener('click',async()=>{
    const was=expB.textContent;expB.disabled=true;expB.textContent='Préparation…';
    try{
      if(!window.ER2Xlsx||!window.ER2XlsxExport)throw new Error('Module Excel absent : recharge la page.');
      const data=await api('workbookExport');
      const blob=await ER2Xlsx.write(ER2XlsxExport.build(data));
      wbSave(blob,ER2XlsxExport.fileName(data&&data.date));
      ui.toast('Classeur exporté.');
    }catch(e){ui.toast(e.message||'Export impossible.','err')}
    finally{expB.disabled=false;expB.textContent=was}
  });
  /** Rapport de lecture du classeur (bloc repliable, ouvert s'il y a des erreurs). */
  function showReport(r,name){
    const lines=(r.report||[]).map(l=>`<li${/^Erreur : /.test(l)?' class="wb-bad"':''}>${esc(l)}</li>`), nerr=(r.errors||[]).length;
    rep.innerHTML=`<details class="wb-d wb-rep"${nerr?' open':''}><summary>Rapport de lecture de « ${esc(name)} » <span class="wb-n${nerr?' wb-n-bad':''}">${esc(nerr?nerr+' erreur'+(nerr>1?'s':''):String(lines.length))}</span></summary><ul>${lines.join('')}</ul></details>`;
  }

  // I. Envoi par morceaux
  $('[data-x=file]',v).addEventListener('change',async e=>{
    const f=e.target.files&&e.target.files[0];e.target.value='';
    if(!f)return;
    out.innerHTML='';rep.innerHTML='';
    try{
      setProg(0,1,'Lecture de « '+f.name+' »…');
      let pack;
      if(wbIsXlsx(f)){
        const r=await wbFromXlsx(f);
        showReport(r,f.name);
        if(r.errors&&r.errors.length)throw new Error(`Le classeur contient ${r.errors.length} erreur${r.errors.length>1?'s':''} (voir le rapport de lecture) : rien n'a été envoyé.`);
        pack=r.pack;
      }else{
        const raw=await wbRead(f);
        try{pack=JSON.parse(raw.replace(/^﻿/,''))}catch(_){throw new Error('Ce fichier n\'est ni un classeur .xlsx ni un fichier JSON valide.')}
      }
      if(!pack||pack.format!==WB_FORMAT||!Array.isArray(pack.members))throw new Error('Ce n\'est pas le fichier préparé pour la reprise du classeur (format '+WB_FORMAT+' attendu).');
      const text=JSON.stringify(pack), parts=wbChunks(text);
      if(parts.length>WB_PARTS)throw new Error('Fichier trop gros.');
      const sha=await wbSha(text);
      for(let i=0;i<parts.length;i++){
        setProg(i,parts.length,`Envoi ${i+1} / ${parts.length}`);
        const body={i,n:parts.length,chunk:parts[i],sha};
        try{await api('workbookStage',body)}catch(err){if(err.status&&err.status<500)throw err;await api('workbookStage',body)} // un nouvel essai
      }
      staged(true);
      setProg(1,1,`Fichier envoyé : ${pack.members.length} membre${pack.members.length>1?'s':''}${pack.built?' · préparé le '+wbDate(pack.built):''}`);
      scan();
    }catch(err){prog.hidden=true;out.innerHTML=`<p class="err">${esc(err.message)}</p>`}
  });

  // II. Aperçu
  async function scan(){
    scanB.disabled=true;
    out.innerHTML='<div class="skeleton wb-sk"></div>';
    try{show(await api('workbookPreview'))}
    catch(e){out.innerHTML=`<p class="err">${esc(e.message)}</p>`}
    finally{scanB.disabled=false;scanB.textContent='Analyser à nouveau'}
  }
  scanB.addEventListener('click',scan);
  const clearB=$('[data-x=clear]',v);
  /** Boutons Analyser / Retirer : seulement s'il reste un fichier envoyé (après un import réussi, le serveur l'a retiré). */
  function staged(on){for(const b of [scanB,clearB])b.style.display=on?'':'none'}   // .btn fixe display : l'attribut hidden ne suffit pas
  clearB.addEventListener('click',async()=>{
    try{await api('workbookClear');prog.hidden=true;out.innerHTML='';rep.innerHTML='';staged(false);ui.toast('Fichier envoyé retiré du serveur.')}
    catch(e){ui.toast(e.message,'err')}
  });

  const list=(title,rows,open,more)=>rows.length?`<details class="wb-d"${open?' open':''}><summary>${esc(title)} <span class="wb-n">${more||rows.length}</span></summary><ul>${rows.join('')}</ul></details>`:'';
  const li=(a,b)=>`<li><b>${esc(a)}</b>${b?` <span>${esc(b)}</span>`:''}</li>`;
  const fv=(f,x)=>f==='om'?'rang '+x:f==='c'?wbClass(x):f==='since'||f==='x'?wbDate(x):x;
  function show(p){
    if(!p||!p.staged){out.innerHTML='<p class="hint wb-calm">Aucun fichier envoyé : choisis d\'abord le classeur .xlsx ou le fichier .json préparé.</p>';return}
    const c=p.counts, k=(n,l,tone)=>`<div class="wb-k${tone&&n?' '+tone:''}"><b>${esc(String(n))}</b><span>${esc(l)}</span></div>`;
    const cut=(n,arr)=>n>arr.length?`${arr.length} sur ${n}`:'';
    const ar=p.archive||{};
    out.innerHTML=`${p.source||p.built?`<p class="hint">Fichier : ${esc(p.source||'classeur')}${p.built?' · préparé le '+esc(wbDate(p.built)):''}</p>`:''}
      <div class="wb-ks">
        ${k(c.matched,'membres reconnus')}${k(c.createActive,'à créer actifs')}${k(c.createOld,'anciens à créer')}${k(c.fill,'champs à compléter')}
        ${k(c.diffs,'différences')}${k(c.presence,'présences')}${k(c.events,'événements d\'archive')}${k(c.att,'présences d\'archive')}
        ${k(c.allies,'joueurs alliés')}${k(c.clans,'clans alliés')}${k(c.draft,'mouvements de brouillon')}${k(c.conflicts,'conflits','no')}${k(c.uncertain,'à confirmer','warn')}
      </div>
      ${p.total?'':'<p class="hint wb-calm">Tout est déjà repris : rien à importer.</p>'}
      ${list('Membres à créer',(p.create||[]).map(m=>li(m.n,[wbClass(m.c),m.a?(m.team?'équipe '+m.team:'sans équipe'):'ancien',m.note].filter(Boolean).join(' · '))),false,cut(c.createActive+c.createOld,p.create||[]))}
      ${list('Champs à compléter (cases vides en V2)',(p.fill||[]).map(x=>li(`${x.n} · ${WB_FIELD[x.field]||x.field}`,fv(x.field,x.v))),false,cut(c.fill,p.fill||[]))}
      ${list('Différences : la V2 garde sa valeur',(p.diffs||[]).map(x=>li(`${x.n} · ${WB_FIELD[x.field]||x.field}`,`V2 garde « ${fv(x.field,x.v2)} », classeur dit « ${fv(x.field,x.wb)} »`)),false,cut(c.diffs,p.diffs||[]))}
      ${list('Reconnus sous une autre écriture',(p.matched||[]).map(m=>li(m.n,`« ${m.wb} » dans le classeur`)))}
      ${list('Présences ajoutées (cases vides seulement)',(p.presenceByDate||[]).map(x=>li(wbDate(x.date),[x.p?`${x.p} GdO`:'',x.v?`${x.v} Veillée / Rite`:''].filter(Boolean).join(', '))))}
      ${list('Événements d\'archive (avant le 26/11)',(p.events||[]).map(x=>li(wbDate(x.date),x.label)),false,cut(c.events,p.events||[]))}
      ${c.att?`<p class="hint">Historique : ${ar.att||0} présence${ar.att>1?'s':''} constatée${ar.att>1?'s':''}, ${ar.ans||0} réponse${ar.ans>1?'s':''}, ${ar.ally||0} participation${ar.ally>1?'s':''} de joueurs alliés.</p>`:''}
      ${list('Joueurs des clans alliés',(p.allies||[]).map(x=>li(x.n,x.what)),false,cut(c.allies,p.allies||[]))}
      ${list('Clans alliés ajoutés',(p.clans||[]).map(x=>li(x,'')))}
      ${list(`Brouillon d'équipes${p.draft&&p.draft.create?' « '+p.draft.name+' » (nouveau)':''}`,((p.draft&&p.draft.moves)||[]).map(x=>li(x.n,'→ '+(x.team||'sans équipe'))),false,cut(c.draft,(p.draft&&p.draft.moves)||[]))}
      ${list('Conflits : rien n\'est importé pour ces lignes',[...(p.conflicts||[]).map(x=>li(`${WB_KIND[x.kind]||''} · ${x.n}`,x.why)),
        ...(p.missing||[]).map(x=>li(`${x.n} (${x.count})`,`introuvable en V2 : ${x.where}`))],true)}
      ${list('À confirmer : jamais appliqué, à vérifier à la main',(p.uncertain||[]).map(x=>li(`${x.a} ↔ ${x.b}`,x.why)),true)}
      ${p.total?'<button type="button" class="btn main stg-full" data-x="go">Importer</button>':''}`;
    const go=$('[data-x=go]',out);
    if(go)go.addEventListener('click',async()=>{
      const parts=wbParts(c).map(([n,a,b])=>`${n} ${n>1?b:a}`);
      if(!await ui.confirm(`Ajouter en V2 : ${parts.join(', ')}.\nRien de ce qui est déjà renseigné en V2 n'est remplacé ; les conflits et les lignes à confirmer ne sont pas importés.\nUne sauvegarde de la base est faite avant.`,{title:'Importer le classeur',ok:'Importer'}))return;
      go.disabled=true;
      try{
        const j=await api('workbookImport',{sig:p.sig});
        ctx.data=j;
        ui.toast(`Classeur importé : ${j.imported} ajout${j.imported>1?'s':''}`);
        done(j);
      }catch(e){ui.toast(e.message,'err');go.disabled=false;if(e.status===409)scan()}
    });
  }
  // III bis. Bilan de l'import, sans nouvelle analyse : après un import réussi, le serveur a retiré le fichier envoyé
  function done(j){
    const c=j.done||{}, k=(n,l)=>`<div class="wb-k"><b>${esc(String(n))}</b><span>${esc(l)}</span></div>`;
    staged(!j.cleared);
    prog.hidden=true;
    out.innerHTML=`<p class="wb-calm"><b>Import terminé</b></p>
      <div class="wb-ks">${wbParts(c).map(([n,a,b])=>k(n,n>1?b:a)).join('')}${c.conflicts?k(c.conflicts,'conflits non importés'):''}</div>
      ${j.cleared?'<p class="hint">Le fichier envoyé a été retiré du serveur. Pour une nouvelle reprise, choisis à nouveau le classeur.</p>'
        :'<button type="button" class="btn" data-x="rescan">Relancer l\'analyse</button>'}`;
    const rb=$('[data-x=rescan]',out);
    if(rb)rb.addEventListener('click',scan);
  }
}

ER2.settingsSections.register('workbook',{order:86,title:'Import / export Excel',wide:true,render:(v,ctx)=>drawWorkbook(v,ctx)});
