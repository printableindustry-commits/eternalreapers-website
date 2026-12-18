'use strict';
// Officiers : module Excel (off-xlsx-export). Export au format du classeur « Eternal Reapers.xlsx ».
// ER2XlsxExport.build(data) → feuilles pour ER2Xlsx.write ; data = réponse de l'action workbookExport (officiers, lecture seule).
// Feuilles d'origine (mêmes noms, mêmes en-têtes, pour pouvoir réimporter) : S1, GDO NovDec, Liste joueur + reso, Sortie,
// 2M proposition de modification (si un brouillon existe). Feuilles propres à l'export : Brouillon, Membres V2, Historique,
// Alliés, Clans alliés. Le fichier contient des données personnelles et les notes privées des officiers.
// Aucune dépendance au DOM : utilisable dans Node pour les tests (module.exports).
(function(root){
  const RANKS=['Novice','Adepte','Vigie','Traque-lumière','Lame','Fantôme','Invisible','Murmure'];
  const ROMAN=['I','II','III','IV'];
  const FLAGS={surveiller:'À surveiller',degager:'À dégager',virer:'À virer'};
  const DAYS=['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
  const PRES={oui:'Présent',non:'Absent',pe:'PE'};
  const ANS={oui:'Oui',non:'Non',pas_sur:'Peut-être'};
  const NO_TEAM='Sans équipe';

  const str=v=>v==null?'':String(v);
  const cell=v=>v==null||v===''?null:v;
  const isDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(str(d));
  const cmp=(a,b)=>str(a).localeCompare(str(b),'fr',{sensitivity:'base',numeric:true})||(str(a)<str(b)?-1:str(a)>str(b)?1:0);
  const byName=(a,b)=>cmp(a.n,b.n);
  /** 1..32 → « Lame IV » ; 0 ou illisible → ''. */
  const rankName=om=>{om=+om||0;return om>=1&&om<=32?RANKS[(om-1)>>2]+' '+ROMAN[(om-1)%4]:''};
  /** « 4,4 » → « 4,4 k » (GDO NovDec). */
  const resoK=r=>str(r)?str(r)+' k':'';
  /** « 4,4 » → « 4K4 », « 7 » → « 7K » (Liste joueur + reso). */
  const resoKK=r=>{const m=/^(\d+)(?:[,.](\d+))?$/.exec(str(r).trim());return m?m[1]+'K'+(m[2]||''):str(r)};
  /** « 4,4 » → 4.4 (colonne SC du brouillon 2M) ; texte illisible gardé tel quel. */
  const resoNum=r=>{const s=str(r).trim();if(!s)return null;const n=Number(s.replace(',','.'));return isFinite(n)?n:s};
  const ddmm=d=>isDay(d)?d.slice(8,10)+'/'+d.slice(5,7):str(d);
  const dayIdx=d=>Math.floor(Date.UTC(+d.slice(0,4),+d.slice(5,7)-1,+d.slice(8,10))/86400000);
  const weekday=d=>DAYS[(dayIdx(d)+4)%7];          // 01/01/1970 était un jeudi
  /** Largeurs de colonnes (en caractères) d'après le contenu, bornées. */
  function widths(rows,min,max){
    const w=[];
    for(const row of rows)(row||[]).forEach((v,i)=>{
      const n=v==null?0:isDay(v)?10:typeof v==='number'?String(v).length:Math.max(...str(v).split('\n').map(x=>[...x].length));
      w[i]=Math.max(w[i]||min,Math.min(max,n+1));
    });
    return w;
  }
  const sheet=(name,rows,opt)=>Object.assign({name,rows,widths:widths(rows,6,40),freeze:{r:1,c:0},bold:[0]},opt||{});

  /** Feuilles du classeur à partir de la réponse de workbookExport. */
  function build(data){
    data=data||{};
    const members=(Array.isArray(data.members)?data.members:[]).filter(m=>m&&str(m.n)!=='');
    const byId=new Map(members.map(m=>[str(m.id),m]));
    const active=members.filter(m=>+m.a).sort(byName);
    const former=members.filter(m=>!+m.a);
    const teams=(Array.isArray(data.teams)?data.teams:[]).map(t=>str(t.t)).filter(Boolean);
    const teamOrder=list=>{                           // équipes de la base, puis celles qui n'y sont pas
      const out=[...teams];
      for(const t of list)if(t&&!out.includes(t))out.push(t);
      return out;
    };
    const pres=data.presence||{}, arc=data.archive||{};
    const draftMoves=data.draft&&data.draft.moves&&typeof data.draft.moves==='object'?data.draft.moves:null;
    const out=[];

    // ---- 1. S1 : Discord · Nom · repère · « Nom — Rang » (lignes alignées, une par membre actif) ----
    const s1=[['Discord ','Nom','Rang ombre s1','S2 règne']];
    for(const m of active)s1.push([+m.dc?'OUI':'NON',m.n,cell(FLAGS[m.oflag]),rankName(m.om)?m.n+' — '+rankName(m.om):null]);
    out.push(sheet('S1',s1));

    // ---- 2. GDO NovDec : grille par équipe, une colonne par GdO / Veillée passée, puis « Liste du clan » ----
    const presOf=(m,ev)=>{const c=(pres[str(m.id)]||{})[ev.date];return c?str(c[ev.pk]):''};
    const evs=(Array.isArray(data.events)?data.events:[]).filter(e=>e&&isDay(e.date)&&(e.type==='g'||e.type==='r'))
      // une GdO est toujours une colonne ; une Veillée / un Rite seulement s'il porte au moins une présence
      .filter(e=>e.type==='g'||members.some(m=>presOf(m,e)!==''));
    const start=isDay(data.warStart)?data.warStart:(evs[0]&&evs[0].date)||'';
    const r1=['Guerres des Reapers',null,null], r2=['Joueur','Classe','Réso'];
    let lastWeek=0;
    for(const e of evs){
      const wk=start?Math.floor((dayIdx(e.date)-dayIdx(start))/7)+1:0;
      r1.push(wk>0&&wk!==lastWeek?'Semaine '+wk:null);
      if(wk>0)lastWeek=wk;
      r2.push((e.type==='g'?weekday(e.date):'Veillée')+' '+ddmm(e.date));
    }
    const gdo=[r1,r2], gBold=[0,1], counts=evs.map(()=>0);
    const groups=new Map();
    for(const m of active){const t=str(m.team);if(!groups.has(t))groups.set(t,[]);groups.get(t).push(m)}
    const line=m=>[m.n,cell(m.c),cell(resoK(m.r)),...evs.map((e,i)=>{const v=presOf(m,e);if(v==='oui')counts[i]++;return cell(PRES[v]||'')})];
    for(const t of [...teamOrder([...groups.keys()]),'']){
      const list=groups.get(t);
      if(!list||!list.length)continue;
      gBold.push(gdo.length);
      gdo.push([t?'Équipe '+t:'Groupe 0']);
      for(const m of list)gdo.push(line(m));
    }
    gdo.push([]);
    gdo.push(['Joueurs en GDO',null,null,...counts]);
    gdo.push([]);
    gBold.push(gdo.length);
    gdo.push(['Liste du clan',null,null,'Pseudo en jeu',null,'Sans correspondance']);
    for(const m of active)gdo.push([m.n,null,null,m.n]);
    out.push(sheet('GDO NovDec',gdo,{freeze:{r:2,c:1},bold:gBold,widths:[22,8,8,...evs.map(()=>14)]}));

    // ---- 3. Liste joueur + reso ----
    const gdoEvs=evs.filter(e=>e.type==='g');
    const rate=m=>{                                    // présents / (présents + absents), comme partout (presence.js) ; non noté = hors calcul
      const list=gdoEvs.filter(e=>!isDay(m.since)||e.date>=m.since);
      const oui=list.filter(e=>presOf(m,e)==='oui').length, tot=oui+list.filter(e=>presOf(m,e)==='non').length;
      return tot?Math.round(oui/tot*1000)/1000:null;
    };
    const rnum=m=>{const n=Number(str(m.r).replace(',','.'));return str(m.r)&&isFinite(n)?n:-1};
    const lj=[['Liste joueur + reso'],['N°','Joueur','Résonance','Reroll','Statut','Début','Fin prévue','Discord',null,'Taux présence guerre']];
    [...active].sort((a,b)=>rnum(b)-rnum(a)||byName(a,b)).forEach((m,i)=>{
      const ab=m.abs&&isDay(m.abs.to)?m.abs:null;
      lj.push([i+1,m.n,cell(resoKK(m.r)),cell(m.main),ab?'ABS':null,ab?cell(ab.from):null,ab?ab.to:null,+m.dc?'OUI':'NON',null,rate(m)]);
    });
    out.push(sheet('Liste joueur + reso',lj,{freeze:{r:2,c:2},bold:[0,1]}));

    // ---- 4. Sortie : anciens membres, sortie la plus récente d'abord ----
    const so=[['Nom','Date d\'entrée','Date de sortie']];
    [...former].sort((a,b)=>cmp(str(b.x)||'0',str(a.x)||'0')||byName(a,b))
      .forEach(m=>so.push([m.n,isDay(m.since)?m.since:null,isDay(m.x)?m.x:null]));
    out.push(sheet('Sortie',so));

    // ---- 5. 2M proposition de modification (équipes PROPOSÉES) et Brouillon (mouvements exacts) ----
    if(draftMoves){
      const prop=m=>Object.prototype.hasOwnProperty.call(draftMoves,str(m.id))?str(draftMoves[m.id]):str(m.team);
      const rows=[[]];
      // A:F : une bande de trois équipes (titre, joueurs « Pseudo C/4,4 k », ligne vide)
      const pg=new Map();
      for(const m of active){const t=prop(m);if(!pg.has(t))pg.set(t,[]);pg.get(t).push(m)}
      const order=teamOrder([...pg.keys()].filter(Boolean));
      if(pg.has(''))order.push('');
      const label=m=>m.n+(m.c||m.r?' '+str(m.c)+(m.r?'/'+str(m.r)+' k':''):'');
      let r=0;
      for(let b=0;b<order.length;b+=3){
        const band=order.slice(b,b+3), h=Math.max(0,...band.map(t=>(pg.get(t)||[]).length));
        band.forEach((t,j)=>{
          (rows[r]=rows[r]||[])[j*2]=t?'Équipe '+t:NO_TEAM;
          (pg.get(t)||[]).forEach((m,k)=>{(rows[r+1+k]=rows[r+1+k]||[])[j*2]=label(m)});
        });
        r+=h+2;
      }
      // H:S : liste Joueur · Classe · SC · Team en trois blocs (en-têtes H:W comme l'original)
      for(let g=0;g<4;g++)['Joueur','Classe','SC','Team'].forEach((x,k)=>{rows[0][7+g*4+k]=x});
      const per=Math.ceil(active.length/3)||1;
      active.forEach((m,i)=>{
        const g=Math.floor(i/per), row=1+i%per;
        rows[row]=rows[row]||[];
        rows[row][7+g*4]=m.n; rows[row][8+g*4]=cell(m.c); rows[row][9+g*4]=resoNum(m.r); rows[row][10+g*4]=cell(prop(m));
      });
      for(let i=0;i<rows.length;i++){rows[i]=rows[i]||[];for(let c=0;c<rows[i].length;c++)if(rows[i][c]===undefined)rows[i][c]=null}
      out.push(sheet('2M proposition de modification',rows,{freeze:null,widths:[24,4,24,4,24,4,4,...Array(4).fill([18,7,6,6]).flat()]}));

      const br=[['Pseudo','Équipe actuelle','Équipe proposée']];
      Object.keys(draftMoves).map(id=>byId.get(id)).filter(m=>m&&+m.a).sort(byName)
        .forEach(m=>br.push([m.n,str(m.team)||NO_TEAM,str(draftMoves[m.id])||NO_TEAM]));
      out.push(sheet('Brouillon',br));
    }

    // ---- 6. Membres V2 : une ligne par membre (actifs puis anciens) ----
    const mv=[['Pseudo','Alias','Actif','Équipe','Classe','Réso','Entrée','Sortie','Rang Ombre','Points','TDG','Prêt clan','Prêt du','Prêt au',
      'Repère','Compte principal','Note officiers']];
    for(const m of [...active,...[...former].sort(byName)]){
      const ln=m.loan&&str(m.loan.clan)?m.loan:null;
      mv.push([m.n,cell((Array.isArray(m.aka)?m.aka:[]).join(', ')),+m.a?'OUI':'NON',cell(m.team),cell(m.c),cell(m.r),
        isDay(m.since)?m.since:null,isDay(m.x)?m.x:null,cell(rankName(m.om)),m.omp==null||m.omp===''?null:+m.omp,cell(m.tdg),
        ln?ln.clan:null,ln&&isDay(ln.from)?ln.from:null,ln&&isDay(ln.to)?ln.to:null,cell(FLAGS[m.oflag]),cell(m.main),cell(m.onote)]);
    }
    out.push(sheet('Membres V2',mv,{freeze:{r:1,c:1},widths:widths(mv,6,40).map((w,i)=>i===16?60:w)}));

    // ---- 7. Historique : une ligne par présence / réponse archivée (avant le début des guerres) ----
    const allyById=new Map((Array.isArray(data.allies)?data.allies:[]).map(a=>[str(a.id),a]));
    const hi=[['Clé','Date','Type','Libellé','Pseudo','Présence','Réponse','Clan allié']];
    const aEv=arc.events||{}, att=arc.att||{}, ans=arc.ans||{}, aly=arc.ally||{};
    const evDate=k=>isDay((aEv[k]||{}).date)?aEv[k].date:(/\d{4}-\d{2}-\d{2}/.exec(k)||[''])[0];
    const keys=[...new Set([...Object.keys(aEv),...Object.keys(att),...Object.keys(ans),...Object.keys(aly)])]
      .sort((a,b)=>cmp(evDate(a),evDate(b))||cmp(a,b));
    for(const key of keys){
      const e=aEv[key]||{}, head=[key,isDay(e.date)?e.date:null,cell(e.type),cell(e.label)];
      const ids=[...new Set([...Object.keys(att[key]||{}),...Object.keys(ans[key]||{})])].map(id=>byId.get(id)).filter(Boolean).sort(byName);
      const al=Object.keys(aly[key]||{}).map(id=>allyById.get(id)).filter(Boolean).sort((a,b)=>cmp(a.clan,b.clan)||byName(a,b));
      for(const m of ids)hi.push([...head,m.n,cell(PRES[str((att[key]||{})[m.id])]||''),cell(ANS[str((ans[key]||{})[m.id])]||''),null]);
      for(const a of al)hi.push([...head,a.n,PRES[str(aly[key][a.id])]||'Présent',null,a.clan]);
      if(!ids.length&&!al.length)hi.push(head);      // événement sans présence : gardé pour ne rien perdre
    }
    out.push(sheet('Historique',hi,{widths:[22,11,6,18,22,10,10,22]}));

    // ---- 8. Alliés et clans alliés ----
    const al=[['Clan','Pseudo','Classe','Réso','Note']];
    [...allyById.values()].filter(a=>str(a.n)).sort((a,b)=>cmp(a.clan,b.clan)||byName(a,b))
      .forEach(a=>al.push([a.clan,a.n,cell(a.c),cell(a.r),cell(a.note)]));
    out.push(sheet('Alliés',al));
    const cl=[['Clan'],...(Array.isArray(data.clans)?data.clans:[]).filter(c=>str(c)).map(c=>[str(c)])];
    out.push(sheet('Clans alliés',cl));
    return out;
  }

  /** Nom du fichier : « Eternal Reapers - export AAAA-MM-JJ.xlsx » (date de l'export, sinon date locale du jour). */
  function fileName(date){
    if(!isDay(date)){const d=new Date();date=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
    return 'Eternal Reapers - export '+date+'.xlsx';
  }

  /** Fichier complet : {blob, name} (ER2Xlsx doit être chargé : vendor/xlsx-lite.js). */
  async function file(data,xlsx){
    const X=xlsx||root.ER2Xlsx;
    if(!X||typeof X.write!=='function')throw new Error('Module Excel absent : recharge la page.');
    return {blob:await X.write(build(data)),name:fileName(data&&data.date)};
  }

  const api={build,fileName,file,rankName};
  root.ER2XlsxExport=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
