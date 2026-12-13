'use strict';
// Officiers : Statistiques › Archive Excel (#/stats/history). Archive d'avant le 26/11 importée du classeur (db.archive) :
// chiffres clés, tableau par événement (feuille : noms par statut, alliés des Rites par clan, correction, suppression),
// tableau par joueur (recherche, tri par taux, feuille : historique du joueur). Lecture par archiveView, officiers seulement.
(()=>{
  const TYPES={g:'GdO',r:'Veillée / Rite',tw:'Tours'};
  const ATT={oui:['Présent','ok'],non:['Absent','no'],pe:['PE','neutral']};
  const ANS={oui:['Oui','ok'],pas_sur:['Pas sûr','gold'],non:['Non','no']};
  const pct=(a,b)=>b?Math.round(a/b*100):null;
  const rateTxt=r=>r===null?'—':r+' %';
  const plural=(n,one,many)=>`${n} ${n>1?(many||one+'s'):one}`;
  const evLabel=e=>e.label||(e.type==='g'?'GdO':e.type==='r'?'Rite':'Guerre des tours');
  const day=d=>ui.fmtDay(d,{year:true});
  let pq='', sort={k:'g',dir:-1};   // recherche et tri du tableau par joueur (gardés d'un affichage à l'autre)

  /** Comptes d'un événement : présence constatée, réponses, alliés. */
  function evCounts(A,key){
    const c={oui:0,non:0,pe:0,a_oui:0,a_non:0,a_pas_sur:0,ally:0};
    for(const v of Object.values(A.att[key]||{}))c[v]++;
    for(const v of Object.values(A.ans[key]||{}))c['a_'+v]++;
    c.ally=Object.keys(A.ally[key]||{}).length;
    return c;
  }
  /** Par joueur : {g,r,tw:{oui,non,pe,tot,rate}} ; taux = présents / (présents + absents), les PE ne comptent pas. */
  function players(A){
    const typeOf=Object.fromEntries(A.events.map(e=>[e.key,e.type]));
    const out={};
    const get=id=>out[id]||(out[id]={id,m:A.members[id]||{n:id,c:'',a:0,team:''},g:{oui:0,non:0,pe:0},r:{oui:0,non:0,pe:0},tw:{oui:0,non:0,pe:0},ans:0});
    for(const [k,cells] of Object.entries(A.att))if(typeOf[k])for(const [id,v] of Object.entries(cells))get(id)[typeOf[k]][v]++;
    for(const [k,cells] of Object.entries(A.ans))if(typeOf[k])for(const id of Object.keys(cells))get(id).ans++;
    for(const p of Object.values(out))for(const t of ['g','r','tw']){const s=p[t];s.tot=s.oui+s.non;s.rate=pct(s.oui,s.tot)}
    return Object.values(out);
  }
  const ratio=s=>s.tot||s.pe?`${s.oui}/${s.tot}${s.rate===null?'':` <small class="muted">(${s.rate} %)</small>`}${s.pe?` <small class="muted">+${s.pe} PE</small>`:''}`:'<span class="muted">—</span>';

  /* ---------- feuilles ---------- */
  function evSheet(A,e,redraw){
    const name=id=>(A.members[id]||{n:id}).n;
    const att=A.att[e.key]||{}, ans=A.ans[e.key]||{}, ally=A.ally[e.key]||{};
    const group=(cells,vals,title)=>vals.map(([v,[lab,kind]])=>{
      const ids=Object.keys(cells).filter(id=>cells[id]===v).sort((a,b)=>name(a).localeCompare(name(b),'fr',{sensitivity:'base'}));
      return ids.length?`<div class="arc-grp"><h3>${esc(title)} · ${ui.badge(lab,kind)} <small class="muted">${ids.length}</small></h3><p class="arc-names">${ids.map(id=>`<span${(A.members[id]||{}).a?'':' class="muted"'}>${esc(name(id))}</span>`).join(', ')}</p></div>`:'';
    }).join('');
    const clans={};
    for(const [id,v] of Object.entries(ally)){const p=A.allies[id]||{n:id,clan:''};(clans[p.clan||'Clan inconnu']=clans[p.clan||'Clan inconnu']||[]).push(p.n+(v==='pe'?' (PE)':''))}
    const allyHtml=Object.keys(clans).length?`<div class="arc-grp"><h3>Joueurs alliés <small class="muted">${Object.keys(ally).length}</small></h3>${Object.entries(clans).sort((a,b)=>a[0].localeCompare(b[0],'fr')).map(([c,ns])=>`<p class="arc-names"><b>${esc(c)}</b> : ${ns.sort((a,b)=>a.localeCompare(b,'fr',{sensitivity:'base'})).map(esc).join(', ')}</p>`).join('')}</div>`:'';
    const body=`<p class="arc-sub">${esc(day(e.date))} · ${esc(TYPES[e.type]||'')}</p>${e.note?`<p class="arc-note">${esc(e.note)}</p>`:''}
      ${group(att,Object.entries(ATT),'Présence')||'<p class="muted">Aucune présence notée.</p>'}
      ${group(ans,Object.entries(ANS),'Réponse')}
      ${allyHtml}
      <form class="arc-edit" data-x="edit"><h3>Corriger</h3>
        <label class="field"><span>Libellé</span><input name="label" maxlength="40" required value="${esc(evLabel(e))}"></label>
        <label class="field"><span>Note</span><input name="note" maxlength="300" value="${esc(e.note)}" placeholder="Facultatif"></label>
        <div class="arc-acts"><button type="submit" class="btn main">Enregistrer</button><button type="button" class="btn danger" data-x="del">Supprimer l'événement</button></div>
      </form>`;
    ui.sheet({title:evLabel(e),html:body,body:(b,close)=>{
      const f=$('[data-x=edit]',b);
      f.addEventListener('submit',async ev=>{
        ev.preventDefault();const btn=$('[type=submit]',f);btn.disabled=true;
        try{const j=await api('archiveEventEdit',{key:e.key,label:f.label.value,note:f.note.value});close();redraw(j);ui.toast('Événement corrigé')}
        catch(err){ui.toast(err.message,'err')}
        finally{btn.disabled=false}
      });
      $('[data-x=del]',b).addEventListener('click',async()=>{
        const n=Object.keys(att).length+Object.keys(ans).length+Object.keys(ally).length;
        if(!(await ui.confirm(`Supprimer « ${evLabel(e)} » du ${day(e.date)} de l'historique, avec ses ${plural(n,'ligne')} (présences, réponses, alliés) ? Une sauvegarde est faite avant.`,{ok:'Supprimer',danger:true})))return;
        try{const j=await api('archiveDelete',{key:e.key});close();redraw(j);ui.toast('Événement supprimé de l\'historique')}
        catch(err){ui.toast(err.message,'err')}
      });
    }});
  }
  function playerSheet(A,p){
    const rows=A.events.filter(e=>(A.att[e.key]||{})[p.id]||(A.ans[e.key]||{})[p.id]).map(e=>{
      const a=(A.att[e.key]||{})[p.id], r=(A.ans[e.key]||{})[p.id];
      return `<li><span class="arc-hn"><b>${esc(evLabel(e))}</b><small class="muted">${esc(day(e.date))}</small></span><span class="arc-pb">${r?ui.badge('Réponse : '+ANS[r][0],'line',ANS[r][0]):''}${a?ui.badge(ATT[a][0],ATT[a][1]):'<small class="muted">présence non notée</small>'}</span></li>`;
    }).join('');
    const k=t=>`<div><span>${esc(TYPES[t])}</span><b>${rateTxt(p[t].rate)}</b><small>${p[t].oui} / ${p[t].tot}${p[t].pe?` · ${p[t].pe} PE`:''}</small></div>`;
    ui.sheet({title:p.m.n,html:`<p class="arc-sub">${p.m.a?'Membre actif':'Ancien membre'}${p.m.team?' · équipe '+esc(p.m.team):''}</p>
      <div class="arc-fk">${k('g')}${k('r')}${k('tw')}</div>
      ${rows?`<ul class="arc-hist">${rows}</ul>`:'<p class="muted">Aucune ligne dans l\'historique.</p>'}`});
  }

  /* ---------- écran ---------- */
  function draw(box,A){
    if(!A.events.length){
      box.innerHTML=`<section class="card arc-empty" data-x="empty"><h2 class="ct">Archive Excel</h2><p class="nodata">Aucune archive importée. Paramètres › Import / export Excel.</p><p class="arc-c"><a class="btn small" href="#/settings">Ouvrir les paramètres</a></p></section>`;
      return;
    }
    const n={g:0,r:0,tw:0};A.events.forEach(e=>n[e.type]++);
    const dates=A.events.map(e=>e.date), from=dates[dates.length-1], to=dates[0];
    const evRows=A.events.map((e,i)=>{const c=evCounts(A,e.key);
      return `<tr data-i="${i}" tabindex="0"><td class="arc-d" data-l="">${esc(ui.fmtDay(e.date,{year:true}))}</td><th scope="row" data-l="">${esc(evLabel(e))}${e.note?' <small class="muted" title="'+esc(e.note)+'">· note</small>':''}</th>
        <td class="num" data-l="Prés.">${c.oui}${c.ally?` <small class="muted">+${c.ally} all.</small>`:''}</td><td class="num" data-l="Abs.">${c.non}</td><td class="num" data-l="PE">${c.pe}</td>
        <td class="arc-ans" data-l="Rép.">${c.a_oui+c.a_pas_sur+c.a_non?`${c.a_oui} <small class="muted">oui</small> · ${c.a_pas_sur} <small class="muted">pas sûr</small> · ${c.a_non} <small class="muted">non</small>`:'<span class="muted">—</span>'}</td></tr>`}).join('');
    const ps=players(A);
    box.innerHTML=`<div class="st8 arc">
      <div class="arc-kpis">
        ${ui.kpi('GdO archivées',String(n.g))}${ui.kpi('Veillées et Rites',String(n.r))}${ui.kpi('Guerres des tours',String(n.tw),'cream')}
        <div class="kpi arc-per"><span class="kl">Période couverte</span><span class="kv">${esc(ui.fmtDay(from,{year:true}))}</span><span class="arc-ks">au ${esc(ui.fmtDay(to,{year:true}))}</span></div>
      </div>
      <section class="card"><div class="st-ch"><h2 class="ct">Par événement <small class="muted">(${A.events.length})</small></h2></div>
        <p class="hint">Présences et réponses reprises du classeur, avant le 26/11. Touche une ligne pour voir les noms, corriger ou supprimer.</p>
        <div class="tblwrap"><table class="arc-tab arc-ev" data-x="events"><thead><tr><th>Date</th><th>Type</th><th class="num">Présents</th><th class="num">Absents</th><th class="num">PE</th><th>Réponses</th></tr></thead><tbody>${evRows}</tbody></table></div>
      </section>
      <section class="card"><div class="st-ch"><h2 class="ct">Par joueur <small class="muted">(${ps.length})</small></h2><input type="search" data-x="pq" placeholder="Rechercher un joueur…" aria-label="Rechercher un joueur" value="${esc(pq)}"></div>
        <p class="hint">Taux = présents sur (présents + absents) ; les PE sont comptés à part. Touche un en-tête pour trier, un joueur pour son historique.</p>
        <div class="tblwrap"><table class="arc-tab arc-pl" data-x="players"><thead><tr>
          <th data-sort="n"><button type="button">Pseudo</button></th><th data-sort="g"><button type="button">GdO</button></th><th data-sort="r"><button type="button">Veillée / Rite</button></th><th data-sort="tw"><button type="button">Tours</button></th><th data-sort="a"><button type="button">Statut</button></th>
        </tr></thead><tbody></tbody></table></div>
      </section>
    </div>`;
    const body=$('[data-x=players] tbody',box);
    const cmp=(a,b)=>{
      const nm=a.m.n.localeCompare(b.m.n,'fr',{sensitivity:'base',numeric:true});
      if(sort.k==='n')return sort.dir*nm;
      if(sort.k==='a')return sort.dir*(a.m.a-b.m.a)||nm;
      const x=a[sort.k].rate, y=b[sort.k].rate;
      if(x===null||y===null)return (x===null)-(y===null)||nm;    // sans donnée : toujours en bas
      return sort.dir*(x-y)||sort.dir*(a[sort.k].tot-b[sort.k].tot)||nm;
    };
    const drawPl=()=>{
      const q=norm(pq), list=ps.filter(p=>!q||norm(p.m.n).includes(q)).sort(cmp);
      body.innerHTML=list.map(p=>`<tr data-id="${esc(p.id)}" tabindex="0"><th scope="row" data-l=""><span class="ci-nm">${ER2.classIcon?ER2.classIcon(p.m.c):''}<span class="pn">${esc(p.m.n)}</span></span></th>
        <td data-l="GdO">${ratio(p.g)}</td><td data-l="Rite">${ratio(p.r)}</td><td data-l="Tours">${ratio(p.tw)}</td>
        <td data-l="">${p.m.a?ui.badge('Actif','ok'):ui.badge('Ancien','line')}</td></tr>`).join('')
        ||'<tr><td colspan="5" class="nodata">Aucun joueur trouvé.</td></tr>';
      $$('[data-sort]',box).forEach(th=>th.setAttribute('aria-sort',th.dataset.sort===sort.k?(sort.dir>0?'ascending':'descending'):'none'));
    };
    drawPl();
    $('[data-x=pq]',box).addEventListener('input',e=>{pq=e.target.value;drawPl()});
    $('[data-x=players] thead',box).addEventListener('click',e=>{
      const th=e.target.closest('[data-sort]');if(!th)return;
      const k=th.dataset.sort;
      sort=sort.k===k?{k,dir:-sort.dir}:{k,dir:k==='n'?1:-1};
      drawPl();
    });
    const open=tr=>{
      if(!tr)return;
      if(tr.dataset.i!==undefined)return evSheet(A,A.events[+tr.dataset.i],j=>{if(box.isConnected)draw(box,j)});
      const p=ps.find(x=>x.id===tr.dataset.id);if(p)playerSheet(A,p);
    };
    // Écouteurs posés sur le contenu (recréé à chaque dessin) : jamais en double après une correction
    const w=$('.arc',box);
    w.addEventListener('click',e=>{if(!e.target.closest('button,a,input'))open(e.target.closest('tbody tr[data-i],tbody tr[data-id]'))});
    w.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('tbody tr[tabindex]')){e.preventDefault();open(e.target)}});
  }

  async function historyView(root){
    root.innerHTML='<div class="arc-box" data-x="arc"><p class="muted">Chargement de l\'archive…</p></div>';
    const box=$('[data-x=arc]',root);
    try{const A=await api('archiveView');if(box.isConnected)draw(box,A)}
    catch(e){if(box.isConnected)box.innerHTML=`<p class="err">${esc(e.message)}</p>`}
  }

  // Après les sous-vues existantes de Statistiques (Publication Discord : 60)
  if(ER2.page==='officiers')ER2.subs.register('stats','history',{label:'Archive Excel',short:'Archive',order:72,wide:true,render:historyView});
})();
