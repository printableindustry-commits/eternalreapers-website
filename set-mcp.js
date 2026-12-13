'use strict';
// Lot L8 — Paramètres > IA connectée (MCP) : jetons personnels (création affichée une seule fois, révocation)
// et consignes pour relier son Claude (claude.ai, Claude Desktop, Claude Code). Aucun jeton n'est relu ensuite.
(()=>{
  const ago=(ts,now)=>{
    if(!ts)return 'jamais utilisé';
    const s=Math.max(0,now-ts);
    if(s<90)return 'utilisé à l\'instant';
    if(s<3600)return 'utilisé il y a '+Math.round(s/60)+' min';
    if(s<172800)return 'utilisé il y a '+Math.round(s/3600)+' h';
    return 'utilisé il y a '+Math.round(s/86400)+' j';
  };
  const day=ts=>{const d=new Date(ts*1000);return ui.fmtDay(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),{year:true})};
  const copyBtn=(text,label)=>`<button type="button" class="btn small" data-copy="${esc(text)}" data-label="${esc(label)}">Copier</button>`;
  const block=(title,help,text,label)=>`<div class="mcp-cfg"><div class="mcp-ct"><b>${esc(title)}</b>${copyBtn(text,label)}</div>${help?`<p class="hint">${help}</p>`:''}<pre class="mcp-code">${esc(text)}</pre></div>`;

  /** Consignes de connexion, avec le jeton (création) ou un emplacement <JETON>. */
  function guide(url,token){
    const t=token||'<JETON>';
    const withKey=url+'?k='+t;
    const code=`claude mcp add --transport http eternal-reapers ${url} --header "Authorization: Bearer ${t}"`;
    const desk=JSON.stringify({mcpServers:{'eternal-reapers':{command:'npx',args:['-y','mcp-remote',url,'--header','Authorization: Bearer '+t]}}},null,2);
    // claude.ai joint le serveur depuis Internet : une adresse locale (essai sur ton ordinateur) ne marche qu'avec Claude Code
    const local=/^http:\/\/(127\.|localhost|\[::1\])/.test(url);
    return block('claude.ai ou Claude Desktop (connecteur personnalisé)','Paramètres › Connecteurs › <b>Ajouter un connecteur personnalisé</b>. Nom : Eternal Reapers. URL : celle-ci. Laisse vides les champs OAuth.'
        +(local?' <b>Adresse locale :</b> claude.ai ne peut pas la joindre ; utilise Claude Code pour un essai local.':''),withKey,'URL du connecteur copiée')
      +block('Claude Code (terminal)','',code,'Commande copiée')
      +`<details class="mcp-more"><summary>Claude Desktop avec un fichier de configuration (pont local)</summary>${block('claude_desktop_config.json','Nécessite Node.js. Redémarre Claude Desktop après la modification.',desk,'Configuration copiée')}</details>`;
  }
  const WARN='L\'URL avec ?k= est un mot de passe. Elle peut apparaître dans les journaux du serveur. Le jeton expire dans 90 jours et se révoque en un clic. Les pseudos des joueurs placés sont envoyés à ton Claude.';

  async function render(root,ctx){
    root.classList.add('mcp-sec');
    root.innerHTML='<div class="skeleton"></div>';
    let T;
    try{T=await api('mcpTokens')}catch(e){root.innerHTML=`<p class="err">${esc(e.message)}</p>`;return}
    let fresh=null;
    const me=(ctx&&ctx.data&&ctx.data.identity)||(ctx&&ctx.me&&ctx.me.identity)||{};
    const draw=()=>{
      const now=T.now, active=T.tokens.filter(t=>!t.revoked&&t.exp>now);
      const last=Math.max(0,...active.map(t=>t.last));
      const on=!!last&&now-last<900;
      const old=T.tokens.filter(t=>t.revoked||t.exp<=now).slice(0,5);
      root.innerHTML=`<p class="hint">Relie ton Claude : il lit les captures d'écran et propose les présences. Tu vérifies et tu valides sur l'écran Captures. Le serveur ne contient aucune clé d'IA.</p>
        <div class="mcp-state">${(ER2.capIaBadge||(x=>ui.badge(x?'IA connectée':'IA non connectée',x?'ok':'neutral')))(on)}<span class="muted">${active.length?(active.length>1?active.length+' jetons actifs':'1 jeton actif')+' · '+esc(last?ago(last,now):'jamais utilisé'):'Aucun jeton actif'}</span></div>
        ${fresh?`<div class="mcp-once" role="status"><p><b>Jeton créé : copie-le maintenant.</b> Il ne sera plus jamais affiché.</p>
            <div class="mcp-cfg"><div class="mcp-ct"><b>Jeton « ${esc(fresh.label)} »</b>${copyBtn(fresh.token,'Jeton copié')}</div><pre class="mcp-code" data-x="token">${esc(fresh.token)}</pre></div>
            ${guide(fresh.url,fresh.token)}
            <p class="mcp-warn">${esc(WARN)}</p>
            <button type="button" class="btn small" data-x="hide">J'ai copié, masquer</button></div>`:''}
        ${active.length?`<ul class="mcp-list">${active.map(t=>`<li data-id="${esc(t.id)}"><div><b>${esc(t.label)}</b><small class="muted">créé par ${esc(t.by||'—')} · expire le ${esc(day(t.exp))} · ${esc(ago(t.last,now))}</small></div>
            <button type="button" class="btn small danger" data-revoke="${esc(t.id)}">Révoquer</button></li>`).join('')}</ul>`:''}
        <div class="mcp-new"><label class="field"><span>Nom du jeton</span><input type="text" data-x="label" maxlength="40" placeholder="Claude de ${esc(me.name||'l\'officier')}" autocomplete="off"></label>
          <button type="button" class="btn${fresh||active.length?'':' main'}" data-x="create"${active.length>=5?' disabled':''}>Créer un jeton</button></div>
        ${active.length>=5?'<p class="hint">5 jetons actifs au maximum : révoque-en un pour en créer un autre.</p>':''}
        ${fresh?'':`<details class="mcp-more"><summary>Comment relier ton Claude</summary><p class="hint">Crée d'abord un jeton : les consignes s'affichent alors avec ton jeton déjà rempli.</p>${guide(T.endpoint,'')}<p class="mcp-warn">${esc(WARN)}</p></details>`}
        <p class="hint">Ensuite, demande à ton Claude : « Analyse les captures de la Guerre des ombres de samedi ». Les propositions apparaissent sur l'écran Captures ; rien n'est enregistré avant ta validation.</p>
        ${old.length?`<details class="mcp-more"><summary>Jetons révoqués ou expirés (${old.length})</summary><ul class="mcp-list off">${old.map(t=>`<li><div><b>${esc(t.label)}</b><small class="muted">${t.revoked?'révoqué':'expiré'} · créé le ${esc(day(t.created))}</small></div></li>`).join('')}</ul></details>`:''}`;
    };
    draw();
    root.addEventListener('click',async e=>{
      const c=e.target.closest('[data-copy]');
      if(c)return copyText(c.dataset.copy,c.dataset.label);
      if(e.target.closest('[data-x=hide]')){fresh=null;return draw()}
      const r=e.target.closest('[data-revoke]');
      if(r){
        const t=T.tokens.find(x=>x.id===r.dataset.revoke);
        if(!await ui.confirm(`Révoquer le jeton « ${t?t.label:''} » ? L'IA reliée avec lui perd l'accès tout de suite.`,{ok:'Révoquer',danger:true}))return;
        try{const j=await api('mcpRevoke',{id:r.dataset.revoke});T.tokens=j.tokens;fresh=null;draw();ui.toast('Jeton révoqué')}catch(err){ui.toast(err.message,'err')}
        return;
      }
      if(e.target.closest('[data-x=create]')){
        const b=e.target.closest('[data-x=create]');b.disabled=true;
        try{
          const lab=$('[data-x=label]',root).value;
          fresh=await api('mcpCreate',{label:lab});
          T=await api('mcpTokens');
          draw();ui.toast('Jeton créé');
        }catch(err){ui.toast(err.message,'err');b.disabled=false}
      }
    });
  }

  ER2.settingsSections.register('mcp',{order:60,title:'IA connectée (MCP)',render});
})();
