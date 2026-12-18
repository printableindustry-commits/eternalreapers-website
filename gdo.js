'use strict';
// Officiers : Statistiques › GdO par équipe (#/stats/gdo). Pour une GdO passée : une équipe, un tableau (présences saisies
// par son chef de guerre, joueurs vus hors groupe ou hors clan), son résultat, et les captures déposées si elles existent.
// Données : gdoTeams (officiers). Captures : galerie et visionneuse de captures.js (ER2.capGallery).
// Lecture : résumé de la GdO, filtre (À compléter / Complètes / Toutes), une ligne repliée par équipe (état du tableau,
// résultat, captures) qu'on ouvre pour corriger ; les autres GdO à compléter sont regroupées par date en bas.
(()=>{
  const ANN={oui:['Annoncé présent','ok','Oui'],non:['Annoncé absent','no','Non'],pas_sur:['Pas sûr','neutral','?'],'':['Sans réponse','line','—']};
  const REAL={oui:['Présent','ok'],non:['Absent','no'],'':['Non saisi','line']};
  const when=e=>`${ui.fmtDay(e.date)}${e.time?' · '+e.time:''}${e.cancelled?' (annulée)':''}`;
  const TAB={};   // onglet choisi par bloc (conservé à l'actualisation)
  let ROSTER=[], CLS=[]; // membres actifs et classes (pour identifier un pseudo non reconnu)
  // Présences modifiées et pas encore enregistrées de la GdO affichée : {partie: {joueur: valeur}}. Gardées hors du dessin :
  // redessiner une carte (enregistrement, capture, pseudo associé) n'efface jamais les modifications des autres équipes.
  let EV='', EDIT={}, TEAMS={}, refresh=null, seq=0;
  let OPEN=new Set(), FILT='todo';   // équipes ouvertes, filtre choisi (gardés à l'actualisation de la même GdO)
  const cardOf=(root,part)=>$(`.gdo-team[data-part="${CSS.escape(part)}"]`,root);
  /** Envoie les présences modifiées de ces équipes, l'une après l'autre ; une erreur laisse le reste modifié. */
  async function saveParts(parts){
    const done=[];
    try{
      for(const part of parts){
        const rows=Object.entries(EDIT[part]||{}).map(([id,v])=>({id,v})), card=cardOf($('#view'),part);
        if(!rows.length)continue;
        if(card)card.inert=true;
        try{await api('setPresenceBatch',{event:EV,part,rows})}finally{if(card)card.inert=false}
        rows.forEach(x=>{const r=TEAMS[part]&&TEAMS[part].rows.find(y=>y.id===x.id);if(r)r.real=x.v});
        delete EDIT[part];done.push(part);
      }
    }catch(e){if(done.length&&refresh)refresh(done);throw e}
  }
  ER2.guards.push({dirty:()=>Object.keys(EDIT).length>0&&!!$('#view .gdo'),drop(){EDIT={}},save:()=>saveParts(Object.keys(EDIT)).then(()=>true)});
  // Autre écran affiché : on repart de la dernière GdO. Même écran redessiné (actualisation automatique) : on garde la GdO choisie
  document.addEventListener('er2:render',e=>{if(e.detail.view!=='stats'||e.detail.sub!=='gdo'){EV='';EDIT={};OPEN=new Set()}});

  /** État du tableau d'une équipe : done (complet), part (commencé), none (rien saisi), empty (personne placé). */
  function stateOf(t){
    const total=t.real.oui+t.real.non+t.real.sans, done=total-t.real.sans;
    const k=!total?'empty':!t.real.sans?'done':done?'part':'none';
    const b=k==='done'?ui.badge('Complet','ok'):k==='part'?ui.badge(`Incomplet · ${done}/${total} saisis`,'neutral',`${done}/${total} saisis`)
      :k==='none'?ui.badge('Rien saisi','no'):ui.badge('Personne placé','line');
    return {k,total,done,badge:b,todo:k==='part'||k==='none'};
  }

  /** Bloc « Saisie du chef de guerre » : a-t-il saisi quelque chose, quand, et où en est le tableau. */
  function chiefPane(t){
    const c=t.chiefEntry||{n:0,last:0,who:''}, total=t.real.oui+t.real.non+t.real.sans;
    const d=ts=>{const x=new Date(ts*1000),p=n=>String(n).padStart(2,'0');return `${p(x.getDate())}/${p(x.getMonth()+1)} à ${p(x.getHours())}:${p(x.getMinutes())}`};
    const state=!t.leader?ui.badge('Pas de chef de guerre','line')
      :c.n?ui.badge('Le chef a saisi','ok'):t.real.sans<total?ui.badge('Rempli, mais pas par le chef','neutral','Rempli autrement'):ui.badge('Rien saisi','no');
    return `<p class="gdo-cstate">${state}</p>
      <dl class="gdo-cdl">
        <div><dt>Chef de guerre</dt><dd>${esc(t.leader||'—')}</dd></div>
        <div><dt>Dernière saisie du chef</dt><dd>${c.n?esc(d(c.last)):'Aucune trace'}</dd></div>
        <div><dt>Enregistrements du chef</dt><dd>${c.n}</dd></div>
        <div><dt>Tableau</dt><dd>${t.real.oui} présent${t.real.oui>1?'s':''} · ${t.real.non} absent${t.real.non>1?'s':''} · <b>${t.real.sans}</b> non saisi${t.real.sans>1?'s':''} sur ${total}</dd></div>
        <div><dt>Résultat${t.battle?' de la bataille '+esc(t.battle):''}</dt><dd>${t.result==='gagne'?'Gagné':t.result==='perdu'?'Perdu':'Non saisi'}</dd></div>
      </dl>
      <div class="gdo-clog" data-x="clog"><div class="dc" data-x="ccal"></div><div><p class="muted gdo-clh" data-x="clhead">Historique des saisies du chef…</p><ul class="gdo-cl-list" data-x="cllist"></ul></div></div>
      <p class="hint">Ces traces viennent du journal des actions du site : les saisies faites avant la mise en ligne de ce suivi n'y figurent pas, et une saisie faite par un officier n'est pas comptée comme celle du chef.</p>`;
  }

  function teamCard(t){
    const name=t.team!==null&&t.team!==undefined?`Équipe ${esc(t.team)}${t.teamName?' · '+esc(t.teamName):''}`:`Partie ${esc(t.part)}`;
    const wb=t.battle?'Bataille '+t.battle+' : ':'';
    const res=t.result==='gagne'?ui.badge(wb+(wb?'gagnée':'Gagné'),'ok'):t.result==='perdu'?ui.badge(wb+(wb?'perdue':'Perdu'),'no'):wb?'':ui.badge('Résultat non saisi','line','Sans résultat');
    const rows=t.rows.map(r=>{
      const a=ANN[r.ann]||ANN[''], p=REAL[r.real]||REAL[''];
      const tag=r.sub?ui.badge('Remplaçant','gold','Rempl.'):r.ext?ui.badge('Non reconnu','no'):r.guest?ui.badge(r.locked?'Vu, présence tenue par son équipe':'Hors groupe','neutral','Hors groupe'):'';
      // Pseudo non reconnu : l'officier l'associe à un membre (le pseudo devient un alias) ou l'ajoute au clan (recrue)
      const fix=r.ext?`<div class="gdo-fix" data-guest="${esc(r.id)}">
          <select data-x="who" aria-label="${esc('Membre correspondant à « '+r.n+' »')}"><option value="">Associer à un membre…</option>${ROSTER.map(m=>`<option value="${esc(m.id)}">${esc(m.n)}${m.team?' · '+esc(m.team):''}</option>`).join('')}</select>
          <button type="button" class="btn small" data-x="link">Associer</button>
          <span class="gdo-or">ou</span>
          <select data-x="cls" aria-label="Classe de la recrue"><option value="">Classe…</option>${CLS.map(c=>`<option value="${esc(c)}">${esc(CLASSES[c]||c)}</option>`).join('')}</select>
          <button type="button" class="btn small" data-x="add">Ajouter au clan</button></div>`:'';
      return `<tr class="${r.guest?'g-guest':''}"><td class="gn"><span class="ci-nm">${r.ext?'':ER2.classIcon(r.c)}<b>${esc(r.n)}</b></span>${tag?` <span class="g-subtag">${tag}</span>`:''}${fix}</td>
        <td>${r.guest||!ANN[r.ann]||r.ann===''?'':ui.badge(a[0]+(r.abs&&r.ann==='non'?' (déclaré)':''),a[1],a[2])}</td>
        <td class="gdo-p" data-id="${esc(r.id)}">${r.ext?ui.badge('Présent','ok'):r.locked?'<span class="muted">—</span>':''}${r.auto?'<span class="g-auto" title="Venu d\'une capture">auto</span>':''}</td></tr>`;
    }).join('');
    const st=stateOf(t), open=OPEN.has(t.part), nc=(t.captures||[]).length;
    const code=t.team!==null&&t.team!==undefined?String(t.team):t.part==='T'?'Unique':String(t.part);
    const plain=(t.team!==null&&t.team!==undefined?'Équipe '+t.team+(t.teamName?' · '+t.teamName:''):'Partie '+t.part)+' · chef : '+(t.leader||'—');
    return `<section class="card gdo-team gdo-s-${st.k}${open?' open':''}" data-part="${esc(t.part)}" data-state="${st.todo?'todo':'ok'}">
      <button type="button" class="gdo-tile" data-x="toggle" aria-expanded="${open}" aria-controls="gdo-b-${esc(t.part)}" title="${esc(plain)}">
        <span class="gdo-t1"><b class="gdo-code">${esc(code)}</b>${t.teamName?`<span class="gdo-tn">${esc(t.teamName)}</span>`:''}<span class="gdo-chev" aria-hidden="true"></span></span>
        <span class="gdo-t2">${st.badge}${!t.battle&&t.result==='gagne'?ui.badge('Gagné','ok'):!t.battle&&t.result==='perdu'?ui.badge('Perdu','no'):''}</span>
        <span class="gdo-t3 muted"><span class="gdo-chef">${esc(t.leader||'Sans chef')}</span>${nc?`<span class="gdo-nc" title="${nc} capture${nc>1?'s':''}">${nc} capt.</span>`:''}</span>
      </button>
      <div class="gdo-body card" id="gdo-b-${esc(t.part)}"${open?'':' hidden'}>
      <div class="gdo-bh"><h2 class="ct">${name}</h2><span class="muted">${t.part!==t.team?esc(t.part==='T'?'Partie unique':'Partie '+t.part)+' · ':''}Chef : ${esc(t.leader||'—')} · ${st.total?`${t.real.oui} présent${t.real.oui>1?'s':''} · ${t.real.non} absent${t.real.non>1?'s':''} · ${t.real.sans} non saisi${t.real.sans>1?'s':''}`:'personne placé'}</span>${res}
        <button type="button" class="btn small gdo-close" data-x="close">Fermer</button></div>
      <div class="gdo-tabs" role="tablist" aria-label="Affichage de l'équipe"><button type="button" role="tab" class="on" data-tab="table" aria-selected="true">Présences</button><button type="button" role="tab" data-tab="chief" aria-selected="false">Suivi du chef de guerre</button></div>
      <div class="gdo-pane" data-pane="table">
      ${t.rows.length?`<div class="tblwrap"><table class="gtbl gdo-tbl"><thead><tr><th>Joueur</th><th>Annoncé</th><th>Présence</th></tr></thead><tbody>${rows}</tbody></table></div>`
        :'<p class="hint">Personne n\'est placé dans cette partie.</p>'}
      ${t.rows.some(r=>!r.ext&&!r.locked)?`<div class="gdo-save"><button type="button" class="btn small main" data-x="saveTeam" disabled>Enregistrer les présences</button><span class="muted" data-x="dirtyTeam"></span></div>`:''}
      ${typeof ER2.capRead==='function'&&t.rows.length?`<div class="gdo-ocr"><button type="button" class="btn small" data-x="ocrOpen" aria-expanded="false">Remplir avec une capture</button><div class="gocr cr-ocr" data-x="ocr" hidden></div></div>`:''}
      <div class="gdo-caps" data-x="caps"></div>
      </div>
      <div class="gdo-pane gdo-chief" data-pane="chief" hidden>${chiefPane(t)}</div>
      </div>
    </section>`;
  }

  const ROUND={gagne:['Guerre gagnée','ok'],perdu:['Guerre perdue','no'],egalite:['Égalité 2-2','neutral'],'':['Guerre non terminée','line']};
  /** GdO en 25 contre 25 : les quatre batailles sur une ligne (résultat modifiable) et l'issue de la guerre. */
  function battleBar(j){
    if(!(j.battles||[]).length)return '';
    const r=j.round, st=ROUND[r.state]||ROUND[''];
    return `<section class="card gdo-bats"><div class="gdo-bath"><h2 class="ct">Batailles <small class="muted">25 contre 25</small></h2>
        <span class="gdo-round">${ui.badge(st[0],st[1])} <span class="muted">${r.won} gagnée${r.won>1?'s':''} · ${r.lost} perdue${r.lost>1?'s':''} sur ${r.total}</span></span>
        ${r.tie?'<span class="gdo-tie"><span class="muted">Départagée au score, le jeu affiche :</span><span data-x="tie"></span></span>':''}</div>
      <div class="gdo-batl">${j.battles.map(b=>`<div class="gdo-bat" data-bat="${esc(b.id)}"><div class="gdo-b1"><b class="gdo-code">${esc(b.id)}</b><span class="gdo-chef">${esc(b.leader||'Sans chef de bataille')}</span></div>
        <div class="gdo-b2 muted">${b.real.oui} présent${b.real.oui>1?'s':''}${b.real.sans?` · ${b.real.sans} non saisi${b.real.sans>1?'s':''}`:''}</div><div data-x="bres"></div></div>`).join('')}</div></section>`;
  }
  /** Résumé de la GdO affichée et filtre des équipes. */
  function sumBar(teams,bats){
    const st=teams.map(stateOf), n=k=>st.filter(x=>x.k===k).length, todo=st.filter(x=>x.todo).length;
    const of=(bats||[]).length?bats:teams, res=of.filter(t=>t.result==='gagne'||t.result==='perdu').length, caps=teams.reduce((a,t)=>a+(t.captures||[]).length,0);
    if(FILT==='todo'&&!todo)FILT='all';   // rien à compléter : on montre toutes les équipes
    const chip=(k,l,c)=>`<button type="button" data-filt="${k}" class="${FILT===k?'on':''}" aria-pressed="${FILT===k}">${l} <span class="gdo-n">${c}</span></button>`;
    return `<div class="gdo-sumbar">
      <ul class="gdo-kpis">
        <li class="${todo?'warn':'ok'}"><b>${todo}</b><span>tableau${todo>1?'x':''} à compléter</span></li>
        <li><b>${n('done')}</b><span>complet${n('done')>1?'s':''}</span></li>
        <li><b>${res}/${of.length}</b><span>${of===teams?'résultats saisis':'batailles saisies'}</span></li>
        <li><b>${caps}</b><span>capture${caps>1?'s':''}</span></li>
      </ul>
      <div class="gdo-filt" role="group" aria-label="Afficher les équipes">${chip('todo','À compléter',todo)}${chip('done','Complètes',n('done'))}${chip('all','Toutes',teams.length)}</div>
    </div>`;
  }
  /** Autres GdO passées dont un tableau est incomplet : une ligne par GdO (date, nombre d'équipes), un clic l'ouvre. */
  function otherCard(todo,cur){
    const by={};todo.filter(t=>t.event!==cur).forEach(t=>{const g=by[t.event]=by[t.event]||{event:t.event,date:t.date,n:0,miss:0};g.n++;g.miss+=t.missing});
    const list=Object.values(by).sort((a,b)=>b.date.localeCompare(a.date));
    if(!list.length)return '<p class="gdo-ok gdo-other">✓ Les autres GdO des 60 derniers jours ont tous leurs tableaux complets.</p>';
    return `<section class="card gdo-other"><h2 class="ct">Autres GdO à compléter <span class="muted">(${list.length})</span></h2>
      <p class="hint">Tableaux de présence incomplets sur d'autres GdO passées. Clique pour l'ouvrir.</p>
      <ul>${list.map(g=>`<li><button type="button" data-todo-ev="${esc(g.event)}"><b>${esc(ui.fmtDay(g.date))}</b>
        <span class="muted">${g.n} équipe${g.n>1?'s':''} incomplète${g.n>1?'s':''} · ${g.miss} joueur${g.miss>1?'s':''} sans saisie</span></button></li>`).join('')}</ul></section>`;
  }
  const applyFilt=box=>{$$('.gdo-team',box).forEach(c=>c.hidden=FILT==='todo'?c.dataset.state!=='todo':FILT==='done'?!c.classList.contains('gdo-s-done'):false);
    $$('.gdo-grp',box).forEach(g=>g.hidden=!$$('.gdo-team',g).some(c=>!c.hidden));
    const none=$('.gdo-none',box);if(none)none.hidden=$$('.gdo-team',box).some(c=>!c.hidden)};
  /** Équipes rangées par groupe (8.1, 8.2, 8.3 sur une ligne) ; une partie sans numéro de groupe forme sa propre ligne. */
  function groups(teams){
    const m=new Map();
    teams.forEach(t=>{const p=String(t.part), i=p.indexOf('.'), k=i>0?p.slice(0,i):'~'+p;if(!m.has(k))m.set(k,[]);m.get(k).push(t)});
    return [...m.values()];
  }

  async function gdoView(root,ctx,key){
    const my=++seq;
    root.innerHTML='<p class="hint">Chargement…</p>';
    let j;
    try{j=await api('gdoTeams',key?{event:key}:{})}catch(e){if(my===seq){EV='';EDIT={};root.innerHTML=`<p class="err">${esc(e.message)}</p>`}return}
    if(my!==seq)return;
    if(j.event!==EV){EV=j.event||'';EDIT={};OPEN=new Set();FILT='todo';if(j.teams&&j.teams.length===1)OPEN.add(j.teams[0].part)}
    if(!j.event){root.innerHTML=ui.card({title:'GdO par équipe',body:'<p class="hint">Aucune GdO passée sur les 60 derniers jours.</p>'});return}
    ROSTER=j.roster||[];CLS=j.classes||[];TEAMS={};
    const evs=j.events.some(e=>e.key===j.event)?j.events:[j.info].concat(j.events);
    root.innerHTML=`<div class="gdo">
      <div class="gdo-bar"><label class="gfield"><span>GdO</span><select data-x="ev" aria-label="Choisir la GdO">${evs.map(e=>`<option value="${esc(e.key)}"${e.key===j.event?' selected':''}>${esc(e.label)} · ${esc(when(e))}</option>`).join('')}</select></label>
        <p class="muted gdo-help">Où en est chaque équipe sur cette GdO. Ouvre une équipe pour corriger ses présences, lire une capture ou voir celles déposées.</p></div>
      ${j.teams.length?battleBar(j)+sumBar(j.teams,j.battles)+`<div class="gdo-grid">${groups(j.teams).map(g=>`<div class="gdo-grp">${g.map(teamCard).join('')}</div>`).join('')}<p class="gdo-ok gdo-none" hidden>✓ Rien à afficher avec ce filtre.</p></div>`:'<p class="hint">Aucune équipe pour cette GdO.</p>'}
      ${otherCard(j.todo||[],j.event)}
    </div>`;
    const box=$('.gdo',root);
    /** Relit la GdO et remplace sur place les cartes demandées (toutes sans argument, sauf celles où une capture est en cours de lecture). */
    refresh=async(parts,from)=>{
      let n;try{n=await api('gdoTeams',{event:j.event})}catch(e){ui.toast(e.message,'err');return}
      if(!box.isConnected)return;
      if(n.teams.map(t=>t.part).join()!==j.teams.map(t=>t.part).join())return gdoView(root,ctx,j.event);
      ROSTER=n.roster||[];CLS=n.classes||[];
      const tile=p=>$('.gdo-tile',cardOf(box,p)), ref=(parts||[from])[0], y0=ref?tile(ref).getBoundingClientRect().top:0;
      n.teams.forEach(t=>{
        const c=cardOf(box,t.part), ocr=$('[data-x=ocr]',c);
        if(parts?!parts.includes(t.part):t.part!==from&&ocr&&!ocr.hidden)return;
        c.replaceWith(ui.el(teamCard(t)));bindTeam(t);
      });
      const sb=$('.gdo-sumbar',box);if(sb)sb.replaceWith(ui.el(sumBar(n.teams,n.battles)));
      const bb=$('.gdo-bats',box);if(bb&&n.battles.length){bb.replaceWith(ui.el(battleBar(n)));bindBattles(n)}
      const old=$('.gdo-other',box);if(old)old.replaceWith(ui.el(otherCard(n.todo||[],j.event)));
      applyFilt(box);
      if(ref)scrollBy(0,tile(ref).getBoundingClientRect().top-y0);       // la carte ne bouge pas à l'écran
      ER2.tblMore();
    };
    j.teams.forEach(bindTeam);
    bindBattles(j);
    applyFilt(box);

    /** Résultat de chaque bataille et, à 2-2, issue de la guerre : un clic enregistre, un second efface. */
    function bindBattles(d){
      const MAP={gagne:'oui',perdu:'non'}, BACK={oui:'gagne',non:'perdu'};
      const put=(host,val,label,yes,no,send)=>{
        const t=ui.presenceToggle(MAP[val]||'',async v=>{
          $$('button',t).forEach(b=>b.disabled=true);
          try{await send(BACK[v]||'');ui.toast('Résultat enregistré');await refresh(null,'')}
          catch(e){t.set(MAP[val]||'');ui.toast(e.message,'err')}
          finally{$$('button',t).forEach(b=>b.disabled=false)}
        },{yes,no,label});
        host.appendChild(t);
      };
      (d.battles||[]).forEach(b=>put($(`.gdo-bat[data-bat="${CSS.escape(b.id)}"] [data-x=bres]`,box),b.result,'Résultat de la bataille '+b.id,'Gagné','Perdu',result=>api('setResult',{event:j.event,part:'B'+b.id,result})));
      const tie=$('[data-x=tie]',box);
      if(tie)put(tie,d.round.state==='egalite'?'':d.round.state,'Issue de la guerre','Gagnée','Perdue',v=>api('setRound',{event:j.event,v}));
    }

    /** Branche une carte d'équipe : onglets, présences modifiables par les officiers, lecture d'une capture, galerie. */
    function bindTeam(t){
      const card=cardOf(box,t.part);if(!card)return;
      TEAMS[t.part]=t;
      const showTab=k=>{card.querySelectorAll('.gdo-tabs [data-tab]').forEach(b=>{const on=b.dataset.tab===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',on)});
        card.querySelectorAll('.gdo-pane').forEach(p=>p.hidden=p.dataset.pane!==k);TAB[t.part]=k};
      card.querySelector('.gdo-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b)showTab(b.dataset.tab)});
      // Ouvrir / fermer l'équipe (les modifications non enregistrées restent en mémoire, carte fermée ou non)
      const toggle=()=>{
        const open=!OPEN.has(t.part);if(open)OPEN.add(t.part);else OPEN.delete(t.part);
        card.classList.toggle('open',open);$('.gdo-body',card).hidden=!open;
        const h=$('[data-x=toggle]',card);h.setAttribute('aria-expanded',String(open));
        if(open){ER2.tblMore();const b=$('.gdo-body',card);if(b.getBoundingClientRect().bottom>innerHeight)$('.gdo-tile',card).scrollIntoView({block:'start',behavior:'smooth'})}
        else h.focus();
      };
      $('[data-x=toggle]',card).addEventListener('click',toggle);
      $('[data-x=close]',card).addEventListener('click',toggle);
      let clState=null;
      const loadLog=async()=>{
        const st=clState||(clState={month:'',day:''});
        let j;try{j=await api('activityList',{month:st.month,role:'chef',day:st.day,team:t.team===null||t.team===undefined?'':String(t.team),uid:t.leaderId||'',order:'desc'})}catch(e){$('[data-x=clhead]',card).textContent=e.message;return}
        st.month=j.month;
        const d2=ts=>{const x=new Date(ts*1000),p=n=>String(n).padStart(2,'0');return `${p(x.getDate())}/${p(x.getMonth()+1)} ${p(x.getHours())}:${p(x.getMinutes())}`};
        ER2.dayCal($('[data-x=ccal]',card),{month:j.month,days:j.days,sel:st.day,
          onMonth:dl=>{const [yy,mm]=j.month.split('-').map(Number),tt=new Date(Date.UTC(yy,mm-1+dl,1));st.month=tt.getUTCFullYear()+'-'+String(tt.getUTCMonth()+1).padStart(2,'0');st.day='';loadLog()},
          onPick:d=>{st.day=d;loadLog()}});
        $('[data-x=clhead]',card).textContent=j.total?`${j.total} saisie${j.total>1?'s':''} du chef ${st.day?'le '+st.day.slice(8)+'/'+st.day.slice(5,7):'ce mois-ci'}`:`Aucune saisie du chef ${st.day?'ce jour-là':'ce mois-ci'}.`;
        $('[data-x=cllist]',card).innerHTML=j.rows.map(r=>`<li><span class="t">${esc(d2(r.ts))} · ${esc(r.n)}</span><span>${esc(r.a)}${r.d?` <span class="muted">· ${esc(r.d)}</span>`:''}</span></li>`).join('');
      };
      card.querySelector('[data-tab=chief]').addEventListener('click',()=>{if(!clState)loadLog()});
      if(TAB[t.part]==='chief'){showTab('chief');loadLog()}
      const edits=()=>Object.keys(EDIT[t.part]||{}).length;
      const paint=()=>{const n=edits();const b=$('[data-x=saveTeam]',card);if(b)b.disabled=!n;const d=$('[data-x=dirtyTeam]',card);if(d)d.textContent=n?`${n} modification${n>1?'s':''} non enregistrée${n>1?'s':''}`:''};
      const set=(r,v)=>{const e=EDIT[t.part]=EDIT[t.part]||{};if(v===r.real)delete e[r.id];else e[r.id]=v;if(!Object.keys(e).length)delete EDIT[t.part]};
      // Modifications en attente reprises sur les lignes encore modifiables
      const kept=EDIT[t.part]||{};delete EDIT[t.part];
      t.rows.forEach(r=>{
        if(r.ext||r.locked)return;
        const td=$(`.gdo-p[data-id="${CSS.escape(r.id)}"]`,card);if(!td)return;
        if(r.id in kept)set(r,kept[r.id]);
        td.prepend(ui.presenceToggle(r.id in kept?kept[r.id]:r.real,v=>{set(r,v);paint()},{label:'Présence de '+r.n}));
      });
      paint();
      const sb=$('[data-x=saveTeam]',card);
      if(sb)sb.addEventListener('click',async()=>{
        if(!edits())return;
        sb.disabled=true;
        try{await ER2.sending(saveParts([t.part]));ui.toast('Présences enregistrées');paint();await refresh([t.part])}
        catch(e){ui.toast(e.message,'err');paint()}
      });
      // Remplir avec une capture (capread.js, lecture sur l'appareil) : même parcours que le chef, pour l'équipe de cette carte
      const ob=$('[data-x=ocrOpen]',card), oh=$('[data-x=ocr]',card);
      if(ob&&oh)ob.addEventListener('click',()=>{
        const open=oh.hidden;oh.hidden=!open;ob.setAttribute('aria-expanded',String(open));
        if(!open||oh.dataset.ready)return;
        oh.dataset.ready='1';
        ER2.capRead(oh,{event:j.event,type:'g',part:t.part,battle:t.battle,rows:t.rows,result:t.result||'',capCount:(t.captures||[]).length,compact:true,
          guard:async()=>!edits()||ui.confirm('Des présences de cette équipe ne sont pas enregistrées. Continuer sans les enregistrer ?',{ok:'Continuer'}),
          setResult:t.team!==null&&t.team!==undefined?async result=>{await api('setResult',{event:j.event,team:t.team,result});t.result=result}:null,
          onApplied:()=>{delete EDIT[t.part];return refresh(null,t.part).then(()=>{const c=cardOf(root,t.part);if(c)$('.gdo-tile',c).scrollIntoView({block:'start'})})},
          // Aperçu dans le tableau de l'équipe (rien n'est enregistré avant « Valider »)
          onPreview:p=>card.querySelectorAll('td.gdo-p[data-id]').forEach(td=>{
            const id=td.dataset.id, tr=td.closest('tr'), v=!p?'':p.present.includes(id)?'oui':p.absent.includes(id)?'non':'';
            tr.classList.toggle('cr-pre-oui',v==='oui');tr.classList.toggle('cr-pre-non',v==='non');
            let tag=$('.cr-pre-tag',td);
            if(!v){if(tag)tag.remove();return}
            if(!tag){tag=document.createElement('span');tag.className='cr-pre-tag';td.prepend(tag)}
            tag.textContent=v==='oui'?'lu : présent':'lu : absent';
          })});
      });
      const host=$('[data-x=caps]',card);
      if(host&&ER2.capGallery)ER2.capGallery(host,{caps:t.captures,title:'Captures',empty:'Aucune capture déposée.',canDelete:'all'});
    }

    // Changer de GdO : la question est posée s'il reste des présences non enregistrées
    $('[data-x=ev]',box).addEventListener('change',async e=>{
      const s=e.target;
      if(await ER2.canLeave())gdoView(root,ctx,s.value);else s.value=EV;
    });
    box.addEventListener('click',async e=>{
      // « À compléter » : ouvre la GdO (si ce n'est pas celle affichée) et place la carte de l'équipe en vue
      const td=e.target.closest('[data-todo-ev]');
      if(td){
        if(td.dataset.todoEv!==EV){if(!(await ER2.canLeave()))return;await gdoView(root,ctx,td.dataset.todoEv);const v=$('.gdo',root);if(v)v.scrollIntoView({block:'start',behavior:'smooth'})}
        return;
      }
      const fb=e.target.closest('[data-filt]');
      if(fb){FILT=fb.dataset.filt;$$('[data-filt]',box).forEach(b=>{const on=b===fb;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on))});applyFilt(box);return}
      const b=e.target.closest('.gdo-fix [data-x=link], .gdo-fix [data-x=add]');if(!b)return;
      const fix=b.closest('.gdo-fix'), part=b.closest('.gdo-team').dataset.part, guest=fix.dataset.guest, seen=guest.slice(2);
      let body;
      if(b.dataset.x==='link'){
        const id=$('[data-x=who]',fix).value;if(!id)return ui.toast('Choisis le membre correspondant.','info');
        const m=ROSTER.find(x=>x.id===id);
        if(!(await ui.confirm(`« ${seen} » est ${m?m.n:'ce membre'} ? Le pseudo lu devient un alias : les prochaines captures le reconnaîtront.`,{ok:'Associer'})))return;
        body={event:j.event,part,guest,id};
      }else{
        const c=$('[data-x=cls]',fix).value;if(!c)return ui.toast('Choisis la classe de la recrue.','info');
        if(!(await ui.confirm(`Ajouter « ${seen} » au clan (${CLASSES[c]||c}) ? Un code personnel lui est créé ; place-le ensuite dans une équipe.`,{ok:'Ajouter au clan'})))return;
        body={event:j.event,part,guest,create:true,c};
      }
      b.disabled=true;
      try{const r=await api('captureResolve',body);ui.toast(`« ${seen} » → ${r.n}`);await refresh(null,part)}
      catch(err){ui.toast(err.message,'err');b.disabled=false}
    });
  }

  if(ER2.page==='officiers')ER2.subs.register('stats','gdo',{label:'GdO par équipe',short:'GdO',order:14,wide:true,render:(root,ctx)=>gdoView(root,ctx,EV)});
})();
