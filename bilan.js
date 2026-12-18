'use strict';
// Statistiques › Bilan (espace officiers) : le point sur une GdO, sur 4 ou sur 8 semaines. Lecture seule, calculé dans le navigateur.
// Présence, fiabilité, tableaux remplis, victoires ; ce qu'il reste à faire ; une ligne par équipe ; joueurs à suivre et à féliciter.
// Règles de calcul : presence.js. Le bilan porte sur les GdO ; le Rite est indiqué à part.
(()=>{
  const PERIODS=[['last','Dernière GdO'],['4','4 semaines'],['8','8 semaines']];
  const SHOW=24;
  let period='4';
  const P=()=>ER2.pres;
  const plural=(n,one,many)=>`${n} ${n>1?(many||one+'s'):one}`;
  const lower=s=>s.charAt(0).toLowerCase()+s.slice(1);
  /** « jeu. 18 déc. » : sans le point final du mois abrégé quand une phrase s'arrête juste après. */
  const day=d=>lower(ui.fmtDay(d));
  const num=s=>String(s).split('.').map(Number);
  /** Groupes du plus fort au plus faible, comme partout : 8.1, 8.2, 8.3, 4.1… */
  const byTeam=(a,b)=>{const x=num(a),y=num(b);return (y[0]||0)-(x[0]||0)||(x[1]||0)-(y[1]||0)};

  /**
   * Tableau d'une équipe un soir de GdO : joueurs notés sur joueurs attendus.
   * Attendus = notés dans cette équipe + joueurs actuels de l'équipe sans aucune note ce soir-là (hors joueurs arrivés après).
   * → {n, size, k:'done' | 'part' | 'none'} ; null si l'équipe n'avait personne.
   */
  function sheet(data,t,date){
    let n=0,miss=0;
    for(const m of (data.members||[])){
      const c=(((data.presence||{})[m.id])||{})[date]||{}, ok=c.p==='oui'||c.p==='non';
      if(ok){if((c.t||(m.a?m.team:m.lt)||'')===t)n++}
      else if(m.a&&m.team===t&&!(P().isDate(m.since||'')&&m.since>date))miss++;
    }
    return n+miss?{n,size:n+miss,k:!n?'none':miss?'part':'done'}:null;
  }

  /** Dates de GdO et bornes de la période, et de la période d'avant (même durée). */
  function span(data,today,kind){
    if(kind==='last'){
      const l=P().gdoDates(data,P().addDays(today,-84),today), d=l[l.length-1], p=l[l.length-2];
      return {dates:d?[d]:[],from:d||today,to:d||today,prev:p?{dates:[p],from:p,to:p}:null};
    }
    const n=7*+kind, from=P().addDays(today,1-n), pf=P().addDays(today,1-2*n), pt=P().addDays(today,-n);
    return {dates:P().gdoDates(data,from,today),from,to:today,prev:{dates:P().gdoDates(data,pf,pt),from:pf,to:pt}};
  }

  function calc(data,today,kind){
    const s=span(data,today,kind), opt={dates:s.dates,k:'p'};
    const gdo=P().tally(data,opt), rite=P().tally(data,{from:s.from,to:s.to,k:'v'});
    const prev=s.prev&&s.prev.dates.length?P().tally(data,{dates:s.prev.dates,k:'p'}):null;
    const delta=prev&&prev.rate!==null&&gdo.rate!==null?gdo.rate-prev.rate:null;
    const byId=Object.fromEntries((data.members||[]).map(m=>[m.id,m])), per=P().group(data,opt,'t');

    // Une ligne par équipe
    const teams=(data.teams||[]).slice().sort((a,b)=>byTeam(a.t,b.t)).map(t=>{
      const l=t.leader?byId[t.leader]:null, p=per[t.t]||{oui:0,tot:0,np:0,prev:0,rate:null,fiab:null};
      const sheets=s.dates.map(d=>({d,s:sheet(data,t.t,d)})).filter(x=>x.s);
      const res=s.dates.map(d=>P().teamResult(data,d,t.t));
      return {t:t.t,name:t.name||'',leader:l&&l.a&&l.team===t.t?l:null,p,sheets,done:sheets.filter(x=>x.s.k==='done').length,
        won:res.filter(r=>r==='gagne').length,lost:res.filter(r=>r==='perdu').length};
    });
    const sheets={done:teams.reduce((n,t)=>n+t.done,0),total:teams.reduce((n,t)=>n+t.sheets.length,0)};
    // Tableaux à terminer, par date (la plus récente d'abord)
    const todoSheets=s.dates.slice().reverse().map(d=>{
      const l=teams.map(t=>({t:t.t,s:(t.sheets.find(x=>x.d===d)||{}).s})).filter(x=>x.s&&x.s.k!=='done');
      return {d,none:l.filter(x=>x.s.k==='none').map(x=>x.t),part:l.filter(x=>x.s.k==='part').map(x=>`${x.t} (${x.s.n}/${x.s.size})`)};
    }).filter(x=>x.none.length||x.part.length);
    // Résultats : 4 batailles en 25 contre 25, une par équipe alignée avant
    const start=(ER2.me||{}).gdo25||'9999-12-31';
    const todoRes=s.dates.slice().reverse().map(d=>{
      const r=(data.results||{})[d]||{}, v=k=>['gagne','perdu'].includes((r[k]||{}).r);
      const want=d>=start?['B8','B4','B2','B1']:teams.filter(t=>(t.sheets.find(x=>x.d===d)||{s:{n:0}}).s.n).map(t=>t.t);
      return {d,miss:want.filter(k=>!v(k)).length,total:want.length};
    }).filter(x=>x.miss);

    // Joueurs : deux absences sans prévenir (une seule pour la dernière GdO) ; présents à toutes les GdO, avec assez de notes
    const min=kind==='last'?1:2, full=Math.max(P().MIN,Math.ceil(s.dates.length/2));
    const list=Object.entries(P().group(data,opt,'id')).map(([id,p])=>({m:byId[id],p})).filter(x=>x.m&&x.m.a);
    const follow=list.filter(x=>x.p.np>=min).sort((a,b)=>b.p.np-a.p.np||(a.p.rate??0)-(b.p.rate??0)||byName(a.m,b.m));
    const praise=kind==='last'?[]:list.filter(x=>x.p.tot>=full&&x.p.rate===100).sort((a,b)=>b.p.oui-a.p.oui||byName(a.m,b.m));
    const h=ER2.healthCalc?ER2.healthCalc(data,today):null;
    return {kind,span:s,gdo,rite,prev,delta,teams,sheets,todoSheets,todoRes,wins:P().wins(data,s.dates),follow,praise,full,
      small:h?h.small:[],noLeader:h?h.noLeader:[],unread:+data.reportsUnread||0,recov:(data.recov||[]).length};
  }
  ER2.bilanCalc=calc;

  const label=(c,cap)=>{
    const s=c.span, t=!s.dates.length?'aucune GdO':c.kind==='last'?`GdO du ${day(s.dates[0])}`:`${c.kind} dernières semaines, ${plural(s.dates.length,'GdO','GdO')}`;
    return cap?t.charAt(0).toUpperCase()+t.slice(1):t;
  };
  const pc=r=>r===null||r===undefined?'—':r+' %';

  /** Ce qu'il reste à faire : {n, txt, href, btn} ; uniquement ce qui demande une action. */
  function todo(c){
    const out=[];
    for(const x of c.todoSheets.slice(0,3)){
      const a=[x.none.length?`rien de saisi en ${x.none.join(', ')}`:'',x.part.length?`incomplet en ${x.part.join(', ')}`:''].filter(Boolean).join(' ; ');
      out.push({k:'sheet',txt:`Tableaux du ${day(x.d)} : ${a}`,href:'#/stats/gdo',btn:'Voir la GdO'});
    }
    if(c.todoSheets.length>3)out.push({k:'sheet',txt:`Et ${plural(c.todoSheets.length-3,'autre GdO','autres GdO')} avec des tableaux à terminer`,href:'#/stats/gdo',btn:'Voir la GdO'});
    if(c.todoRes.length)out.push({k:'res',txt:`Résultats à noter : ${c.todoRes.slice(0,4).map(x=>`${day(x.d)} (${x.miss} sur ${x.total})`).join(', ')}${c.todoRes.length>4?'…':''}`,href:'#/stats/gdo',btn:'Voir la GdO'});
    if(c.recov)out.push({k:'recov',txt:`${plural(c.recov,'joueur')} ${c.recov>1?'ont':'a'} oublié son mot de passe`.replace(/ont oublié son/,'ont oublié leur'),href:'#/members',btn:'Redonner un accès'});
    if(c.unread)out.push({k:'rep',txt:`${plural(c.unread,'remontée')} de chef non lue${c.unread>1?'s':''}`,href:'#/stats/reports',btn:'Lire'});
    if(c.noLeader.length)out.push({k:'lead',txt:`Sans chef de guerre : ${c.noLeader.map(t=>t.t).sort(byTeam).join(', ')}`,href:'#/members/groups',btn:'Ouvrir les groupes'});
    if(c.small.length)out.push({k:'small',txt:`Équipes incomplètes : ${c.small.slice().sort((a,b)=>byTeam(a.t,b.t)).map(t=>`${t.t} (${t.count}/${t.size})`).join(', ')}`,href:'#/members/groups',btn:'Ouvrir les groupes'});
    return out;
  }

  /** Texte à copier dans le salon Discord des officiers : pseudos neutralisés (aucune mention possible), rien n'est envoyé. */
  function text(c){
    const safe=s=>ER2.gdoRecap.safe(s).trim(), L=[`📊 **Bilan des officiers – ${label(c)}**`,''];
    const pts=c.delta===null?'':` (${c.delta>0?'+':c.delta<0?'−':'='}${c.delta?Math.abs(c.delta)+' pt'+(Math.abs(c.delta)>1?'s':''):''} par rapport ${c.kind==='last'?'à la GdO d\'avant':'à la période d\'avant'})`;
    L.push(`👥 Présence GdO : ${c.gdo.rate===null?'aucune note':`**${c.gdo.rate} %**${pts} · ${c.gdo.oui} présents sur ${c.gdo.tot} notés`}`);
    if(c.gdo.tot)L.push(`🔔 Fiabilité : **${pc(c.gdo.fiab)}** · ${plural(c.gdo.np,'absence')} sans prévenir, ${c.gdo.prev} prévenue${c.gdo.prev>1?'s':''}`);
    L.push(`📋 Tableaux remplis : **${c.sheets.done} sur ${c.sheets.total}**`);
    if(c.wins.days)L.push(`⚔️ Victoires : **${c.wins.rate} %** · ${c.wins.won} gagnée${c.wins.won>1?'s':''}, ${c.wins.lost} perdue${c.wins.lost>1?'s':''}`);
    const td=todo(c);
    if(td.length){L.push('','**À faire**');td.forEach(x=>L.push('• '+safe(x.txt)))}
    if(c.follow.length)L.push('','**À suivre** (absences sans prévenir)',c.follow.slice(0,SHOW).map(x=>`${safe(x.m.n)} ×${x.p.np}`).join(', ')+(c.follow.length>SHOW?` et ${c.follow.length-SHOW} autres`:''));
    if(c.praise.length)L.push('','**À féliciter** (présents à toutes leurs GdO)',c.praise.slice(0,SHOW).map(x=>safe(x.m.n)).join(', ')+(c.praise.length>SHOW?` et ${c.praise.length-SHOW} autres`:''));
    const out=L.join('\n');
    return out.length>1990?out.slice(0,1980).replace(/\n[^\n]*$/,'')+'\n…':out;     // limite d'un message Discord
  }
  ER2.bilanText=text;

  function trend(c){
    if(c.delta===null)return '';
    const cls=c.delta>0?'up':c.delta<0?'down':'flat', a=Math.abs(c.delta);
    return `<span class="hl-trend ${cls}"><b aria-hidden="true">${c.delta>0?'▲':c.delta<0?'▼':'='}</b> ${c.delta>0?'+':c.delta<0?'−':''}${a} point${a>1?'s':''} <span class="muted">(avant : ${c.prev.rate}&nbsp;%)</span></span>`;
  }
  const chips=(list,txt,tip)=>`<div class="hl-chips">${list.map((x,i)=>`<button type="button" class="hl-chip"${i>=SHOW?' hidden':''} data-fiche="${esc(x.m.id)}" title="${esc(tip(x))}">${esc(x.m.n)}${txt(x)}</button>`).join('')}${list.length>SHOW?`<button type="button" class="hl-chip bl-more" data-x="more">+ ${list.length-SHOW} autres</button>`:''}</div>`;

  function view(root,ctx){
    const draw=()=>{
      const c=calc(ctx.data,ctx.me.today,period), td=todo(c), has=c.span.dates.length>0;
      const tile=(x,l,v,sub,extra)=>`<div class="kpi" data-x="${x}"><span class="kl">${l}</span><span class="kv">${v}</span>${extra||''}<span class="hl-ks">${sub}</span></div>`;
      root.innerHTML=`<div class="st8 hl bl" data-x="bilan">
        <div class="bl-top"><div class="chips" role="group" aria-label="Période">${PERIODS.map(([k,l])=>`<button type="button" class="chip${k===period?' on':''}" data-p="${k}" aria-pressed="${k===period}">${l}</button>`).join('')}</div>
          <button type="button" class="btn small" data-x="copy"${has?'':' disabled'}>Copier le bilan</button></div>
        <p class="hint bl-lead">${esc(label(c,true))}. Ce bilan reste entre officiers.</p>
        <div class="hl-kpis">
          ${tile('bPres','Présence GdO',pc(c.gdo.rate),`${c.gdo.tot?`${plural(c.gdo.oui,'présent')} sur ${plural(c.gdo.tot,'noté')}`:'aucune présence notée'}${c.rite.tot?` · Rite ${c.rite.rate} %`:''}`,trend(c))}
          ${tile('bFiab','Fiabilité',pc(c.gdo.fiab),c.gdo.tot?`${plural(c.gdo.np,'absence')} sans prévenir · ${plural(c.gdo.prev,'prévenue')}`:'aucune présence notée')}
          ${tile('bSheets','Tableaux remplis',c.sheets.total?`${c.sheets.done}<em>/${c.sheets.total}</em>`:'—',c.sheets.total?(c.sheets.done===c.sheets.total?'tous les chefs ont terminé':`${c.sheets.total-c.sheets.done} à terminer`):'aucune GdO sur la période')}
          ${tile('bWins','Victoires',pc(c.wins.rate),c.wins.days?`${c.wins.won} gagnée${c.wins.won>1?'s':''}, ${c.wins.lost} perdue${c.wins.lost>1?'s':''}`:'aucun résultat noté')}
        </div>
        <section class="card hl-card" data-x="bTodo"><h2 class="ct">À faire <small class="muted">(${td.length})</small></h2>
          ${td.length?`<ul class="bl-todo">${td.map(x=>`<li data-k="${x.k}"><span>${esc(x.txt)}</span><a class="btn small" href="${x.href}">${x.btn}</a></li>`).join('')}</ul>`:'<p class="muted hl-empty">Rien en attente, tout est à jour.</p>'}
        </section>
        <section class="card hl-card" data-x="bTeams"><h2 class="ct">Équipes</h2>
          <div class="tblwrap"><table class="bl-tab"><thead><tr><th>Équipe</th><th class="opt">Chef de guerre</th><th class="num">Présence</th><th class="num"><span class="l-long">Sans prévenir</span><span class="l-short" title="Absences sans prévenir">Abs.</span></th><th class="num">Tableaux</th><th class="num">V–D</th></tr></thead>
          <tbody>${c.teams.map(t=>`<tr data-team="${esc(t.t)}"><th scope="row"><b>${esc(t.t)}</b>${t.name?` <small>${esc(t.name)}</small>`:''}</th>
            <td class="opt">${t.leader?esc(t.leader.n):'<span class="bl-no">Sans chef</span>'}</td>
            <td class="num" title="${t.p.oui} sur ${t.p.tot}">${pc(t.p.rate)}</td>
            <td class="num${t.p.np?'':' muted'}">${t.p.tot?t.p.np:'—'}</td>
            <td class="num${t.sheets.length&&t.done<t.sheets.length?' bl-no':''}">${t.sheets.length?`${t.done}/${t.sheets.length}`:'—'}</td>
            <td class="num">${t.won+t.lost?`${t.won}–${t.lost}`:'—'}</td></tr>`).join('')}</tbody></table></div>
          <p class="st-note">Tableau rempli = tous les joueurs de l'équipe notés présents ou absents. En 25 contre 25, V–D = la bataille du niveau.</p>
        </section>
        <div class="hl-pair">
          <section class="card hl-card" data-x="bFollow"><h2 class="ct">À suivre <small class="muted">(${c.follow.length})</small></h2>
            <p class="hint">${c.kind==='last'?'Absents à cette GdO sans avoir prévenu.':'Au moins 2 absences sans prévenir.'} Touche un pseudo pour voir ses présences.</p>
            ${c.follow.length?chips(c.follow,x=>`<small>×${x.p.np}</small>`,x=>`${plural(x.p.np,'absence')} sans prévenir, ${x.p.oui} présence${x.p.oui>1?'s':''} sur ${x.p.tot}${x.m.team?' · équipe '+x.m.team:''}`):'<p class="muted hl-empty">Personne.</p>'}
          </section>
          ${c.kind==='last'?'':`<section class="card hl-card" data-x="bPraise"><h2 class="ct">À féliciter <small class="muted">(${c.praise.length})</small></h2>
            <p class="hint">Présents à toutes leurs GdO notées (${c.full} au moins).</p>
            ${c.praise.length?chips(c.praise,()=>'',x=>`${x.p.oui} présences sur ${x.p.tot}${x.m.team?' · équipe '+x.m.team:''}`):'<p class="muted hl-empty">Personne pour l\'instant.</p>'}
          </section>`}
        </div>
        <p class="st-note">Présence = présents sur présents + absents ; une case non notée ne compte pas. Fiabilité = une absence prévenue (réponse « Non » ou absence déclarée) ne retire rien.</p>
      </div>`;
      $('[data-x=copy]',root).onclick=()=>copyText(text(c),'Bilan copié, colle-le dans le salon des officiers');
    };
    draw();
    root.addEventListener('click',e=>{
      const p=e.target.closest('[data-p]');
      if(p){period=p.dataset.p;draw();const b=$(`[data-p="${period}"]`,root);if(b)b.focus({preventScroll:true});return}
      const f=e.target.closest('[data-fiche]');if(f)return ER2.statsFiche(ctx,f.dataset.fiche);
      const m=e.target.closest('[data-x=more]');if(m){[...m.parentElement.children].forEach(x=>x.hidden=false);m.remove()}
    });
  }
  if(ER2.page==='officiers')ER2.subs.register('stats','bilan',{label:'Bilan',short:'Bilan',order:8,render:view});
})();
