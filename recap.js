'use strict';
// Récap de la GdO (Statistiques › Publication Discord) : texte prêt à copier, calculé dans le navigateur.
// Rien n'est jamais envoyé sur Discord : l'officier copie le texte et le colle lui-même.
(()=>{
  const isDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s);
  /**
   * Texte sûr pour Discord : caractères de contrôle et invisibles retirés, mise en forme neutralisée (\* \_ \~ \| \` \\),
   * et aucune mention possible (@everyone, @here, <@id>, <@&rôle>) : un espace sans largeur suit chaque « @ ».
   */
  const CP=(...c)=>String.fromCharCode(...c), ZW=CP(0x200b);
  const INVIS=new RegExp('['+'\\x00-\\x09\\x0b-\\x1f\\x7f-\\x9f\\xad'+CP(0x200b)+'-'+CP(0x200f)+CP(0x202a)+'-'+CP(0x202e)+CP(0x2060)+'-'+CP(0x2064)+CP(0x2066)+'-'+CP(0x2069)+CP(0xfeff)+']','g');
  const NL=new RegExp('[\\r\\n'+CP(0x2028,0x2029)+']+','g');
  // [ et ] échappés : pas de lien masqué [texte](url) publié sous le nom de l'officier
  const safe=s=>String(s??'').replace(INVIS,'').replace(/([\\*_~|`\[\]])/g,'\\$1').replace(/@/g,'@'+ZW);
  const one=s=>safe(String(s??'').replace(NL,' ')).trim();
  // Début de ligne d'une remarque : titre, citation ou liste neutralisés
  const lineStart=s=>s.replace(/^(\s*)([#>-])/,'$1\\$2');
  const plural=(n,w)=>`${n} ${w}${n>1?'s':''}`;

  /** GdO passées (aujourd'hui compris) ayant une présence notée ou un résultat, la plus récente d'abord. */
  function dates(data,today,max){
    const s=new Set();
    for(const r of Object.values(data.presence||{}))for(const [d,e] of Object.entries(r||{}))if(isDate(d)&&e&&(e.p==='oui'||e.p==='non'))s.add(d);
    for(const d of Object.keys(data.results||{}))if(isDate(d))s.add(d);
    return [...s].filter(d=>d<=today).sort().reverse().slice(0,max||10);
  }

  /**
   * Récap d'une GdO. reports : remontées des chefs (action reportsList), facultatif.
   * Remplaçant : joueur noté présent dans une autre équipe que la sienne (équipe actuelle, ou dernière équipe d'un ancien), ou sans équipe.
   * → {text, teams:[{t,name,oui,tot,res}], oui, tot, subs:[{m,t}], reports:[…]}
   */
  function build(data,date,reports){
    const teams=new Map();
    (data.teams||[]).forEach(t=>teams.set(t.t,{t:t.t,name:t.name||'',oui:0,tot:0,res:''}));
    const team=t=>{if(!teams.has(t))teams.set(t,{t,name:'',oui:0,tot:0,res:''});return teams.get(t)};
    let oui=0,tot=0;
    const subs=[];
    for(const m of (data.members||[])){
      const e=(((data.presence||{})[m.id])||{})[date];
      if(!e||(e.p!=='oui'&&e.p!=='non'))continue;
      const yes=e.p==='oui', home=m.a?(m.team||''):(m.lt||''), t=e.t||home;
      tot++;if(yes)oui++;
      if(t){const x=team(t);x.tot++;if(yes)x.oui++}
      if(yes&&(e.t?e.t!==home:!home))subs.push({m,t:e.t||''});
    }
    const rd=ER2.round(data,date);
    if(!rd)for(const [t,r] of Object.entries(((data.results||{})[date])||{}))if(r&&(r.r==='gagne'||r.r==='perdu'))team(t).res=r.r;
    const rows=[...teams.values()].filter(x=>x.tot||x.res);
    const label=x=>`Équipe ${one(x.t)}${x.name?' ('+one(x.name)+')':''}`;
    const reps=(reports||[]).filter(r=>r&&(r.event==='g-'+date||(!r.event&&r.date===date))).sort((a,b)=>(+a.ts||0)-(+b.ts||0));
    subs.sort((a,b)=>byName(a.m,b.m));

    const L=[`⚔️ **Récap de la GdO – ${fmt(date)}**`,''];
    // 25 contre 25 : quatre batailles et l'issue de la guerre
    if(rd){
      L.push(`🏁 **${ER2.ROUND[rd.state]}** · ${plural(rd.won,'bataille')} gagnée${rd.won>1?'s':''}, ${rd.lost} perdue${rd.lost>1?'s':''}`);
      L.push(rd.list.map(x=>`Bataille ${x.b} : ${x.r==='gagne'?'✅':x.r==='perdu'?'❌':'—'}`).join(' · '),'');
    }
    if(rows.length)for(const x of rows)L.push(`**${label(x)}** : ${x.tot?`${plural(x.oui,'présent')} sur ${plural(x.tot,'noté')}`:'aucune présence notée'}${x.res==='gagne'?' · ✅ Gagné':x.res==='perdu'?' · ❌ Perdu':''}`);
    else L.push('Aucune présence notée.');
    L.push('',`👥 Total : ${plural(oui,'présent')} sur ${plural(tot,'noté')}`);
    L.push(`🔁 Remplaçants : ${subs.length?subs.map(s=>`${one(s.m.n)} (${s.t?'équipe '+one(s.t):'sans équipe'})`).join(', '):'aucun'}`);
    if(reps.length){
      L.push('','📝 **Remarques des chefs**');
      for(const r of reps){
        const lines=String(r.text||'').split(/\r?\n/).map((l,i)=>i?lineStart(safe(l)):safe(l).trim());
        const who=[r.t?label(teams.get(r.t)||{t:r.t,name:r.teamName||''}):'',r.n?one(r.n):''].filter(Boolean);
        L.push(`> **${who[0]||'Chef'}**${who[1]?' ('+who[1]+')':''} : ${lines[0]||''}`);
        for(const l of lines.slice(1))L.push('> '+l);
      }
    }else L.push('📝 Remarques des chefs : aucune');
    return {text:L.join('\n'),teams:rows,oui,tot,subs,reports:reps,round:rd};
  }

  ER2.gdoRecap={dates,build,safe};
})();
