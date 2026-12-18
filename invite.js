'use strict';
// Message d'invitation : modèle enregistré (commun aux officiers), mise en forme Discord et emojis.
const DEFAULT_INVITE='Salut {pseudo} ! Voici ton accès Eternal Reapers 🗡️\nClique : {lien}\nOu connecte-toi sur {page} avec le code d\'activation : {code}\nÀ ta première connexion, choisis ton mot de passe : tu te connecteras ensuite avec ton pseudo et lui. Ce code est personnel, ne le partage pas.';
// Message d'un chef de guerre : même code, avec le lien direct vers son espace chef (présences, captures, dispos de l'équipe)
const DEFAULT_INVITE_CHEF='Salut {pseudo} ! Tu es chef de guerre de l\'équipe {equipe} ⚔️\nTon espace chef : {lienchef}\nTon espace membre : {lien}\nOu connecte-toi sur {page} avec le code d\'activation : {code}\nÀ ta première connexion, choisis ton mot de passe : tu te connecteras ensuite avec ton pseudo et lui. Ce code est personnel, ne le partage pas.';
// Message d'un officier (membre avec un rang) : lien direct vers l'espace officiers ; le code ouvre d'abord son compte
// membre sur l'appareil, puis le mot de passe personnel choisi ouvre l'espace officiers
const DEFAULT_INVITE_OFF='Salut {pseudo} ! Voici ton accès officier Eternal Reapers 🛡️\nTon espace officiers : {lienoff}\nTon espace membre : {lien}\nOu connecte-toi sur {page} avec le code d\'activation : {code}\nÀ ta première connexion, choisis ton mot de passe : avec ton pseudo, il t\'ouvrira ensuite ton espace membre et l\'espace officiers ({pageoff}). Ce code est personnel, ne le partage pas.';
const CUSTOM_EMOJI=/^<(a?):([A-Za-z0-9_]{2,32}):(\d{15,22})>$/;
const EMOJIS={
  'Guerre':'⚔️ 🗡️ 🛡️ 🏹 🔥 💀 ☠️ 👑 🏆 🥇 🎯 💪 🩸 ⚡ 🌩️ 🌑 🕯️ 🐉 👹 😈',
  'Réactions':'😀 😄 😁 😎 🤩 😅 😂 🙂 😉 😍 🤔 😴 😢 😡 🤯 🥳 👍 👎 👌 ✌️ 🤞 👏 🙌 🙏 👋 🫡 🤝',
  'Infos':'✅ ❌ ⚠️ ❗ ❓ 📌 📣 📢 🔔 📅 🗓️ ⏰ ⏳ 🔗 🔑 🔒 📲 💬 ✉️ 📝 ➡️ ⬇️ 🔴 🟢 🟡 🔵 ⭐ ✨ 🎉 🎮'
};
let inviteDraft=null;     // message membre en cours de modification, conservé quand on change d'onglet
let inviteDraftChef=null; // message chef de guerre en cours de modification

function formatInvite(text,pseudo,code,equipe){
  const page=new URL('./',location.href).href;
  const c=encodeURIComponent(code);
  const values={pseudo,code,page:page+'index.html#/code',pageoff:page+'officiers.html',lien:page+'index.html#c='+c,lienchef:page+'chef.html#c='+c,lienoff:page+'officiers.html#c='+c,equipe:equipe||''};
  return text.replace(/\{(pseudo|code|pageoff|page|lienchef|lienoff|lien|equipe)\}/g,(_,k)=>values[k]);
}
/** Équipe dirigée par ce membre (chef de guerre), ou null : le message suit toujours son statut du moment. */
function inviteChiefTeam(data,m){
  const t=(data.teams||[]).find(x=>x.leader===m.id);
  return t?t.t+(t.name?' ('+t.name+')':''):null;
}
/** Message d'accès selon le profil : officier (rang) → espace officiers, chef de guerre → espace chef, sinon membre. */
function inviteFor(data,m,code){
  const team=inviteChiefTeam(data,m), s=data.settings||{};
  if(m.rank==='officier'||m.rank==='chef_adjoint'||m.rank==='chef_clan')return formatInvite(DEFAULT_INVITE_OFF,m.n,code,team);
  return team?formatInvite(s.inviteChef||DEFAULT_INVITE_CHEF,m.n,code,team):formatInvite(s.invite||DEFAULT_INVITE,m.n,code);
}
/** Fenêtre des officiers : aperçu du message d'accès d'un joueur dont le statut de chef change, avec copie. */
async function invitePopup(ctx,m,became){
  const code=ctx.codeOf(m);if(!code)return;
  const text=inviteFor(ctx.data,m,code);
  const v=await ui.sheet({title:became?`${m.n} est chef de guerre`:`${m.n} n'est plus chef de guerre`,
    html:`<p class="hint">${became?'Envoie-lui son message de chef (lien vers son espace chef) :':'Son accès redevient celui d\'un membre. Envoie-lui le message membre :'}</p>
      <div class="preview discord inv-pop">${discordHtml(text)}</div>`,
    actions:[{label:'Plus tard',value:false},{label:'Copier le message',value:true,kind:'main'}]}).done;
  if(v===true)copyText(text,'Message copié, envoie-le en message privé');
}
const emojiImg=(animated,name,id)=>`<img class="cemoji" src="https://cdn.discordapp.com/emojis/${id}.${animated?'gif':'png'}?size=48" alt=":${name}:" title=":${name}:">`;

/** Aperçu proche du rendu Discord. Tout le texte est échappé avant la mise en forme. */
function discordHtml(text){
  const kept=[];
  const keep=html=>`\u0000${kept.push(html)-1}\u0000`;
  let s=esc(text.replace(/\u0000/g,''));
  s=s.replace(/\\([*_~|`\\[\]])/g,(_,c)=>keep(c)); // caractère échappé (pseudo contenant _ ou *, crochets d'un lien neutralisé)
  s=s.replace(/```\n?([\s\S]*?)```/g,(_,c)=>keep(`<pre>${c}</pre>`))
     .replace(/`([^`\n]+)`/g,(_,c)=>keep(`<code>${c}</code>`))
     .replace(/&lt;(a?):([A-Za-z0-9_]{2,32}):(\d{15,22})&gt;/g,(_,a,n,id)=>keep(emojiImg(a,n,id)))
     .replace(/https?:\/\/[^\s<]+/g,u=>keep(`<span class="lnk">${u}</span>`));
  s=s.replace(/\*\*([\s\S]+?)\*\*/g,'<b>$1</b>')
     .replace(/__([\s\S]+?)__/g,'<u>$1</u>')
     .replace(/~~([\s\S]+?)~~/g,'<s>$1</s>')
     .replace(/\|\|([\s\S]+?)\|\|/g,'<span class="spoiler">$1</span>')
     .replace(/\*([^*\n]+)\*/g,'<i>$1</i>')
     .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gu,'$1<i>$2</i>');
  s=s.split('\n').map(l=>{
    let m;
    if((m=l.match(/^(#{1,3}) (.+)/)))return `<div class="h${m[1].length}">${m[2]}</div>`;
    if((m=l.match(/^&gt; (.*)/)))return `<div class="quote">${m[1]||'&nbsp;'}</div>`;
    if((m=l.match(/^[-*] (.+)/)))return `<div class="li">${m[1]}</div>`;
    return `<div>${l||'&nbsp;'}</div>`;
  }).join('');
  return s.replace(/\u0000(\d+)\u0000/g,(_,i)=>kept[i]);
}

/* ---------- barre de mise en forme et emojis, partagée par les éditeurs ---------- */
const MD_MARKS=[['**','G','Gras (Ctrl+B)','b'],['*','I','Italique (Ctrl+I)','i'],['__','S','Souligné (Ctrl+U)','u'],['~~','B','Barré','s'],['`','<>','Code','c'],['||','▒','Texte masqué (spoiler)','x']];
const MD_LINES=[['## ','Titre','Titre'],['> ','❝','Citation'],['- ','• Liste','Liste à puces']];
const mdToolbar=()=>`<div class="mdbar">${MD_MARKS.map(([m,l,t,c])=>`<button type="button" class="md-${c}" data-md="${m}" title="${t}" aria-label="${t}">${esc(l)}</button>`).join('')}
  <span class="sep"></span>${MD_LINES.map(([m,l,t])=>`<button type="button" data-line="${m}" title="${t}" aria-label="${t}">${l}</button>`).join('')}
  <span class="sep"></span><button type="button" data-x="emojiBtn" aria-expanded="false">😀 Emoji</button></div>
  <div class="picker" data-x="picker" hidden></div>`;

/** Branche la barre d'outils de « root » sur la zone de texte « tpl ». changed() est appelé après chaque modification. */
function wireMarkdown(root,tpl,{max,settings,apply,changed}){
  const x=n=>$(`[data-x=${n}]`,root);
  function replace(start,end,text,selFrom,selTo){
    if(tpl.value.length-(end-start)+text.length>max)return setStatus(`⚠ Message trop long (${max} caractères maximum)`,'err');
    tpl.setRangeText(text,start,end,'end');
    if(selFrom!==undefined)tpl.setSelectionRange(selFrom,selTo);
    tpl.focus();changed();
  }
  /** Entoure la sélection d'un marqueur Discord ; un second clic le retire. */
  function wrap(mark){
    const a=tpl.selectionStart,b=tpl.selectionEnd,v=tpl.value,n=mark.length,sel=v.slice(a,b);
    const around=v.slice(a-n,a)===mark&&v.slice(b,b+n)===mark&&!(mark==='*'&&v.slice(a-2,a)==='**'&&v.slice(a-3,a)!=='***');
    if(around)return replace(a-n,b+n,sel,a-n,b-n);
    const inner=sel||'texte';
    replace(a,b,mark+inner+mark,a+n,a+n+inner.length);
  }
  /** Ajoute (ou retire) un préfixe au début de chaque ligne sélectionnée. */
  function prefix(mark){
    const v=tpl.value, a=v.lastIndexOf('\n',tpl.selectionStart-1)+1;
    let b=v.indexOf('\n',tpl.selectionEnd);if(b<0)b=v.length;
    const block=v.slice(a,b).split('\n'), all=block.every(l=>l.startsWith(mark));
    const out=block.map(l=>all?l.slice(mark.length):l.startsWith(mark)?l:mark+l).join('\n');
    replace(a,b,out,a,a+out.length);
  }
  const mine=()=>settings().emojis||[];
  function drawPicker(){
    const btn=(value,label,title)=>`<button type="button" data-emoji="${esc(value)}"${title?` title="${esc(title)}"`:''}>${label}</button>`;
    x('picker').innerHTML=`<div class="group"><h5>Emojis du serveur</h5><div class="grid-e">${mine().map(code=>{const m=code.match(CUSTOM_EMOJI);return m?btn(code,emojiImg(m[1],m[2],m[3]),':'+m[2]+':'):''}).join('')||'<span class="muted">Aucun pour le moment.</span>'}</div>
      <div class="addemoji"><input type="text" data-x="newEmoji" placeholder="&lt;:nom:123456789012345678&gt;" aria-label="Code de l'emoji du serveur"><button type="button" class="btn small" data-x="addEmoji">Ajouter</button>
        ${mine().length?'<button type="button" class="btn small danger" data-x="delEmoji">Retirer le dernier</button>':''}</div>
      <div class="hint">Dans Discord, écris <b>\\</b> juste avant l'emoji (ex. <b>\\:nom:</b>), envoie, puis copie le code affiché.</div></div>`
      +Object.entries(EMOJIS).map(([g,list])=>`<div class="group"><h5>${g}</h5><div class="grid-e">${list.split(' ').map(e=>btn(e,e)).join('')}</div></div>`).join('');
  }
  async function setEmojis(list){
    const j=await save('setEmojis',{emojis:list});
    if(j){apply(j);drawPicker()}
  }
  tpl.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey))return;
    const mark={b:'**',i:'*',u:'__'}[e.key.toLowerCase()];
    if(mark){e.preventDefault();wrap(mark)}
  });
  root.addEventListener('mousedown',e=>{if(e.target.closest('.mdbar button,[data-emoji],[data-var]'))e.preventDefault()}); // garde la sélection
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.md)wrap(b.dataset.md);
    else if(b.dataset.line)prefix(b.dataset.line);
    else if(b.dataset.var)replace(tpl.selectionStart,tpl.selectionEnd,b.dataset.var);
    else if(b.dataset.emoji)replace(tpl.selectionStart,tpl.selectionEnd,b.dataset.emoji);
    else if(b.dataset.x==='emojiBtn'){const p=x('picker');p.hidden=!p.hidden;b.setAttribute('aria-expanded',!p.hidden);if(!p.hidden)drawPicker()}
    else if(b.dataset.x==='addEmoji'){
      const code=x('newEmoji').value.trim();
      if(!CUSTOM_EMOJI.test(code))return setStatus('⚠ Colle le code complet, de la forme <:nom:123…>','err');
      if(!mine().includes(code))setEmojis([...mine(),code]);
    }
    else if(b.dataset.x==='delEmoji')setEmojis(mine().slice(0,-1));
  });
  return {replace};
}

/** settings() renvoie les réglages courants ; apply(vue) reçoit la réponse du serveur après un enregistrement. */
function inviteEditor(root,settings,apply,kind){
  const chef=kind==='chef', DEF=chef?DEFAULT_INVITE_CHEF:DEFAULT_INVITE;
  const saved=()=>(chef?settings().inviteChef:settings().invite)||DEF;
  const getDraft=()=>chef?inviteDraftChef:inviteDraft, setDraft=v=>{if(chef)inviteDraftChef=v;else inviteDraft=v};
  root.innerHTML=`<details class="card invite" open><summary>✉️ ${chef?'Message d\'un chef de guerre':'Message d\'invitation d\'un membre'}</summary>
    <div class="two"><div>
      ${mdToolbar()}
      <textarea data-x="tpl" maxlength="1500" rows="9" aria-label="${chef?'Message d\'un chef de guerre':'Message d\'invitation'}">${esc(getDraft()??saved())}</textarea>
      <div class="vars">Insérer : ${[['pseudo','Pseudo'],['code','Code'],['lien','Lien direct'],...(chef?[['lienchef','Lien espace chef'],['equipe','Équipe']]:[]),['page','Adresse du site']].map(([k,l])=>`<button type="button" class="chip" data-var="{${k}}">${l}</button>`).join('')}<span class="count" data-x="chars"></span></div>
      <div class="savebar"><button type="button" class="btn main" data-x="save">💾 Enregistrer le message</button><button type="button" class="btn" data-x="cancel">Annuler les changements</button>
        <button type="button" class="btn" data-x="reset">Message par défaut</button><span data-x="state" role="status"></span></div>
    </div>
    <div><div class="muted">Aperçu tel qu'il apparaîtra sur Discord</div><div class="preview discord" data-x="prev"></div><div class="err" data-x="warn"></div></div></div></details>`;
  const x=n=>$(`[data-x=${n}]`,root), tpl=x('tpl');

  function update(){
    const v=tpl.value, dirty=v!==saved();
    setDraft(dirty?v:null);
    x('prev').innerHTML=discordHtml(formatInvite(v||DEF,'Pseudo','Pseudo-1234','8.1 (Aube)'));
    x('chars').textContent=`${v.length} / 1500`;
    x('warn').textContent=v&&!/\{(code|lien)\}/.test(v)?'⚠ Sans « Code » ni « Lien direct », le joueur ne pourra pas se connecter.':'';
    x('save').disabled=x('cancel').disabled=!dirty;
    x('state').textContent=dirty?'● Changements non enregistrés':'✓ Message enregistré';
    x('state').className=dirty?'dirty':'clean';
  }
  async function store(){
    if(tpl.value===saved())return;
    const text=tpl.value===DEF?'':tpl.value;
    x('save').disabled=true;
    const j=await save('setInvite',chef?{text,kind:'chef'}:{text});
    if(j){apply(j);if(!text.trim())tpl.value=saved()}
    update();
  }
  wireMarkdown(root,tpl,{max:1500,settings,apply,changed:update});
  tpl.addEventListener('input',update);
  tpl.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();store()}});
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.x==='save')store();
    else if(b.dataset.x==='cancel'){tpl.value=saved();update()}
    else if(b.dataset.x==='reset'){if(confirm('Remplacer le texte par le message par défaut ? Il faudra ensuite l\'enregistrer.')){tpl.value=DEF;update()}}
  });
  update();
}
/** Les deux modèles : membre et chef de guerre (le message copié suit le statut du joueur au moment de la copie). */
function inviteEditors(root,settings,apply){
  let kind='membre';
  root.innerHTML=`<div class="inv-kinds seg" role="tablist" aria-label="Modèle de message"><button type="button" class="on" data-k="membre" aria-selected="true">Membre</button><button type="button" data-k="chef" aria-selected="false">Chef de guerre</button></div>
    <p class="hint inv-kind-hint">Le bouton « Inviter » copie le message chef pour un chef de guerre, le message membre sinon. Quand un joueur devient ou cesse d'être chef, une fenêtre te propose son nouveau message.</p>
    <div data-x="ed"></div>`;
  const draw=()=>inviteEditor($('[data-x=ed]',root),settings,apply,kind);
  root.querySelector('.inv-kinds').addEventListener('click',e=>{
    const b=e.target.closest('[data-k]');if(!b||b.dataset.k===kind)return;
    kind=b.dataset.k;
    root.querySelectorAll('.inv-kinds [data-k]').forEach(x=>{const on=x.dataset.k===kind;x.classList.toggle('on',on);x.setAttribute('aria-selected',on)});
    draw();
  });
  draw();
}
addEventListener('beforeunload',e=>{if(inviteDraft!==null||inviteDraftChef!==null){e.preventDefault();e.returnValue=''}});
