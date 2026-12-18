'use strict';
// Statistiques › Santé du clan (espace officiers) : lecture seule, calculée dans le navigateur à partir de la vue admin.
// Présence du mois et tendance, équipes à compléter ou sans chef, joueurs silencieux, nouveaux membres,
// absences déclarées, remontées des chefs non lues. Aucune écriture, aucun classement public.
// Affichage compact : équipes en cases (un groupe par ligne), joueurs silencieux en pastilles rangées par équipe.
(()=>{
  const TEAM_SIZE=8, SILENT_DAYS=21, NEW_DAYS=30;
  const toDate=s=>{const [y,m,d]=parts(s);return new Date(y,m-1,d)};
  const iso=d=>ymd(d.getFullYear(),d.getMonth(),d.getDate());
  const addDays=(s,n)=>{const d=toDate(s);d.setDate(d.getDate()+n);return iso(d)};
  const isDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s);
  const tsDay=t=>(+t>0)?iso(new Date(+t*1000)):null;
  const pct=(a,b)=>b?Math.round(a/b*100):null;
  const daysBetween=(a,b)=>Math.round((toDate(b)-toDate(a))/86400000);

  /** Présences constatées (p, v, eN = oui / non) entre from et to inclus. */
  function presenceRate(data,from,to){
    let oui=0,tot=0;
    for(const dates of Object.values(data.presence||{}))for(const [dt,cell] of Object.entries(dates||{})){
      if(!isDate(dt)||dt<from||dt>to)continue;
      for(const [k,v] of Object.entries(ER2.slots(cell))){
        if(k==='g'||k==='r'||(v!=='oui'&&v!=='non'))continue;
        tot++;if(v==='oui')oui++;
      }
    }
    return {oui,tot,rate:pct(oui,tot)};
  }

  /**
   * Activité d'un joueur jusqu'à aujourd'hui : réponse donnée (date de la réponse si connue, sinon date de l'événement passé),
   * présence constatée (« oui ») ou absence déclarée. → {first, last} (AAAA-MM-JJ ou null)
   */
  function activity(data,id,today){
    const days=[];
    for(const [dt,cell] of Object.entries(((data.avail||{})[id])||{})){
      if(!isDate(dt)||!cell)continue;
      const tk=cell.tk||{};
      for(const [k,v] of Object.entries(ER2.slots(cell))){
        if(!v)continue;
        const t=tk[k]!==undefined?+tk[k]:+cell.ts;
        days.push(t>0?tsDay(t):(dt<=today?dt:null));
      }
    }
    for(const [dt,cell] of Object.entries(((data.presence||{})[id])||{})){
      if(isDate(dt)&&dt<=today&&Object.values(ER2.slots(cell)).includes('oui'))days.push(dt);
    }
    for(const a of (((data.absences||{})[id])||[]))if(a&&+a.ts>0)days.push(tsDay(a.ts));
    const ok=days.filter(d=>d&&d<=today).sort();
    return {first:ok[0]||null,last:ok[ok.length-1]||null};
  }

  /**
   * Calculs de l'écran. today : AAAA-MM-JJ ; joined : {id: date d'arrivée} lue dans le journal (member.add), facultatif.
   */
  function calc(data,today,joined){
    joined=joined||{};
    const [y,mo]=parts(today);
    const monthFrom=ymd(y,mo-1,1), prevEnd=addDays(monthFrom,-1), prevFrom=prevEnd.slice(0,8)+'01';
    const cur=presenceRate(data,monthFrom,today), prev=presenceRate(data,prevFrom,prevEnd);
    const delta=cur.rate!==null&&prev.rate!==null?cur.rate-prev.rate:null;
    const month={cur,prev,delta,label:MOIS[mo-1],prevLabel:MOIS[parts(prevFrom)[1]-1]};

    const active=(data.members||[]).filter(m=>m.a);
    const byId=Object.fromEntries((data.members||[]).map(m=>[m.id,m]));
    // Équipes : effectif actif comparé à 8, chef valide (actif et dans l'équipe)
    const teams=(data.teams||[]).map(t=>{
      const count=active.filter(m=>m.team===t.t).length, l=t.leader?byId[t.leader]:null;
      const leader=l&&l.a&&l.team===t.t?l:null;
      const size=ER2.teamSize?ER2.teamSize(data,t.t):TEAM_SIZE;   // 9 pour l'équipe du chef de bataille
      return {t:t.t,name:t.name||'',count,size,leader,issue:count<size?'small':count>size?'big':null,noLeader:!leader};
    });

    // Activité de chaque joueur actif
    const act={};
    for(const m of (data.members||[]))act[m.id]=activity(data,m.id,today);
    const silentFrom=addDays(today,-SILENT_DAYS);
    const silent=active.filter(m=>!act[m.id].last||act[m.id].last<silentFrom)
      .map(m=>({m,last:act[m.id].last}))
      .sort((a,b)=>(a.last||'').localeCompare(b.last||'')||byName(a.m,b.m));

    // Nouveaux membres : seulement ceux dont la date d'arrivée est connue (ajout dans le site, journal member.add).
    // La première réponse ou présence ne suffit pas : un joueur installé qui répond pour la première fois n'est pas nouveau.
    const newFrom=addDays(today,-NEW_DAYS);
    const newcomers=[];
    for(const m of active){
      const j=joined[m.id];
      if(j&&isDate(j)&&j>=newFrom&&j<=today)newcomers.push({m,d:j,src:'join'});
    }
    newcomers.sort((a,b)=>b.d.localeCompare(a.d)||byName(a.m,b.m));

    // Absences déclarées en cours ou à venir (membres actifs)
    const absences=[];
    for(const m of active)for(const a of (((data.absences||{})[m.id])||[])){
      if(!a||!isDate(a.from)||!isDate(a.to)||a.to<today)continue;
      absences.push({m,from:a.from,to:a.to,now:a.from<=today});
    }
    absences.sort((a,b)=>(b.now-a.now)||a.from.localeCompare(b.from)||byName(a.m,b.m));

    return {month,teams,small:teams.filter(t=>t.issue==='small'),big:teams.filter(t=>t.issue==='big'),incomplete:teams.filter(t=>t.issue),noLeader:teams.filter(t=>t.noLeader),silent,silentFrom,
      newcomers,absences,unread:+data.reportsUnread||0,activity:act};
  }
  ER2.healthCalc=calc;

  /* ---------- dates d'arrivée (journal member.add), chargées en arrière-plan ---------- */
  let joinedP=null, joinedAt=0;
  const loadJoined=()=>{
    if(!joinedP||Date.now()-joinedAt>60000){
      joinedAt=Date.now();
      joinedP=api('log',{type:'member.add',limit:200}).then(j=>{
        const o={};
        for(const e of (j.entries||[])){const id=e.data&&e.data.id, d=tsDay(e.ts);if(typeof id==='string'&&d&&(!o[id]||d<o[id]))o[id]=d}
        return o;
      }).catch(()=>({}));
    }
    return joinedP;
  };

  /* ---------- affichage ---------- */
  const teamLabel=t=>t.name?`${t.name} (${t.t})`:`Équipe ${t.t}`;
  /** Jour en milieu de phrase : « sam. 28 nov. » (ui.fmtDay commence par une majuscule). */
  const day=dt=>{const s=ui.fmtDay(dt);return s.charAt(0).toLowerCase()+s.slice(1)};
  const plural=(n,one,many)=>`${n} ${n>1?(many||one+'s'):one}`;
  /** Équipes à revoir, sans les nombres à zéro : « 1 incomplète · 11 en sureffectif · 2 sans chef ». */
  const teamSum=c=>[c.small.length&&plural(c.small.length,'incomplète'),c.big.length&&c.big.length+' en sureffectif',c.noLeader.length&&c.noLeader.length+' sans chef'].filter(Boolean).join(' · ')||'rien à signaler';
  /** Pseudo qui ouvre la fiche de présence du joueur (stats.js). */
  const who=m=>`<button type="button" class="st-lnk" data-fiche="${esc(m.id)}" title="Voir ses présences">${esc(m.n)}</button>`;
  /** Éléments rangés par groupe (8.1, 8.2, 8.3 ensemble) ; un code sans point forme son propre groupe. */
  const groupsOf=(items,key)=>{const m=new Map();items.forEach(x=>{const p=String(key(x)), i=p.indexOf('.'), k=i>0?p.slice(0,i):'~'+p;if(!m.has(k))m.set(k,[]);m.get(k).push(x)});return [...m.values()]};
  /** Case d'une équipe : code, nom, effectif sur 8, écart, chef manquant. */
  const teamTile=t=>{
    const st=t.issue==='small'?'small':t.issue==='big'?'big':'ok', gap=Math.abs(t.count-t.size);
    const note=t.issue==='small'?`${plural(gap,'place')} libre${gap>1?'s':''}`:t.issue==='big'?`${plural(gap,'joueur')} en trop`:'complète';
    return `<a class="hl-tile hl-${st}${t.noLeader?' hl-nolead':''}" href="#/members/groups" data-team="${esc(t.t)}" title="${esc(teamLabel(t)+' : '+t.count+' joueurs, '+note+(t.noLeader?', sans chef':''))}">
      <span class="hl-t1"><b>${esc(t.t)}</b>${t.name?`<span class="hl-tn">${esc(t.name)}</span>`:''}</span>
      <span class="hl-t2"><b class="hl-cnt">${t.count}/${t.size}</b><small>${note}</small></span>
      ${t.noLeader?`<span class="hl-t3">${ui.badge('Sans chef','no')}</span>`:''}</a>`;
  };
  /** Joueurs silencieux par équipe (ordre des équipes, puis « Sans équipe »). */
  const silentByTeam=(silent,teams)=>{
    const out=teams.map(t=>({label:teamLabel(t),list:silent.filter(x=>x.m.team===t.t)})).filter(g=>g.list.length);
    const none=silent.filter(x=>!x.m.team||!teams.some(t=>t.t===x.m.team));
    if(none.length)out.push({label:'Sans équipe',list:none});
    return out;
  };
  const chip=(x,today)=>`<button type="button" class="hl-chip${x.last?'':' never'}" data-fiche="${esc(x.m.id)}" title="${esc(x.last?'Dernière activité le '+day(x.last)+' ('+ago(x.last,today)+')':'Aucune activité enregistrée')} · voir ses présences">${esc(x.m.n)}${x.last?`<small>${esc(x.last.slice(8)+'/'+x.last.slice(5,7))}</small>`:''}</button>`;

  function trend(mo){
    if(mo.delta===null)return `<span class="hl-trend flat">${mo.prev.rate===null?`Aucune présence notée en ${esc(mo.prevLabel)}`:'Pas encore de présence notée ce mois-ci'}</span>`;
    const cls=mo.delta>0?'up':mo.delta<0?'down':'flat', arrow=mo.delta>0?'▲':mo.delta<0?'▼':'=';
    const pts=Math.abs(mo.delta);
    return `<span class="hl-trend ${cls}" data-x="trend"><b aria-hidden="true">${arrow}</b> ${mo.delta>0?'+':mo.delta<0?'−':''}${pts} point${pts>1?'s':''} <span class="muted">par rapport à ${esc(mo.prevLabel)} (${mo.prev.rate}&nbsp;%)</span></span>`;
  }
  const ago=(d,today)=>{const n=daysBetween(d,today);return n<=0?'aujourd\'hui':n===1?'hier':`il y a ${n} jours`};

  function healthView(root,ctx){
    const data=ctx.data, today=ctx.me.today;
    const draw=joined=>{
      const c=calc(data,today,joined), mo=c.month;
      const teamRows=c.teams.filter(t=>t.issue||t.noLeader);
      root.innerHTML=`<div class="st8 hl" data-x="health">
        <div class="hl-kpis">
          <div class="kpi" data-x="kMonth"><span class="kl">Présence de ${esc(mo.label)}</span><span class="kv">${mo.cur.rate===null?'—':mo.cur.rate+' %'}</span>${trend(mo)}</div>
          <a class="kpi hl-k${c.incomplete.length+c.noLeader.length?' warn':''}" href="#/members/groups" data-x="kTeams"><span class="kl">Équipes à revoir</span><span class="kv">${teamRows.length}</span><span class="hl-ks">${teamSum(c)}</span></a>
          <a class="kpi hl-k${c.silent.length?' warn':''}" href="#hl-silent" data-x="kSilent"><span class="kl">Joueurs silencieux</span><span class="kv">${c.silent.length}</span><span class="hl-ks">rien depuis ${SILENT_DAYS / 7} semaines</span></a>
          <a class="kpi hl-k${c.unread?' warn':''}" href="#/stats/reports" data-x="kReports"><span class="kl">Remontées non lues</span><span class="kv">${c.unread}</span><span class="hl-ks">${c.unread?'à lire dans Remontées des chefs':'tout est lu'}</span></a>
        </div>
        <section class="card hl-card hl-teams" data-x="hTeams">
          <div class="st-ch"><h2 class="ct">Équipes <small class="muted">${esc(teamSum(c))}</small></h2><a class="btn small" href="#/members/groups">Ouvrir les groupes</a></div>
          <div class="hl-tgrid">${groupsOf(c.teams,t=>t.t).map(g=>`<div class="hl-trow">${g.map(teamTile).join('')}</div>`).join('')}</div>
          <p class="st-note">Effectif actuel de chaque équipe permanente, comparé à ${TEAM_SIZE} joueurs (${TEAM_SIZE+1} pour l'équipe du chef de bataille).</p>
        </section>
        <div class="hl-pair">
          <section class="card hl-card" data-x="hAbs">
            <h2 class="ct">Absences déclarées <small class="muted">(${c.absences.length})</small></h2>
            ${c.absences.length?`<ul class="hl-list">${c.absences.map(a=>`<li data-id="${esc(a.m.id)}"><span class="hl-n">${who(a.m)}</span><span class="hl-b">${a.now?ui.badge('En cours','ombre'):ui.badge('À venir','neutral')} <small class="muted">${a.from===a.to?esc(ui.fmtDay(a.from)):`du ${esc(day(a.from))} au ${esc(day(a.to))}`}</small></span></li>`).join('')}</ul>`
              :'<p class="muted hl-empty">Aucune absence en cours ni à venir.</p>'}
          </section>
          <section class="card hl-card" data-x="hNew">
            <h2 class="ct">Nouveaux membres <small class="muted">(${NEW_DAYS} derniers jours)</small></h2>
            ${c.newcomers.length?`<ul class="hl-list">${c.newcomers.map(n=>`<li data-id="${esc(n.m.id)}"><span class="hl-n">${who(n.m)}${n.m.team?` <small class="muted">${esc(n.m.team)}</small>`:' '+ui.badge('Sans équipe','line')}</span><span class="hl-b"><small class="muted">arrivé le ${esc(day(n.d))}</small></span></li>`).join('')}</ul>`
              :'<p class="muted hl-empty">Aucun nouveau membre ajouté dans le site.</p>'}
            <p class="st-note" data-x="newNote" title="Les membres présents avant ce suivi n'ont pas de date d'arrivée : ils ne sont pas listés.">Date d'arrivée = ajout dans le site.</p>
          </section>
        </div>
        <section class="card hl-card" id="hl-silent" data-x="hSilent">
          <h2 class="ct">Joueurs silencieux <small class="muted">(${c.silent.length})</small></h2>
          <p class="hint">Aucune réponse, présence ni absence déclarée depuis le ${esc(day(c.silentFrom))}${/\.$/.test(ui.fmtDay(c.silentFrom))?'':'.'} Rangés par équipe ; touche un pseudo pour voir ses présences.</p>
          ${c.silent.length?`<div class="hl-sil">${silentByTeam(c.silent,c.teams).map(g=>`<div class="hl-srow"><span class="hl-st">${esc(g.label)} <small class="muted">${g.list.length}</small></span><span class="hl-chips">${g.list.map(x=>chip(x,today)).join('')}</span></div>`).join('')}</div>`
            :'<p class="muted hl-empty">Tout le monde a donné signe de vie ces 3 dernières semaines.</p>'}
        </section>
        <p class="st-note">Écran réservé aux officiers. Présence = présences constatées sur présences notées (GdO, Rite, événements). Petite date près d'un pseudo : sa dernière activité ; pastille en pointillés : aucune activité enregistrée.</p>
      </div>`;
    };
    let joined={};
    draw(joined);
    loadJoined().then(j=>{joined=j;if(root.isConnected&&root.querySelector('[data-x=health]')&&Object.keys(j).length)draw(j)});
    root.addEventListener('click',e=>{
      const f=e.target.closest('[data-fiche]');if(f)return ER2.statsFiche(ctx,f.dataset.fiche);
      const a=e.target.closest('a[href="#hl-silent"]');
      if(a){e.preventDefault();const s=root.querySelector('#hl-silent');if(s)s.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'})}
    });
  }

  if(ER2.page==='officiers')ER2.subs.register('stats','health',{label:'Santé du clan',short:'Santé',order:12,render:healthView});
})();
