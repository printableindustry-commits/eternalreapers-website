'use strict';
// Paramètres > Rôles du clan (écran 10, lot L6) : chef de clan, chefs adjoints, officiers, chefs de groupe (lecture),
// hiérarchie stricte (strictRanks). Accroches conservées : .ranks .chief, .ranks .officers .adder, .people li b.
// Un titre donne accès à l'espace officiers : la personne y entre avec son pseudo et son mot de passe personnel.
const RANK_LEVEL={officier:1,chef_adjoint:2,chef_clan:3};
const RANK_NAME={chef_clan:'Chef',chef_adjoint:'Chef adjoint',officier:'Officier'};

function drawRanks(v,ctx){
  const {get,active}=ctx, data=ctx.data;
  const strict=!!(data.settings&&data.settings.strictRanks);
  const id=data.identity||{id:null,name:'Officiers',rank:'officier',level:1};
  const lvl=id.level||1;
  const ranked=r=>active().filter(m=>m.rank===r).sort(byName);
  const chief=ranked('chef_clan')[0], hasChief=!!chief;
  const lv=r=>RANK_LEVEL[r]||0;
  /** Rang que l'identité peut attribuer (hiérarchie stricte : strictement inférieur au sien ; secours : chef de clan absent). */
  const canGive=r=>!strict||lv(r)<lvl||(r==='chef_clan'&&!hasChief);
  /** La cible peut-elle être modifiée (hiérarchie stricte : rang actuel strictement inférieur au sien) ? */
  const canTouch=m=>!strict||lv(m.rank)<lvl;
  const options=m=>[['','Membre'],['officier','Officier'],['chef_adjoint','Chef adjoint'],['chef_clan','Chef']]
    .filter(([r])=>r!=='chef_adjoint'||m.rank==='chef_adjoint')   // plus de nouveau chef adjoint
    .filter(([r])=>r===m.rank||(canGive(r)&&(r===''||canTouch(m))))
    .map(([r,l])=>`<option value="${r}"${r===(m.rank||'')?' selected':''}>${l}</option>`).join('');
  const person=m=>{
    const self=id.id===m.id, edit=canTouch(m)&&!self;
    return `<li data-id="${esc(m.id)}"><div class="rp"><b>${esc(m.n)}</b><small class="muted">${esc(CLASSES[m.c]||'')}${m.team?' · groupe '+esc(m.team):''}${self?' · toi':''}</small></div>
      <div class="ra">${edit
        ?`<select data-a="rank" aria-label="Rôle de ${esc(m.n)}">${options(m)}</select><button type="button" class="l6-ib rdel xb" data-a="unrank" title="Retirer le titre" aria-label="Retirer ${esc(m.n)}">✕</button>`
        :ui.badge(RANK_NAME[m.rank]||'Membre','gold')}</div></li>`;
  };
  const adder=(rank,label,button)=>canGive(rank)?`<form class="adder" data-rank="${rank}"><input list="allMembers" placeholder="${label}" aria-label="${label}" autocomplete="off"><button class="btn small">${button}</button></form>`:'';
  const group=(cls,title,list,empty,add)=>`<section class="rgroup ${cls}"><h3 class="rh">${title}</h3>
    <ul class="people">${list.map(person).join('')||`<li class="muted rempty">${empty}</li>`}</ul>${add}</section>`;
  const officers=ranked('officier');
  const leaders=data.teams.map(tm=>{const l=tm.leader&&get(tm.leader);return l&&l.a&&l.team===tm.t?{m:l,tm}:null}).filter(Boolean);
  v.innerHTML=`<div class="ranks">
      ${group('chief','Chef de clan',chief?[chief]:[],'Personne pour le moment.',adder('chef_clan',chief?'Nommer un autre chef de clan…':'Pseudo du chef de clan…','Nommer'))}
      ${group('officers',`Officiers <span class="badge">${officers.length}</span>`,officers,'Aucun officier.',adder('officier','Ajouter un officier…','Ajouter'))}
      <section class="rgroup leaders"><h3 class="rh">Chefs de groupe <span class="badge">${leaders.length}</span></h3>
        <p class="lchips">${leaders.map(x=>`<span class="lchip"><span>${esc(x.m.n)}</span> <small>${esc(x.tm.name||'Partie '+x.tm.t)}</small></span>`).join('')||'<span class="muted">Aucun chef de groupe.</span>'}</p>
        <p class="hint"><a href="#/members/groups">Changer un chef de groupe</a> dans Membres et groupes.</p></section>
    </div>
    <div class="rfoot">
      <p class="hint rhint" data-x="rhint">${strict
        ?'Tu peux donner ou retirer les rôles inférieurs au tien.'
        :'Hiérarchie libre : chaque officier peut donner ou retirer tous les titres. Chaque changement est inscrit au journal.'}</p>
      <label class="rstrict"><input type="checkbox" data-x="strict"${strict?' checked':''}> <span>Hiérarchie stricte des rôles</span></label>
      <p class="hint">Tu es reconnu comme <b>${esc(id.name)}</b> (${esc(RANK_NAME[id.rank]||'Officier')}). Ces titres s'affichent à côté des pseudos et donnent accès à cet espace, avec le pseudo et le mot de passe personnel.</p>
    </div>
    <datalist id="allMembers">${active().filter(m=>canTouch(m)).sort(byName).map(m=>`<option value="${esc(m.n)}">`).join('')}</datalist>`;
  const apply=async(mid,rank)=>{const j=await save('setRank',{id:mid,rank});if(j){ctx.data=j;ctx.render()}else ctx.render()};
  v.addEventListener('click',e=>{
    if(!e.target.closest('[data-a=unrank]'))return;
    const m=get(e.target.closest('[data-id]').dataset.id);
    if(confirm(`Retirer le titre « ${RANKS[m.rank][1]} » à ${m.n} ?`))apply(m.id,'');
  });
  v.addEventListener('change',async e=>{
    const s=e.target.closest('select[data-a=rank]');
    if(s){
      const m=get(s.closest('[data-id]').dataset.id), rank=s.value;
      if(rank==='chef_clan'&&chief&&chief.id!==m.id&&!confirm(`${m.n} remplace ${chief.n} comme chef de clan ?`)){s.value=m.rank||'';return}
      return apply(m.id,rank);
    }
    if(e.target.matches('[data-x=strict]')){
      const j=await save('setStrictRanks',{on:e.target.checked});
      if(j)ctx.data=j;
      ctx.render();
    }
  });
  v.addEventListener('submit',e=>{
    e.preventDefault();
    const form=e.target, rank=form.dataset.rank, q=norm($('input',form).value.trim());
    if(!q)return $('input',form).focus();
    // pseudo exact, sinon l'unique joueur qui le contient
    const found=active().filter(m=>norm(m.n)===q), near=found.length?found:active().filter(m=>norm(m.n).includes(q));
    if(near.length!==1)return setStatus(near.length?'⚠ Plusieurs joueurs correspondent, précise le pseudo.':'⚠ Aucun joueur avec ce pseudo.','err');
    const m=near[0];
    if(m.rank===rank)return setStatus('⚠ '+m.n+' a déjà ce titre.','err');
    if(rank==='chef_clan'&&chief&&!confirm(`${m.n} remplace ${chief.n} comme chef de clan ?`))return;
    if(rank!=='chef_clan'&&m.rank==='chef_clan')return setStatus('⚠ '+m.n+' est le chef de clan.','err');
    apply(m.id,rank);
  });
}

ER2.settingsSections.register('roles',{order:5,title:'Rôles du clan',wide:true,render:(v,ctx)=>drawRanks(v,ctx)});
