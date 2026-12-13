'use strict';
// Officiers : module Excel (off-xlsx-import). Classeur lu par ER2Xlsx.read → paquet « er2-workbook-1 » (même parcours que le .json).
// Portage fidèle de build_pack.py (lot F) : mêmes feuilles, mêmes règles, mêmes normalisations, même sortie.
// Les feuilles écrites par l'export (« Membres V2 », « Historique », « Alliés », « Clans alliés ») sont prioritaires quand elles existent :
//   « Membres V2 » remplace la liste du clan, S1, les registres, les fusions et « Sortie » ; « Historique » remplace les feuilles d'archive ;
//   « Alliés » remplace les feuilles de Rite tous clans ; « Clans alliés » remplace la liste fixe. « GDO NovDec » (présences ≥ 26/11)
//   et « 2M proposition de modification » (brouillon) se lisent pareil dans les deux cas. Aucune remarque libre n'entre dans le paquet.
// Sans réseau, sans dépendance. Usage : ER2XlsxImport.toPack(await ER2Xlsx.read(fichier), {source, built}) → {pack, report, errors}.
(function(root){

const WAR_START='2026-11-26';
const Y=2026;
const LEGACY={s1:'S1',gdonov:'GDO NovDec',fusions:'fusions',gdo:'Gdo',draft:'2M proposition de modification',r1622:'1622',r0405:'04052026',
  sortie:'Sortie',r2206:'22062026 (Immo)',r2007:'2007',tours:'Guerre des tours 19-09-2026',pr0410:'Présents Rite 04-10',rite0410:'Rite 04-10-2026',
  gr1110:'Groupage Rite 11-10 tous clans',rite1110:'Rite 11-10-2026 Reapers'};
const EXPORT={membres:'Membres V2',hist:'Historique',allies:'Alliés',clans:'Clans alliés',draft:'Brouillon'};
const CLANS_DEFAULT=['Next','Les aventuriers sales','Les aventuriers sucrés','Nextroll','Les Gaulois','Obsidia'];
const CLASSES=['','T','De','C','Ne','Bk','M','D','Dh','B','S'];

// ---------------------------------------------------------------- outils (mêmes règles que build_pack.py)
/** Valeur de case → texte (comme txt() en Python : entier sans « .0 », espace insécable → espace, bords retirés). */
function txt(v){
  if(v===null||v===undefined)return '';
  if(typeof v==='boolean')return v?'True':'False';
  return String(v).replace(/ /g,' ').trim();
}
const colNum=l=>{let n=0;for(const ch of l)n=n*26+ch.charCodeAt(0)-64;return n};
const colLetter=n=>{let s='';while(n>0){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26)}return s};
/** Case (ligne et colonne comptées à partir de 1, colonne en lettres ou en nombre), brute. */
const raw=(ws,r,c)=>{const row=ws&&ws.rows[r-1];if(!row)return null;const v=row[(typeof c==='number'?c:colNum(c))-1];return v===undefined?null:v};
const val=(ws,r,c)=>txt(raw(ws,r,c));
const maxRow=ws=>ws?ws.rows.length:0;
const maxCol=ws=>ws?ws.rows.reduce((m,r)=>Math.max(m,r?r.length:0),0):0;
/** Date de case ou texte → 'YYYY-MM-DD' ou ''. */
function iso(v){
  const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(txt(v));
  return m?`${m[1]}-${m[2]}-${m[3]}`:'';
}
/** Comme iso(), accepte en plus « jj/mm/aaaa » (feuilles de l'export retouchées à la main). */
function isoAny(v){
  const d=iso(v);if(d)return d;
  const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(txt(v));
  return m?`${m[3]}-${pad2(m[2])}-${pad2(m[1])}`:'';
}
const pad2=x=>String(x).padStart(2,'0');
const pad4=x=>String(x).padStart(4,'0');
function validDate(d){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d||'');if(!m)return false;
  const y=+m[1],mo=+m[2],da=+m[3];if(y<1||mo<1||mo>12||da<1)return false;
  return da<=new Date(Date.UTC(2000,mo,0)).getUTCDate()-(mo===2&&!(y%4===0&&(y%100!==0||y%400===0))?1:0);
}
/** Tri par point de code (comme sorted() en Python). */
const cmp=(a,b)=>{const A=[...a],B=[...b];for(let i=0;i<Math.min(A.length,B.length);i++){const x=A[i].codePointAt(0),y=B[i].codePointAt(0);if(x!==y)return x-y}return A.length-B.length};
const maxStr=l=>l.reduce((m,x)=>cmp(x,m)>0?x:m);
const minStr=l=>l.reduce((m,x)=>cmp(x,m)<0?x:m);
/** float() de Python puis int() : texte numérique ou nombre → entier tronqué, sinon null. */
function pyInt(v){
  if(typeof v==='number')return Number.isFinite(v)?Math.trunc(v):null;
  if(typeof v==='boolean')return v?1:0;
  if(typeof v!=='string')return null;
  const s=v.trim();
  if(!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s))return null;
  const n=Number(s);return Number.isFinite(n)?Math.trunc(n):null;
}

const SUBST={'ø':'o','Ø':'o','æ':'ae','Æ':'ae','œ':'oe','ß':'ss','đ':'d','ł':'l','ı':'i'};
/** Copie de er2_norm (lib.php) : NFD, sans diacritiques, minuscules, lettres et chiffres seuls. */
const er2norm=s=>String(s).normalize('NFD').replace(/\p{Mn}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
/** Normalisation large pour le rapprochement (ø→o, æ→ae…). */
const bnorm=s=>er2norm(String(s).replace(/[øØæÆœßđłı]/g,ch=>SUBST[ch]));
function cleanName(s){
  s=txt(s);
  s=s.replace(/\s+R$/,'');               // « CMaurice   R » (marque reroll de GDO NovDec)
  s=s.replace(/\s*\([^)]*\)\s*$/,'');    // « FerhatJSK (ait) », « Glorfindel(auredhir) »
  return s.trim();
}
/** Clés de rapprochement certaines : normalisation, suffixe « -N », ornements non latins. */
function keysOf(s){
  const out=[];
  const k=bnorm(s);if(k)out.push(k);
  const k2=bnorm(String(s).trim().replace(/-\d+$/,''));if(k2&&!out.includes(k2))out.push(k2);
  if(/[A-Za-z]/.test(s)){const k3=bnorm(s).replace(/[^a-z0-9]/g,'');if(k3&&!out.includes(k3))out.push(k3)}
  return out;
}

const RANKS=['novice','adepte','vigie','traquelumiere','lame','fantome','invisible','murmure'];
const ROMAN={i:1,ii:2,iii:3,iv:4,'1':1,'2':2,'3':3,'4':4};
const RANK_NAMES=['Novice','Adepte','Vigie','Traque-lumière','Lame','Fantôme','Invisible','Murmure'];
/** « Lame 4 », « Invisible II », « Traque-lumière I » → 1..32 ; 0 si illisible. */
function rank(s){
  const m=/^(.*?)\s+([IVX]+|\d)$/i.exec(txt(s));
  if(!m)return 0;
  const base=bnorm(m[1]),lvl=ROMAN[m[2].toLowerCase()];
  if(!RANKS.includes(base)||!lvl)return 0;
  return RANKS.indexOf(base)*4+lvl;
}

const CLASS={c:'C',de:'De',n:'Ne',ne:'Ne',dr:'D',d:'D',dh:'Dh',b:'B',s:'S',t:'T',m:'M',bk:'Bk',
  croise:'C',demoniste:'De',necromancien:'Ne',druide:'D',chasseurdedemons:'Dh',barbare:'B',
  sorcier:'S',sorciere:'S',tempete:'T',moine:'M',chevalierdesang:'Bk'};
const cls=s=>Object.prototype.hasOwnProperty.call(CLASS,bnorm(s))?CLASS[bnorm(s)]:'';

/** « 4,4 k », « 3,4k », « 5K7 », « 1K45 », « 3K » → « 4,4 » / « 5,7 » / « 3 ». */
function reso(s){
  s=txt(s).replace(/ /g,'');
  let m=/^(\d+)[kK](\d*)$/.exec(s);
  if(m)return m[1]+(m[2]?','+m[2]:'');
  m=/^(\d+)(?:[,.](\d+))?[kK]?$/.exec(s);
  if(m)return m[1]+(m[2]?','+m[2]:'');
  return '';
}
function ddmm(s,year){
  const m=/(\d{1,2})\/(\d{1,2})/.exec(s);
  return m?`${pad4(year===undefined?Y:year)}-${pad2(+m[2])}-${pad2(+m[1])}`:'';
}
const hasOwn=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const K2=(...a)=>a.join('\u0000');

// Variantes sûres non couvertes par la normalisation (fautes de frappe d'officiers, même joueur sans ambiguïté)
const MANUAL={
  // membres actuels (grille GDO NovDec <-> liste du clan : correspondance un pour un)
  'Abeilleaubourdon':'Abeilleaubourbon','Ariaya':'Ariraya','Änödt':'ÄsNödt','Barbo':'Barb0','BarbO':'Barb0',
  'Dumbledor':'Dumbuldore','Erinys':'Erinnys','FéeClochette':'FéeClochettes','FerathJSK':'FerhatJSK',
  'Florianne39':'floriane39','Gouros2leretour':'Gouros2retour','Guila':'GUILIA','GULIA':'GUILIA','GUILLA':'GUILIA',
  'Kernounoss':'kernounos','Kevvann':'Kevvan5110','Kevyan5110':'Kevvan5110','Kevvans5110':'Kevvan5110',
  'Khrysaor':'Khrysaore','Krysaore':'Khrysaore','Crysaore':'Khrysaore','Kraybenvanduck':'KraybenVanDuyck',
  'KraybenVonduyck':'KraybenVanDuyck','Marlboro':'了MARLBORO了','ʃ MARLBORO ʃ':'了MARLBORO了','Misska':'MissKha',
  'MOR34RICO':'MOI34RICO','Moi34Ricco':'MOI34RICO','Pow3erplant':'Pow3rplant','Popeye38':'Popeyedu38',
  'RasorsEdge':'RazorsEdge','Scott':'Scott51','SunsSky':'SunSky','Warmotti':'Warmoti','Snaggy':'Snagy',
  'Oksadia':'Oksadiaa','Vallarcane':'VallaArcane','Blachsabbat':'Blacksabbat','GrglmrgI':'Grglmrgl','Couros2retour':'Gouros2retour',
  // renommages connus (rapport + LOG joueur « Vane(Cestmaurice) », « Lolric(Trollolric) »)
  'Glorfindel':'Auredhir','Cestmaurice':'Vané','Trollolric':'Landric',
  // anciens membres : variantes d'un même pseudo
  'AlosysiusBerg':'AloysiusBerg','Justxolf':'Justwolf','Elminteuse':'Elminsteuse','Amboria':'Ambiora',
  'PalinTapdemon':'PalinTapdaemon','XxFuurryxx':'XxFuryyxx','Kaliyuga':'Kaliyuga006','Shodaskitetsu':'ShodaiKitetsu',
  'Apekstap':'APEKCTAP','Арекстар':'APEKCTAP','Nagotopein2':'Nagatopein2'
};
// Paires douteuses : jamais fusionnées, seulement listées
const UNCERTAIN=[
  ['Alvard','Stysc','soupçon noté dans GDO NovDec (« Alvard => suspicion Stysc ») ; la grille 2M donne Alvard Ne/1,2 k, GDO NovDec Stysc Ne/1,2 k'],
  ['Vadim','HelloJojo','soupçon noté dans GDO NovDec (« Vadim => suspicion Hellojojo »)'],
  ['Poirelily','Lolitoun','sens principal/reroll à confirmer (2007, 1622, 04052026 et fusions bloc 1 disent : Poirelily reroll de Lolitoun)'],
  ['Hugodelirix','Vané','même équipe 8.1, Nécromancien 8K en octobre comme Vané aujourd\'hui ; CMaurice serait l\'ancien compte'],
  ['APEKCTAP','ДРЕКСТАР','pseudo cyrillique proche (Арекстар / Дрекстар) ; équipe 2.1 dans Gdo ; la grille 2M donne Apekstap Dh/2,6 k et GDO NovDec ДРЕКСТАР Dh/2,6 k : très probablement le même joueur'],
  ['Tragicomix','Tragix','jamais sur la même feuille, orthographe proche'],
  ['Kernunnos','kernounos','sortie (feuille Sortie, 2025) au pseudo proche d\'un membre actif'],
  ['Arhès','Åręs','sortie le 05/01/2026 au pseudo proche d\'un membre actif'],
  ['まZODDあ','Zodd','ornements différents, deux lignes distinctes dans la feuille Gdo'],
  ['Powerltou','Pow3rplant','orthographe proche (2007 / GDO NovDec)'],
  ['EliasLeFourbe','EliasDeCendreval','pseudos proches, lien non établi'],
  ['DamsIGod','DamIsGod','sortie 2025 (feuille Sortie) au pseudo proche d\'un membre actif ; ignorée'],
  ['Volthis','Volthys','deux sorties le même jour (Sortie), orthographe proche ; gardés séparés'],
  ['Tryx','Tryxx','deux sorties (Sortie), orthographe proche ; gardés séparés']
];
const TDG_NAMES={lescarpettes:'Les Carpettes',lesdejantes:'Les Déjantés',zarathis:'Zarathis',sapoud:'Sapoud',
  silentreapers:'SilentReapers',leslouveteaux:'Les Louveteaux',violentrays23:'Violentrays23',abysslords:'ABYSS LORDS'};
const FLAG_S1={asurveiller:'surveiller',adegager:'degager',avirer:'virer'};
const FLAG={...FLAG_S1,surveiller:'surveiller',degager:'degager',virer:'virer'};

/**
 * Classeur lu par ER2Xlsx.read → {pack, report, errors}.
 * opts.source : nom du fichier (« Eternal Reapers.xlsx » par défaut) ; opts.built : date du paquet 'YYYY-MM-DD' (aujourd'hui par défaut).
 */
function toPack(book,opts){
  opts=opts||{};
  const now=new Date();
  const BUILT=validDate(opts.built)?opts.built:`${now.getFullYear()}-${pad2(now.getMonth()+1)}-${pad2(now.getDate())}`;
  const sheets=(book&&Array.isArray(book.sheets))?book.sheets:[];
  const byName=new Map();
  for(const s of sheets)if(s&&Array.isArray(s.rows)&&!byName.has(bnorm(s.name)))byName.set(bnorm(s.name),s);
  const used=new Set(),skipped=new Map();
  const sheet=name=>{const s=byName.get(bnorm(name))||null;if(s)used.add(s.name);return s};
  const has=name=>byName.has(bnorm(name));
  const skip=(name,why)=>{const s=byName.get(bnorm(name));if(s&&!used.has(s.name))skipped.set(s.name,why)};

  const V2=has(EXPORT.membres);   // classeur écrit par l'export : « Membres V2 » fait foi pour les membres
  const HIST=has(EXPORT.hist);
  const ALS=has(EXPORT.allies);

  const R=new Map();             // journal du rapport : section → lignes
  const note=(sec,msg)=>{if(!R.has(sec))R.set(sec,[]);R.get(sec).push(msg)};

  // ---------------------------------------------------------------- personnes
  const P=new Map();             // nom canonique → fiche
  const IDX=new Map();           // clé → nom canonique
  const MERGES=new Map();        // nom canonique → Set des écritures
  let recording=!V2;             // classeur d'origine : chaque écriture rencontrée devient un alias
  const useManual=!V2;
  const MANUAL_K=new Map();
  if(useManual)for(const [k,v] of Object.entries(MANUAL))MANUAL_K.set(bnorm(k),v);
  const UNC_NAMES=new Set(),UNC_PAIRS=new Set();
  const pairKey=(a,b)=>a<b?K2(a,b):K2(b,a);
  if(useManual)for(const [a,b] of UNCERTAIN){UNC_NAMES.add(bnorm(a));UNC_NAMES.add(bnorm(b));UNC_PAIRS.add(pairKey(bnorm(a),bnorm(b)))}

  function person(n,active){
    const p={n,aka:[],active,team:'',c:'',r:'',since:'',x:'',om:0,omp:null,omh:[],tdg:'',loan:null,oflag:'',main:''};
    P.set(n,p);
    for(const k of keysOf(n))if(!IDX.has(k))IDX.set(k,n);
    return p;
  }
  function addVariant(n,v){
    if(!recording)return;
    v=cleanName(v);
    if(!v||v===n)return;
    if(!MERGES.has(n))MERGES.set(n,new Set());
    MERGES.get(n).add(v);
    for(const k of keysOf(v))if(!IDX.has(k))IDX.set(k,n);
  }
  /** Nom → nom canonique connu, ou null (l'écriture est retenue comme variante). */
  function find(name){
    const n=cleanName(name);
    if(!n)return null;
    const k=bnorm(n);
    if(MANUAL_K.has(k)){
      const tgt=MANUAL_K.get(k);
      if(P.has(tgt)){addVariant(tgt,n);return tgt}
      for(const kk of keysOf(tgt))if(IDX.has(kk)){const c=IDX.get(kk);addVariant(c,n);return c}
      return null;
    }
    for(const kk of keysOf(n))if(IDX.has(kk)){
      const c=IDX.get(kk);
      if(UNC_PAIRS.has(pairKey(k,bnorm(c))))return null;   // paire douteuse : jamais fusionnée
      addVariant(c,n);
      return c;
    }
    return null;
  }
  /** Membre connu, sinon ancien membre créé (inactif) sous ce pseudo. */
  function get(name,create,src){
    if(create===undefined)create=true;
    const n=cleanName(name);
    if(!n||/^[\d.\s]*$/.test(n))return null;
    const c=find(n);
    if(c)return c;
    if(!create)return null;
    const k=bnorm(n);
    const canon=MANUAL_K.has(k)?MANUAL_K.get(k):n;
    person(canon,false);
    if(canon!==n)addVariant(canon,n);
    note('_created',`${canon} (${src||''})`);
    return canon;
  }

  const ROSTER=[];
  const PRES=[];
  const SINCE=new Map();         // nom → Map(feuille → date)
  const SORT=new Map();          // nom → {since:[], x:[]}
  const SORTIE_SEEN=new Set();
  const KEEP=new Set();          // membres lus dans « Membres V2 » : toujours dans le paquet
  const CLASS_OF=new Map();
  const EV=new Map(),ATT=new Map(),ANS=new Map(),ALLY=new Map();
  const AL=new Map(),AL_ALT=new Map();
  let clansList=CLANS_DEFAULT.slice();

  // ---------------------------------------------------------------- 0. Membres V2 (feuille de l'export, prioritaire)
  const s2=sheet(LEGACY.gdonov);
  let rosterHead=0;               // ligne « Liste du clan » de GDO NovDec (118 dans le classeur d'origine)
  if(s2)for(let r=1;r<=maxRow(s2);r++)if(val(s2,r,'A')==='Liste du clan'){rosterHead=r;break}
  if(V2){
    readMembersV2(sheet(EXPORT.membres));
  }else if(s2){
    // ---------------------------------------------------------------- 1. Liste du clan (GDO NovDec, sous « Liste du clan »)
    if(rosterHead)for(let r=rosterHead+1;r<=maxRow(s2);r++){
      const a=val(s2,r,'A'),d=val(s2,r,'D');
      if(!a)continue;
      person(a,true);
      if(d&&d!==a)addVariant(a,d);
    }
    note('roster',`${P.size} pseudos dans la « Liste du clan » (colonne A, identique au relevé en jeu de S1 ; la colonne D sert d'alias quand elle diffère)`);
    for(const n of P.keys())ROSTER.push(n);
    for(const [oldN,newN] of [['Glorfindel','Auredhir'],['Cestmaurice','Vané'],['Trollolric','Landric']])
      addVariant(newN,oldN);    // renommages connus : toujours en aka
  }

  // Grille par équipe : équipe, classe, réso (classeur d'origine) et présences ≥ 26/11 (les deux formats)
  if(s2){
    const dcols=[];   // [colonne, date, clé p|v]
    for(let c=4;c<=maxCol(s2);c++){
      const h=val(s2,2,c);if(!h)continue;
      let d=iso(raw(s2,2,c))||isoAny(h.replace(/^.*?(\d{1,2}\/\d{1,2}\/\d{4}).*$/,'$1'));
      if(!d){d=ddmm(h);if(d&&d<WAR_START)d=ddmm(h,Y+1)}
      if(!d||!validDate(d))continue;
      const hb=bnorm(h);
      dcols.push([c,d,hb.startsWith('veillee')||hb.startsWith('rite')?'v':'p']);
    }
    let team=null;
    const seenGrid=new Set();
    const end=rosterHead?rosterHead-1:maxRow(s2);
    for(let r=3;r<=end;r++){
      const a=val(s2,r,'A');
      if(!a)continue;
      const m=/^Équipe\s+(\d\.\d)$/.exec(a);
      if(m){team=m[1];continue}
      if(a.startsWith('Groupe 0')){team='';continue}
      if(team===null||a.startsWith('Joueurs en'))continue;
      const n=find(a);
      if(!n){note('drop',`GDO NovDec ligne ${r} « ${a} » : aucun pseudo de la liste du clan ne correspond`);continue}
      if(seenGrid.has(n)){note('drop',`GDO NovDec : « ${n} » en double dans la grille`);continue}
      seenGrid.add(n);
      const p=P.get(n);
      if(!V2){
        p.team=team;
        const c=cls(val(s2,r,'B'));
        if(val(s2,r,'B')&&!c)note('assume',`Classe inconnue « ${val(s2,r,'B')} » pour ${n}`);
        p.c=c;
        p.r=reso(val(s2,r,'C'));
      }
      for(const [cc,date,k] of dcols){
        if(date>BUILT)continue;
        const v=val(s2,r,cc);
        if(v==='Présent')PRES.push({date,k,n,v:'oui',t:team});
        else if(v==='Absent')PRES.push({date,k,n,v:'non',t:team});
        else if(v)note('drop',`GDO NovDec ${colLetter(cc)}${r} « ${v} » : valeur non reconnue`);
      }
    }
    if(!V2){
      const missing=ROSTER.filter(n=>!seenGrid.has(n));
      if(missing.length)note('assume','Membres de la liste du clan absents de la grille (aucune équipe) : '+missing.join(', '));
    }
  }

  let s18=null;
  if(!V2){
    // ---------------------------------------------------------------- 2. S1 : drapeaux (C, pour le nom en B) et rang actuel (D)
    const s1=sheet(LEGACY.s1);
    for(let r=2;r<=maxRow(s1);r++){
      const f=val(s1,r,'C');
      if(f){
        const b=val(s1,r,'B');
        const n=find(b);
        const fl=FLAG_S1[bnorm(f)];
        if(n&&fl&&P.get(n).active)P.get(n).oflag=fl;
        else note('drop',`S1 ligne ${r} : drapeau « ${f} » sur « ${b} » non appliqué`);
      }
      const d=val(s1,r,'D');
      if(d&&d.includes('—')){
        const i=d.indexOf('—');
        const nm=d.slice(0,i).trim(),rk=d.slice(i+1).trim();
        const n=find(nm),om=rank(rk);
        if(!n){note('drop',`S1 D${r} « ${nm} » : pseudo inconnu`);continue}
        if(!om){note('drop',`S1 D${r} « ${rk} » : rang illisible`);continue}
        P.get(n).om=om;
      }
    }

    // ---------------------------------------------------------------- 3. Registres 2007 / 1622 / 04052026 / 22062026 : entrée, TDG, rang de juillet, reroll
    const regSheet=(ws,label,tdg)=>{
      for(let r=2;r<=maxRow(ws);r++){
        const nm=val(ws,r,'D');
        if(!nm||nm.startsWith('Nom'))continue;
        const n=get(nm,true,label);
        if(!n)continue;
        const d=iso(raw(ws,r,'F'));
        if(d){if(!SINCE.has(n))SINCE.set(n,new Map());SINCE.get(n).set(label,d)}
        const t=val(ws,r,'E');
        if(tdg&&t&&!P.get(n).tdg)P.get(n).tdg=hasOwn(TDG_NAMES,bnorm(t))?TDG_NAMES[bnorm(t)]:t;
      }
    };
    for(const [nm,label] of [[LEGACY.r2007,'2007'],[LEGACY.r2206,'22062026'],[LEGACY.r0405,'04052026'],[LEGACY.r1622,'1622']]){
      const ws=sheet(nm);if(ws)regSheet(ws,label,true);
    }

    // rang « semaine 1 » de juillet (2007) → omh 2026-07-20
    s18=sheet(LEGACY.r2007);
    let zero=0;
    for(let r=2;r<=maxRow(s18);r++){
      const nm=val(s18,r,'D'),g=val(s18,r,'G');
      if(!nm||!g)continue;
      const n=find(nm);
      const om=rank(g);
      if(!om){
        if(g==='0'||g==='0.0')zero++;
        else note('drop',`2007 G${r} « ${g} » (${nm}) : rang illisible`);
        continue;
      }
      if(n)P.get(n).omh.push({d:'2026-07-20',om,omp:null});
    }
    if(zero)note('assume',`2007 « Rang semaine 1 » : ${zero} valeurs « 0.0 » ignorées (sens inconnu, pas de rang 0 importé)`);
  }

  // liens reroll → principal sûrs (2007/1622 colonne Main, fusions bloc 4)
  function setMain(rr,mm,why){
    const a=find(rr),b=find(mm);
    if(!a||!b){note('main',`Lien non repris : ${rr} -> ${mm} (${why}) : un des comptes n'est pas membre`);return}
    if(UNC_NAMES.has(bnorm(a))&&UNC_NAMES.has(bnorm(b))){note('main',`Lien non repris (douteux, voir « uncertain ») : ${a} -> ${b}`);return}
    const p=P.get(a);
    if(p.main&&p.main!==b){note('main',`Conflit : ${a} a déjà ${p.main} comme principal, ${b} ignoré`);return}
    p.main=b;
    note('main',`${a} -> compte principal ${b} (${why})`);
  }
  if(!V2){
    for(const [nm,label] of [[LEGACY.r2007,'2007'],[LEGACY.r1622,'1622']]){
      const ws=sheet(nm);
      for(let r=2;r<=maxRow(ws);r++){
        const n=val(ws,r,'D'),mn=val(ws,r,'C');
        if(n&&mn&&mn!=='Main')setMain(n,mn,`feuille ${label} colonne Main`);
      }
    }

    // ---------------------------------------------------------------- 4. fusions : bloc 3 (Ombres mi-novembre) et bloc 4 (rerolls)
    const s4=sheet(LEGACY.fusions);
    let blk3=0,blk4=0;
    for(let r=1;r<=maxRow(s4);r++){
      const a=val(s4,r,'A');
      if(a.startsWith('CLASSEMENT OMBRES'))blk3=r+2;
      if(a.startsWith('REROLLS'))blk4=r+2;
    }
    let n3=0;
    if(blk3)for(let r=blk3;r<=maxRow(s4);r++){
      const nm=val(s4,r,'B');
      if(!nm||!val(s4,r,'A'))break;
      const clan=val(s4,r,'C'),rk=val(s4,r,'E');
      const pts=pyInt(raw(s4,r,'D'));
      let n=find(nm);
      if(!n){
        if(clan!=='Eternal Reapers')continue;          // joueurs Shadow Reapers jamais passés chez ET
        n=get(nm,true,'fusions bloc 3 (ET)');
        if(!n)continue;
      }
      const om=rank(rk);
      if(!om){note('drop',`fusions B${r} « ${rk} » : rang illisible`);continue}
      const p=P.get(n);
      if(p.omh.some(h=>h.d==='2026-11-14')){note('drop',`fusions B${r} « ${nm} » : deuxième ligne Ombres pour ${n}, ignorée`);continue}
      p.omh.push({d:'2026-11-14',om,omp:pts});
      if(pts!==null)p.omp=pts;
      n3++;
    }
    if(s4)note('assume',`fusions bloc 3 : ${n3} lignes reprises en omh au 2026-11-14 (et omp = ces points) ; le rang actuel om vient de S1 « S2 règne »`);
    if(blk4)for(let r=blk4;r<=maxRow(s4);r++){
      const a=val(s4,r,'A'),b=val(s4,r,'B'),h=val(s4,r,'H');
      if(a.startsWith('SÉLECTION'))break;
      if(!b)continue;
      if(h.includes('Variante')){
        const n=find(a)||find(b);
        if(n){addVariant(n,a);addVariant(n,b)}
        continue;
      }
      if(a.includes('Templar')||h.includes('Templar')){note('main',`Lien non repris : ${b} -> « ${a} » (compte hors clan)`);continue}
      if(b==='Trollolric'||b==='Cestmaurice')continue;   // renommages, déjà en aka
      setMain(b,a,'fusions bloc 4');
    }

    // ---------------------------------------------------------------- 5. Prêt « Renfort Gaulois » (04052026, 22062026)
    const LOAN=new Map();
    for(const nmS of [LEGACY.r0405,LEGACY.r2206]){
      const ws=sheet(nmS);if(!ws)continue;
      const heads=[];for(let c=1;c<=maxCol(ws);c++)heads.push([c,val(ws,1,c)]);
      for(let r=2;r<=maxRow(ws);r++){
        const nm=val(ws,r,'D');
        if(!nm)continue;
        for(const [c,h] of heads){
          if(bnorm(val(ws,r,c)).startsWith('renfort')){
            const d=ddmm(h);
            const n=find(nm);
            if(n&&d){if(!LOAN.has(n))LOAN.set(n,[]);LOAN.get(n).push(d)}
          }
        }
      }
    }
    for(const [n,ds] of LOAN){
      P.get(n).loan={clan:'Les Gaulois',from:minStr(ds),to:maxStr(ds)};
      note('assume',`Prêt Les Gaulois pour ${n} : du ${minStr(ds)} au ${maxStr(ds)} (premier et dernier « Renfort Gaulois » vus)`);
    }
  }

  // ---------------------------------------------------------------- 6. Archive
  function ev(kind,date,label,n){
    const key=`a-${kind}-${date}`+(n?`-${n}`:'');
    if(!EV.has(key))EV.set(key,{key,date,type:kind,label});
    return key;
  }
  function put(store,key,name,v,src){
    const n=get(name,true,src);
    if(!n)return;
    const cur=store.get(K2(key,n));
    if(cur&&cur.v!==v){
      note('drop',`Conflit ${store===ATT?'présence':'réponse'} ${key} pour ${n} : « ${cur.v} » gardé, « ${v} » ignoré (${src})`);return;
    }
    store.set(K2(key,n),{key,n,v});
  }
  // Joueurs alliés (fiches) : « rลnん (Rank) » → clé du nom entre parenthèses
  function ally(clan,nm,c,r,date){
    let alt='';
    const m=/^(.*?)\s*\(([^)]*)\)\s*$/.exec(txt(nm));
    if(m){nm=m[1].trim();alt=m[2].trim()}else nm=txt(nm);
    let k=K2(clan,bnorm(nm));
    if(alt&&!AL.has(k)&&AL.has(K2(clan,bnorm(alt))))k=K2(clan,bnorm(alt));
    if(alt)AL_ALT.set(K2(clan,bnorm(alt)),k);
    if(AL_ALT.has(k))k=AL_ALT.get(k);
    let a=AL.get(k);
    if(!a){a={clan,n:nm,c:'',r:'',_d:''};AL.set(k,a)}
    if(date>=a._d){
      if(c)a.c=c;
      if(r)a.r=r;
      a._d=date;
    }
    return a.n;
  }

  if(ALS)readAllies(sheet(EXPORT.allies));            // fiches d'abord : « Historique » s'y rattache
  if(has(EXPORT.clans))readClans(sheet(EXPORT.clans));
  if(HIST){
    readHistory(sheet(EXPORT.hist));
  }else{
    // 6a. Gdo 15/10 → 07/11 (tableau principal ; bloc ARCHIVES seulement pour les joueurs absents du tableau principal)
    const s5=sheet(LEGACY.gdo);
    if(s5){
      const GDATES=['2026-10-15','2026-10-17','2026-10-22','2026-10-24','2026-10-29','2026-10-31','2026-11-05','2026-11-07'];
      const mainRows=[],archRows=[];
      let zone='main';
      for(let r=4;r<=maxRow(s5);r++){
        const a=val(s5,r,'A');
        if(a.startsWith('ARCHIVES')){zone='arch';continue}
        if(a.startsWith('Total présents'))break;
        if(!a||a.startsWith('Équipe'))continue;
        (zone==='main'?mainRows:archRows).push(r);
      }
      const gmain=new Set();
      const gdoRow=(r,dates,src)=>{
        const a=val(s5,r,'A');
        const cells=dates.map((d,i)=>[i,val(s5,r,2+i)]);
        if(!cells.some(x=>x[1]))return null;
        const n=get(a,true,src);
        for(const [i,v] of cells){
          if(v==='present')put(ATT,ev('g',dates[i],'GdO'),n,'oui',src);
          else if(v==='absent')put(ATT,ev('g',dates[i],'GdO'),n,'non',src);
          else if(v)note('drop',`Gdo ${colLetter(2+i)}${r} « ${v} » : valeur non reconnue`);
        }
        return n;
      };
      for(const r of mainRows){
        const n=gdoRow(r,GDATES,'Gdo');
        if(n)gmain.add(n);
        else if(val(s5,r,'A'))get(val(s5,r,'A'),false);
      }
      let usedArch=0;
      for(const r of archRows){
        const a=val(s5,r,'A');
        if(!a)continue;
        const n0=find(a);
        if(n0&&gmain.has(n0))continue;
        if(gdoRow(r,GDATES.slice(0,7),'Gdo bloc ARCHIVES'))usedArch++;
      }
      note('drop','Gdo C210 : « absent » sans pseudo sur la ligne, ignoré');
      note('assume',`Gdo : tableau principal (8 dates du 15/10 au 07/11) ; bloc « ARCHIVES » (7 colonnes = 15/10 … 05/11, motif identique au tableau principal) repris pour ${usedArch} joueurs absents du tableau principal ; liste brute sous « Total présents » ignorée (colonnes sans en-tête) ; « Feuille 40 » (copie) ignorée`);
    }

    // 6b. 04052026 / 22062026 : réponses et présences ; 2007 : réponses GdO 23/25 juillet
    const ANS_G={jeudisamedi:[0,1],jeudi:[0],samedi:[1]};
    const mapAns=v=>{
      const k=bnorm(v);
      if(k==='participation'||k==='oui')return 'oui';
      if(k==='peutetre')return 'pas_sur';
      if(k==='absent'||k==='absente'||k==='non')return 'non';
      return null;
    };
    const unk=new Map();
    const bump=k=>unk.set(k,(unk.get(k)||0)+1);
    const sheetRV=(ws,label)=>{
      if(!ws)return;
      const vdates=new Set();
      const acols=[],pcols=[];
      for(let c=1;c<=maxCol(ws);c++){
        const h=val(ws,1,c);
        const hb=bnorm(h);
        const ds=[...h.matchAll(/(\d{1,2})\/(\d{1,2})/g)].map(m=>`${pad4(Y)}-${pad2(+m[2])}-${pad2(+m[1])}`);
        if(!ds.length)continue;
        if(hb.startsWith('veillee')){acols.push([c,'v',ds]);ds.forEach(d=>vdates.add(d))}
        else if(hb.startsWith('gdo')&&ds.length===2)acols.push([c,'g',ds]);
        else if(hb.startsWith('presence'))pcols.push([c,ds[0]]);
      }
      for(let r=2;r<=maxRow(ws);r++){
        const nm=val(ws,r,'D');
        if(!nm||nm==='Nom')continue;
        for(const [c,t,ds] of acols){
          const v=val(ws,r,c);
          if(!v||v==='-'||bnorm(v).startsWith('renfort'))continue;
          const kb=bnorm(v);
          if(t==='g'&&hasOwn(ANS_G,kb)){
            for(const i of ANS_G[kb])put(ANS,ev('g',ds[i],'GdO'),nm,'oui',label);
            continue;
          }
          const a=mapAns(v);
          if(!a){bump(`${label} « ${v} »`);continue}
          for(const d of (t==='g'?ds:ds.slice(0,1)))put(ANS,ev(t==='g'?'g':'r',d,t==='g'?'GdO':'Veillée'),nm,a,label);
        }
        for(const [c,d] of pcols){
          const v=val(ws,r,c);
          if(!v)continue;
          const k=vdates.has(d)?'r':'g';
          if(v==='Oui')put(ATT,ev(k,d,k==='r'?'Veillée':'GdO'),nm,'oui',label);
          else if(v==='Non')put(ATT,ev(k,d,k==='r'?'Veillée':'GdO'),nm,'non',label);
          else bump(`${label} présence « ${v} »`);
        }
      }
    };
    sheetRV(sheet(LEGACY.r0405),'04052026');
    sheetRV(sheet(LEGACY.r2206),'22062026');
    if(!s18)s18=sheet(LEGACY.r2007);
    for(let r=2;r<=maxRow(s18);r++){
      const nm=val(s18,r,'D'),v=val(s18,r,'P');
      if(nm&&v){
        const kb=bnorm(v);
        if(hasOwn(ANS_G,kb)){for(const i of ANS_G[kb])put(ANS,ev('g',['2026-07-23','2026-07-25'][i],'GdO'),nm,'oui','2007')}
        else bump(`2007 GDO 23/25 « ${v} »`);
      }
      for(let c=colNum('Q');c<=colNum('U');c++)if(val(s18,r,c))bump('2007 colonnes « GDO 30/04 et 02/05 » (en-tête recopié)');
    }
    for(const [k,v] of unk)note('drop',`${k} : ${v} case(s) ignorée(s)`);

    // 6c. Guerre des tours 19/09 : deux tours → deux clés
    const s19=sheet(LEGACY.tours);
    let tour=0;
    for(let r=1;r<=maxRow(s19);r++){
      const a=val(s19,r,'A'),b=val(s19,r,'B');
      if(a.toUpperCase().startsWith('TOUR')){tour++;note('assume',`Guerre des tours 19/09 : ${a} = clé a-tw-2026-09-19-${tour}`);continue}
      if(a&&b==='Présent')put(ATT,ev('tw','2026-09-19','Guerre des tours',tour),a,'oui','Tours 19/09');
      else if(a&&b)note('drop',`Tours 19/09 « ${a} » : statut « ${b} » non reconnu`);
    }

    // 6d. Rites 04/10 et 11/10 : feuilles Reapers (présence)
    const ATT_R={present:'oui',pe:'pe',absent:'non'};
    for(const [nmS,date] of [[LEGACY.rite0410,'2026-10-04'],[LEGACY.rite1110,'2026-10-11']]){
      const ws=sheet(nmS);if(!ws)continue;
      const key=ev('r',date,'Rite');
      for(let r=2;r<=maxRow(ws);r++){
        const nm=val(ws,r,'B'),v=val(ws,r,'E');
        if(!nm)continue;
        const k=hasOwn(ATT_R,bnorm(v))?ATT_R[bnorm(v)]:null;
        if(k)put(ATT,key,nm,k,`Rite ${date}`);
        else if(v&&v!=='NR')note('drop',`Rite ${date} « ${nm} » : présence « ${v} » non reconnue`);
        const n=find(nm);
        if(n){if(!CLASS_OF.has(n))CLASS_OF.set(n,new Map());CLASS_OF.get(n).set(date,[cls(val(ws,r,'C')),reso(val(ws,r,'D'))])}
      }
      let nr=0;
      for(let r=2;r<=maxRow(ws);r++)if(val(ws,r,'B')&&(val(ws,r,'E')==='NR'||val(ws,r,'E')===''))nr++;
      note('assume',`Rite ${date} : ${nr} joueurs « NR » ou case vide ignorés ; la colonne « Réponse / remarque » ne contient que des remarques libres, donc aucune réponse (ans) importée pour les Rites`);
    }
  }

  // Joueurs alliés : feuilles 21/23 (G, O) + tableau Obsidia des feuilles 22/24 (classeur d'origine), ou feuille « Alliés » de l'export
  if(!ALS){
    const CL={G:'Les Gaulois',O:'Obsidia'};
    for(const [nmS,date,num] of [[LEGACY.pr0410,'2026-10-04',21],[LEGACY.gr1110,'2026-10-11',23]]){
      const ws=sheet(nmS);if(!ws)continue;
      const key=`a-r-${date}`;
      for(let r=2;r<=maxRow(ws);r++){
        const code=val(ws,r,'B'),nm=val(ws,r,'C'),f=val(ws,r,'F');
        if(code==='ET'||code==='Clan'||!nm)continue;
        if(!hasOwn(CL,code)){note('drop',`Feuille ${num} ligne ${r} : code clan « ${code} » inconnu (${nm})`);continue}
        const n=ally(CL[code],nm,cls(val(ws,r,'D')),reso(val(ws,r,'E')),date);
        const fb=bnorm(f);
        if(HIST)continue;            // présences alliées : « Historique » fait foi
        if(fb==='present'||fb==='pe'){
          ev('r',date,'Rite');
          ALLY.set(K2(key,CL[code],bnorm(n)),{key,clan:CL[code],n,v:fb==='pe'?'pe':'oui'});
          if(fb==='pe')note('assume',`Allié ${n} (${CL[code]}) noté « PE » au Rite ${date} : repris en « pe » (présent excusé)`);
        }else if(f)note('drop',`Feuille ${num} « ${nm} » : présence « ${f} » non reconnue`);
      }
    }
    for(const [nmS,date] of [[LEGACY.rite0410,'2026-10-04'],[LEGACY.rite1110,'2026-10-11']]){
      const ws=sheet(nmS);if(!ws)continue;
      for(let r=2;r<=maxRow(ws);r++){
        const nm=val(ws,r,'J');
        if(nm&&nm!=='Joueur Obsidia')ally('Obsidia',nm,cls(val(ws,r,'K')),reso(val(ws,r,'L')),date);
      }
    }
  }

  if(!V2){
    // ---------------------------------------------------------------- 7. Sortie : anciens membres, dates d'entrée et de sortie
    const s14=sheet(LEGACY.sortie);
    if(s14){
      const SKIP_SORTIE=new Map([
        ['Cestmaurice','ancien pseudo de Vané'],['Trollolric','ancien pseudo de Landric'],['Gargam85','reroll de Gargoul'],
        ['Gargatruc','reroll de Gargoul'],['3leopâle','reroll de 3leo'],['LombricusDorius','reroll de Landric (fusions bloc 1)'],
        ['Lombricusdorius','reroll de Landric (fusions bloc 1)'],['iviss','reroll de Landric (fusions bloc 1)'],
        ['DamsIGod','probablement DamIsGod (actif), voir uncertain'],['yunnaxcachecache','compte lié à Mayorah (noté entre parenthèses)'],
        ['rebel','reroll de Flower (colonne reroll)'],['RebelDeath','colonne reroll'],['xMUAMMAx','colonne reroll, sans autre donnée'],
        ['Pfou','reroll de pfolle']].map(([x,why])=>[bnorm(x),why]));
      const BLOCKS=[   // [première ligne, dernière ligne, [[col nom, col entrée, col sortie]]]
        [2,82,[['A','B','C'],['D','E','F'],['G','H','I']]],
        [89,96,[['C','E','F']]],[97,112,[['C','E',null]]],[113,124,[['C','E','F']]],
        [125,157,[['C','D','E']]],[158,174,[['C','F','G']]],[175,193,[['C','E','F']]],
        [194,204,[['D','F',null]]],[208,212,[['D','F',null]]],[216,216,[['A',null,null]]]];
      const FIX_ROWS=new Set([117,118,119,120,121,122,123,124,133,147]);   // 2026-12 → 2025-12 (suite décroissante 113-124, recoupements 133 et 147)
      for(const [r0,r1,groups] of BLOCKS){
        for(let r=r0;r<=r1;r++){
          for(const [cn,ce,cx] of groups){
            const nm=cleanName(val(s14,r,cn).split('(')[0]);
            if(!nm)continue;
            if(SKIP_SORTIE.has(bnorm(nm))){note('sortie',`Ignoré « ${nm} » : ${SKIP_SORTIE.get(bnorm(nm))}`);continue}
            const c0=find(nm);
            if(c0&&P.get(c0).active){note('sortie',`Ignoré « ${nm} » (ligne ${r}) : membre actif aujourd'hui (${c0})`);continue}
            const n=get(nm,true,'Sortie');
            if(!n)continue;
            SORTIE_SEEN.add(n);
            for(const [kind,cc] of [['since',ce],['x',cx]]){
              if(!cc)continue;
              let d=iso(raw(s14,r,cc));
              if(!d)continue;
              if(d>BUILT){
                if(FIX_ROWS.has(r)&&d.startsWith('2026-12')){
                  const nd='2025'+d.slice(4);
                  note('sortie',`Date corrigée ${d} -> ${nd} (${n}, ${kind==='since'?'entrée':'sortie'}, ligne ${r})`);d=nd;
                }else{note('sortie',`Date impossible supprimée ${d} (${n}, ${kind==='since'?'entrée':'sortie'}, ligne ${r})`);continue}
              }
              if(d<'2022-06-01'){note('sortie',`Date impossible supprimée ${d} (${n}, ligne ${r} : antérieure au jeu)`);continue}
              if(!SORT.has(n))SORT.set(n,{since:[],x:[]});
              SORT.get(n)[kind].push(d);
            }
          }
        }
      }
      note('sortie','Ligne 205 (Flower / RebelDeath, date en colonne D) ignorée : disposition ambiguë ; ligne 31 colonnes M-N (LOG) ignorées');
    }

    // ---------------------------------------------------------------- 8. since / x
    const lastAct=new Map();   // nom → dernière date d'activité d'archive
    for(const store of [ATT,ANS])for(const a of store.values()){const d=EV.get(a.key).date;if(!lastAct.has(a.n)||d>lastAct.get(a.n))lastAct.set(a.n,d)}
    for(const [n,p] of P){
      const cand=SINCE.get(n)||new Map();
      const vals=[...new Set(cand.values())].sort(cmp);
      if(vals.length>1)note('assume',`Dates d'entrée différentes pour ${n} : ${[...cand].map(([k,v])=>`${k}=${v}`).join(', ')} ; la plus récente gardée`);
      const sAll=(SORT.has(n)?vals.concat(SORT.get(n).since):vals).filter(d=>d<=BUILT);
      if(sAll.length)p.since=maxStr(sAll);
      if(!p.active&&SORT.has(n)&&SORT.get(n).x.length){
        const x=maxStr(SORT.get(n).x);
        const last=maxStr([lastAct.get(n)||''].concat(p.omh.map(h=>h.d)));
        if(last&&x<last)note('sortie',`Sortie ${x} antérieure à une activité du ${last} pour ${n} (retour puis nouveau départ) : date de sortie supprimée`);
        else if(p.since&&x<p.since)note('sortie',`Sortie ${x} antérieure à la dernière entrée ${p.since} pour ${n} : date de sortie supprimée (retour puis nouveau départ)`);
        else p.x=x;
      }
      if(p.since&&p.since<'2024-06-01')note('assume',`Date d'entrée ancienne gardée pour ${n} : ${p.since}`);
    }

    // classe / réso des anciens membres : feuille Rite la plus récente
    for(const [n,p] of P){
      if(p.active||!CLASS_OF.has(n))continue;
      for(const d of [...CLASS_OF.get(n).keys()].sort(cmp).reverse()){
        const [c,r]=CLASS_OF.get(n).get(d);
        if(c&&!p.c)p.c=c;
        if(r&&!p.r)p.r=r;
      }
    }
    for(const n of ROSTER){
      const p=P.get(n);
      if(!p.c&&CLASS_OF.has(n)){
        for(const d of [...CLASS_OF.get(n).keys()].sort(cmp).reverse()){
          const c=CLASS_OF.get(n).get(d)[0];
          if(c){p.c=c;note('assume',`Classe de ${n} prise du Rite ${d} (absente de GDO NovDec)`);break}
        }
      }
    }
  }

  // ---------------------------------------------------------------- 9. Brouillon « 2M proposition de modification »
  const MOVES=new Map();
  const s10=has(EXPORT.draft)?null:sheet(LEGACY.draft);
  if(has(EXPORT.draft)){
    // feuille « Brouillon » de l'export : Pseudo · Équipe actuelle · Équipe proposée (« Sans équipe » = retirer de l'équipe)
    const ws=sheet(EXPORT.draft),h=headers(ws);
    const cn=pick(h,['pseudo','joueur'],1),ct=pick(h,['equipeproposee','proposee','team'],3);
    for(let r=2;r<=maxRow(ws);r++){
      const nm=val(ws,r,cn);
      if(!nm)continue;
      const n=find(nm);
      if(!n||!P.get(n).active){note('draft',`Brouillon : « ${nm} » (ligne ${r}) non rapproché d'un membre actif, ignoré`);continue}
      const traw=val(ws,r,ct).replace(/\s+/g,'');
      const t=bnorm(traw)==='sansequipe'||traw==='-'?'':traw;
      if(t&&!/^\d\.\d$/.test(t)){note('draft',`Brouillon : équipe « ${traw} » illisible pour ${n}`);continue}
      if(!traw){note('draft',`Brouillon : équipe proposée vide pour ${n}, ignorée`);continue}
      if(t!==P.get(n).team)MOVES.set(n,{n,team:t});
    }
    skip(LEGACY.draft,'« Brouillon » prioritaire');
    note('draft',`${MOVES.size} mouvements lus dans « Brouillon »`);
  }
  if(s10){
    for(const c0 of ['H','L','P','T']){
      const c=colNum(c0);
      for(let r=2;r<=maxRow(s10);r++){
        let nm=val(s10,r,c),t=val(s10,r,c+3);
        if(!nm||nm==='Joueur')continue;
        nm=nm.replace(/\s+[A-Za-z]{1,2}\/\s*[\d,.]+\s*k?$/,'');   // « Floriane39 N/2,8 k »
        const n=find(nm);
        if(!n||!P.get(n).active){note('draft',`Brouillon : « ${nm} » (${c0}${r}) non rapproché d'un membre actif, ignoré`);continue}
        t=t.replace(/\s+/g,'');
        if(!/^\d\.\d$/.test(t)){note('draft',`Brouillon : équipe « ${t} » illisible pour ${n}`);continue}
        if(t!==P.get(n).team)MOVES.set(n,{n,team:t});
      }
    }
    note('draft',`${MOVES.size} mouvements (équipe proposée différente de l'équipe ${V2?'de « Membres V2 »':'GDO NovDec'})`);
  }

  // ---------------------------------------------------------------- 10. Assemblage
  const UNC=[];
  if(!V2)for(const [a,b,why] of UNCERTAIN)UNC.push({a:find(a)||a,b:find(b)||b,why});
  const inStore=new Set();
  for(const store of [ATT,ANS])for(const a of store.values())inStore.add(a.n);
  const members=[];
  for(const [n,p] of P){
    if(!p.active&&!KEEP.has(n)&&!(p.since||p.x||p.omh.length||p.tdg||inStore.has(n)||SORTIE_SEEN.has(n)))continue;
    if(!V2){
      const base=new Set([er2norm(n)]);
      const aka=[];
      for(const v of [...(MERGES.get(n)||[])].sort(cmp)){
        const e=er2norm(v);
        if(e&&!base.has(e)){base.add(e);aka.push(v)}
      }
      p.aka=aka;
    }
    p.omh=p.omh.slice().sort((x,y)=>cmp(x.d,y.d)).slice(-60);
    members.push(p);
  }

  const pack={
    format:'er2-workbook-1',
    source:String(opts.source||'Eternal Reapers.xlsx'),
    built:BUILT,
    members,
    uncertain:UNC,
    presence:PRES,
    archive:{events:[...EV.values()].sort((a,b)=>cmp(a.key,b.key)),att:[...ATT.values()],ans:[...ANS.values()],ally:[...ALLY.values()]},
    allies:[...AL.values()].map(a=>({clan:a.clan,n:a.n,c:a.c,r:a.r})),
    allianceClans:clansList,
    draft:{name:'Proposition 2M',moves:[...MOVES.values()]}
  };
  for(const a of pack.allies)if(!pack.allianceClans.includes(a.clan)){
    pack.allianceClans.push(a.clan);note('assume',`Clan allié « ${a.clan} » ajouté à la liste (joueur ${a.n})`);
  }
  if(!has(EXPORT.clans))note('assume','Feuille 17 : « Les aventurier sucrés » corrigé en « Les aventuriers sucrés »');

  // ---------------------------------------------------------------- 11. Contrôle (mêmes règles que build_pack.py)
  const errors=check(pack,BUILT);

  // ---------------------------------------------------------------- 12. Rapport
  for(const s of sheets)if(s&&!used.has(s.name)&&!skipped.has(s.name))skipped.set(s.name,'non utilisée');
  const report=[];
  const w=l=>report.push(l);
  w(V2?'Classeur écrit par l\'export V2 : « Membres V2 » fait foi pour les membres.':'Classeur d\'origine : règles du paquet préparé (build_pack.py).');
  w('Feuilles lues : '+(used.size?[...used].map(n=>`« ${n} »`).join(', '):'aucune'));
  if(skipped.size)w('Feuilles ignorées : '+[...skipped].map(([n,why])=>`« ${n} » (${why})`).join(', '));
  const act=members.filter(m=>m.active),ina=members.filter(m=>!m.active);
  w(`Membres : ${members.length} (${act.length} actifs, ${ina.length} anciens dont ${ina.filter(m=>m.x).length} avec date de sortie)`);
  w(`Présences V2 (≥ 26/11) : ${PRES.length}`);
  w(`Archive : ${EV.size} événements, ${ATT.size} présences, ${ANS.size} réponses, ${ALLY.size} présences d'alliés`);
  w(`Joueurs alliés : ${AL.size} · clans alliés : ${pack.allianceClans.length} · mouvements de brouillon : ${MOVES.size}`);
  if(UNC.length)w(`Rapprochements douteux (jamais appliqués) : ${UNC.length}`);
  for(const u of UNC)w(`Douteux : ${u.a} / ${u.b} : ${u.why}`);
  w(errors.length?`Contrôle : ${errors.length} erreur(s)`:'Contrôle : aucune erreur');
  for(const e of errors.slice(0,40))w('Erreur : '+e);
  const SECT=[['roster','Membres'],['assume','Hypothèse'],['main','Compte principal'],['sortie','Sortie'],['draft',''],['drop','Écarté']];
  for(const [k,title] of SECT)for(const s of (R.get(k)||[]))w(title?`${title} : ${s}`:s);
  const created=R.get('_created')||[];
  if(created.length)w(`Anciens membres créés (${created.length}) : `+created.join(', '));
  return {pack,report,errors};

  // ---------------------------------------------------------------- lecteurs des feuilles de l'export
  /** En-têtes de la ligne 1 → {clé normalisée: colonne}. */
  function headers(ws){
    const h={};
    for(let c=1;c<=maxCol(ws);c++){const k=bnorm(val(ws,1,c));if(k&&!hasOwn(h,k))h[k]=c}
    return h;
  }
  function pick(h,names,fallback){for(const n of names)if(hasOwn(h,n))return h[n];return fallback}

  function readMembersV2(ws){
    const h=headers(ws);
    const C={n:pick(h,['pseudo','joueur','nom'],1),aka:pick(h,['alias','aka'],2),a:pick(h,['actif','statut'],3),team:pick(h,['equipe','team'],4),
      c:pick(h,['classe'],5),r:pick(h,['reso','resonance'],6),since:pick(h,['entree','datedentree'],7),x:pick(h,['sortie','datedesortie'],8),
      om:pick(h,['rangombre','rang'],9),omp:pick(h,['points','pointsdombre','pointsombre'],10),tdg:pick(h,['tdg'],11),
      lc:pick(h,['pretclan','pret'],12),lf:pick(h,['pretdu'],13),lt:pick(h,['pretau'],14),flag:pick(h,['repere','avis'],15),
      main:pick(h,['compteprincipal','principal','main'],16),onote:pick(h,['noteofficiers','note'],17)};
    const mains=[];
    let notes=0;
    for(let r=2;r<=maxRow(ws);r++){
      let n=val(ws,r,C.n);
      if(!n)continue;
      if([...n].length>40){note('drop',`Membres V2 ligne ${r} : pseudo « ${n} » trop long (40 caractères au plus), ignoré`);continue}
      if(!er2norm(n)){note('drop',`Membres V2 ligne ${r} : pseudo « ${n} » illisible, ignoré`);continue}
      const dup=IDX.get(er2norm(n));
      if(dup){note('drop',`Membres V2 ligne ${r} : « ${n} » est déjà « ${dup} », ligne ignorée`);continue}
      const ab=bnorm(val(ws,r,C.a));
      const x=isoAny(raw(ws,r,C.x));
      const active=ab?['oui','1','true','vrai','x','actif','active','yes'].includes(ab):!x;
      const p={n,aka:[],active,team:'',c:'',r:'',since:'',x:'',om:0,omp:null,omh:[],tdg:'',loan:null,oflag:'',main:''};
      P.set(n,p);KEEP.add(n);
      IDX.set(er2norm(n),n);
      for(const k of keysOf(n))if(!IDX.has(k))IDX.set(k,n);
      // alias : séparés par virgule, point-virgule, barre ou retour à la ligne ; jamais le pseudo d'un autre membre
      for(const a of val(ws,r,C.aka).split(/[,;|\n]+/).map(s=>s.trim()).filter(Boolean)){
        const e=er2norm(a);
        if(!e||e===er2norm(n)||p.aka.some(x=>er2norm(x)===e))continue;
        if(IDX.has(e)&&IDX.get(e)!==n){note('drop',`Membres V2 : alias « ${a} » de ${n} déjà porté par ${IDX.get(e)}, ignoré`);continue}
        if([...a].length>40)continue;
        p.aka.push(a);IDX.set(e,n);
        for(const k of keysOf(a))if(!IDX.has(k))IDX.set(k,n);
      }
      const t=val(ws,r,C.team).replace(/\s+/g,'');
      if(t&&active){if(/^\d\.\d$/.test(t))p.team=t;else note('drop',`Membres V2 : équipe « ${t} » illisible pour ${n}`)}
      const craw=val(ws,r,C.c);
      p.c=CLASSES.includes(craw)&&craw?craw:cls(craw);
      if(craw&&!p.c)note('assume',`Classe inconnue « ${craw} » pour ${n}`);
      p.r=reso(val(ws,r,C.r));
      const since=isoAny(raw(ws,r,C.since));
      if(since&&validDate(since)&&since<=BUILT)p.since=since;
      if(x&&validDate(x)&&x<=BUILT&&!active&&!(p.since&&x<p.since))p.x=x;
      const omRaw=raw(ws,r,C.om);
      let om=typeof omRaw==='number'?Math.trunc(omRaw):rank(val(ws,r,C.om).replace(/\s*\(.*\)\s*$/,''));
      if(!om&&/^\d+$/.test(val(ws,r,C.om)))om=+val(ws,r,C.om);
      if(om>=1&&om<=32)p.om=om;else if(val(ws,r,C.om))note('drop',`Membres V2 : rang Ombre « ${val(ws,r,C.om)} » illisible pour ${n}`);
      const pts=pyInt(raw(ws,r,C.omp));
      if(pts!==null&&pts>=0&&pts<=99999)p.omp=pts;
      p.tdg=[...val(ws,r,C.tdg)].slice(0,40).join('');
      const lc=[...val(ws,r,C.lc)].slice(0,40).join('');
      if(lc){
        const lf=isoAny(raw(ws,r,C.lf)),lt=isoAny(raw(ws,r,C.lt));
        p.loan={clan:lc,from:validDate(lf)?lf:'',to:validDate(lt)?lt:''};
      }
      const fl=val(ws,r,C.flag);
      if(fl){if(active&&hasOwn(FLAG,bnorm(fl)))p.oflag=FLAG[bnorm(fl)];else note('drop',`Membres V2 : repère « ${fl} » non appliqué pour ${n}`)}
      const mn=val(ws,r,C.main);
      if(mn)mains.push([n,mn]);
      if(val(ws,r,C.onote))notes++;
    }
    for(const [n,mn] of mains){
      const m=IDX.get(er2norm(mn));
      if(m&&m!==n)P.get(n).main=m;else note('main',`Lien non repris : ${n} -> ${mn} (compte principal inconnu)`);
    }
    note('roster',`${P.size} membres lus dans « Membres V2 »`);
    if(notes)note('assume',`${notes} note(s) d'officiers non reprises : le paquet ne transporte aucune remarque libre`);
    for(const nm of [LEGACY.s1,LEGACY.r2007,LEGACY.r2206,LEGACY.r0405,LEGACY.r1622,LEGACY.fusions,LEGACY.sortie,'Liste joueur + reso'])
      skip(nm,'« Membres V2 » prioritaire');
  }

  function readHistory(ws){
    const h=headers(ws);
    const C={key:pick(h,['cle','key'],1),date:pick(h,['date'],2),type:pick(h,['type'],3),label:pick(h,['libelle','label'],4),
      n:pick(h,['pseudo','joueur'],5),att:pick(h,['presence'],6),ans:pick(h,['reponse'],7),clan:pick(h,['clanallie','clanallies','clan'],0)};
    const TYPE={g:'g',gdo:'g',r:'r',rite:'r',veillee:'r',tw:'tw',guerredestours:'tw',tours:'tw'};
    const LABEL={g:'GdO',r:'Veillée',tw:'Guerre des tours'};
    const LABELS={gdo:'GdO',veillee:'Veillée',rite:'Rite',guerredestours:'Guerre des tours'};
    const ATTV={oui:'oui',present:'oui',presente:'oui',non:'non',absent:'non',absente:'non',pe:'pe',presentexcuse:'pe',excuse:'pe'};
    const ANSV={oui:'oui',participation:'oui',non:'non',absent:'non',absente:'non',passur:'pas_sur',peutetre:'pas_sur'};
    let bad=0,v2rows=0;
    for(let r=2;r<=maxRow(ws);r++){
      const rk=val(ws,r,C.key);
      let date=isoAny(raw(ws,r,C.date));
      const tb=bnorm(val(ws,r,C.type)),lb=bnorm(val(ws,r,C.label));
      let type=TYPE[tb]||TYPE[lb]||'';
      const km=/^a-(g|r|tw)-(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/.exec(rk);
      if(km){if(!type)type=km[1];if(!date)date=km[2]}
      if(!date&&!rk&&!val(ws,r,C.n))continue;
      if(!type||!validDate(date)){bad++;continue}
      const label=LABELS[lb]&&(type!=='g'||lb==='gdo')?LABELS[lb]:LABEL[type];
      const nm=val(ws,r,C.n),clan=C.clan?val(ws,r,C.clan):'';
      const av=ATTV[bnorm(val(ws,r,C.att))]||'',sv=ANSV[bnorm(val(ws,r,C.ans))]||'';
      if(val(ws,r,C.att)&&!av)bad++;
      if(val(ws,r,C.ans)&&!sv)bad++;
      if(date>=WAR_START){
        // événement V2 : présence seulement (k = p pour une GdO, v pour une Veillée / un Rite), jamais d'absence supposée
        if(!nm||clan||!av||av==='pe'||date>BUILT)continue;
        const n=find(nm);
        if(!n){note('drop',`Historique ligne ${r} « ${nm} » : membre inconnu`);continue}
        PRES.push({date,k:type==='g'?'p':'v',n,v:av,t:P.get(n).team});v2rows++;
        continue;
      }
      const key=km&&km[1]===type&&km[2]===date?rk:`a-${type}-${date}`;
      if(!EV.has(key))EV.set(key,{key,date,type,label});
      if(!nm)continue;
      if(clan){
        if(av==='oui'||av==='pe'){
          const n=allyExact(clan,nm);
          ALLY.set(K2(key,clan,bnorm(n)),{key,clan,n,v:av});
        }
        continue;
      }
      if(av)put(ATT,key,nm,av,'Historique');
      if(sv)put(ANS,key,nm,sv,'Historique');
    }
    if(bad)note('drop',`Historique : ${bad} case(s) ou ligne(s) illisible(s) ignorée(s)`);
    if(v2rows)note('assume',`Historique : ${v2rows} présence(s) d'événements V2 (≥ 26/11) reprises comme présences`);
    for(const nm of [LEGACY.gdo,LEGACY.r0405,LEGACY.r2206,LEGACY.r2007,LEGACY.tours,LEGACY.rite0410,LEGACY.rite1110,'Feuille 40'])
      skip(nm,'« Historique » prioritaire');
  }

  /** Fiche d'allié au pseudo exact (feuilles de l'export : pas de nom entre parenthèses à interpréter). */
  function allyExact(clan,nm){
    const k=K2(clan,bnorm(nm));
    if(!AL.has(k))AL.set(k,{clan,n:nm,c:'',r:'',_d:''});
    return AL.get(k).n;
  }

  function readClans(ws){
    const out=[],seenC=new Set();
    for(let r=1;r<=maxRow(ws);r++){
      const c=[...val(ws,r,1)].slice(0,40).join('');
      if(!c||(r===1&&['clan','clans','clansallies','nom'].includes(bnorm(c))))continue;
      if(!er2norm(c)||seenC.has(er2norm(c)))continue;
      seenC.add(er2norm(c));out.push(c);
    }
    if(out.length)clansList=out;
    note('assume',`${out.length} clan(s) allié(s) lus dans « Clans alliés »`);
  }

  function readAllies(ws){
    const h=headers(ws);
    const C={clan:pick(h,['clan'],1),n:pick(h,['pseudo','joueur'],2),c:pick(h,['classe'],3),r:pick(h,['reso','resonance'],4)};
    let notes=0;
    for(let r=2;r<=maxRow(ws);r++){
      const clan=[...val(ws,r,C.clan)].slice(0,40).join(''),nm=val(ws,r,C.n);
      if(!clan||!nm)continue;
      if([...nm].length>40){note('drop',`Alliés ligne ${r} : pseudo « ${nm} » trop long, ignoré`);continue}
      const k=K2(clan,bnorm(nm));
      if(AL.has(k)||!bnorm(nm))continue;
      const craw=val(ws,r,C.c);
      AL.set(k,{clan,n:nm,c:CLASSES.includes(craw)&&craw?craw:cls(craw),r:reso(val(ws,r,C.r)),_d:''});
      if(hasOwn(h,'note')&&val(ws,r,h.note))notes++;
    }
    if(notes)note('assume',`Alliés : ${notes} note(s) non reprises (le paquet ne transporte aucune remarque libre)`);
    for(const nm of [LEGACY.pr0410,LEGACY.gr1110])skip(nm,'« Alliés » prioritaire');
  }
}

/** Contrôle du paquet (copie des règles de build_pack.py) → liste d'erreurs en français. */
function check(pack,BUILT){
  const ERR=[];
  const chk=(c,m)=>{if(!c)ERR.push(m)};
  const KEYS='n,aka,active,team,c,r,since,x,om,omp,omh,tdg,loan,oflag,main';
  const names=new Set(pack.members.map(m=>m.n));
  const seen=new Map();
  const isInt=v=>Number.isInteger(v);
  for(const m of pack.members){
    chk(Object.keys(m).join(',')===KEYS,`clés membre ${m.n}`);
    chk(typeof m.n==='string'&&m.n.length>0&&[...m.n].length<=40,`pseudo ${m.n}`);
    chk(m.team===''||/^\d\.\d$/.test(m.team),`équipe ${m.n}`);
    chk(CLASSES.includes(m.c),`classe ${m.n}`);
    chk(m.r.length<=12&&(m.r===''||/^\d+(,\d+)?$/.test(m.r)),`réso ${m.n} ${m.r}`);
    for(const f of ['since','x'])chk(m[f]===''||(validDate(m[f])&&m[f]<=BUILT),`${f} ${m.n} ${m[f]}`);
    chk(!(m.since&&m.x)||m.x>=m.since,`x < since ${m.n}`);
    chk(isInt(m.om)&&m.om>=0&&m.om<=32,`om ${m.n}`);
    chk(m.omp===null||(isInt(m.omp)&&m.omp>=0&&m.omp<=99999),`omp ${m.n}`);
    chk(m.omh.length<=60,`omh trop long ${m.n}`);
    for(const h of m.omh)chk(validDate(h.d)&&h.d<=BUILT&&h.om>=0&&h.om<=32&&(h.omp===null||(h.omp>=0&&h.omp<=99999)),`omh ${m.n}`);
    chk([...m.tdg].length<=40,`tdg ${m.n}`);
    chk(m.loan===null||([...m.loan.clan].length<=40&&[m.loan.from,m.loan.to].every(v=>v===''||validDate(v))),`loan ${m.n}`);
    chk(['','surveiller','degager','virer'].includes(m.oflag),`oflag ${m.n}`);
    chk(m.main===''||names.has(m.main),`main ${m.n} -> ${m.main}`);
    chk(m.active||(m.team===''&&m.oflag===''),`inactif avec équipe/drapeau ${m.n}`);
    for(const v of [m.n].concat(m.aka)){
      const e=er2norm(v);
      chk(e!=='',`pseudo vide après er2_norm ${v}`);
      chk((seen.has(e)?seen.get(e):m.n)===m.n,`collision er2_norm « ${v} » : ${seen.get(e)} / ${m.n}`);
      seen.set(e,m.n);
    }
  }
  for(const p of pack.presence)
    chk(p.date>=WAR_START&&p.date<=BUILT&&(p.k==='p'||p.k==='v')&&(p.v==='oui'||p.v==='non')&&names.has(p.n),`présence ${p.date} ${p.n}`);
  const evk=new Set(pack.archive.events.map(e=>e.key));
  for(const e of pack.archive.events){
    chk(validDate(e.date)&&e.date<WAR_START,`date événement ${e.key}`);
    chk(['g','r','tw'].includes(e.type)&&['GdO','Veillée','Rite','Guerre des tours'].includes(e.label),`type événement ${e.key}`);
    chk(/^a-(g|r|tw)-\d{4}-\d{2}-\d{2}(-\d+)?$/.test(e.key)&&e.key.startsWith(`a-${e.type}-${e.date}`),`clé ${e.key}`);
  }
  for(const a of pack.archive.att)chk(evk.has(a.key)&&names.has(a.n)&&['oui','non','pe'].includes(a.v),`att ${a.key} ${a.n}`);
  for(const a of pack.archive.ans)chk(evk.has(a.key)&&names.has(a.n)&&['oui','non','pas_sur'].includes(a.v),`ans ${a.key} ${a.n}`);
  const allyk=new Set(pack.allies.map(a=>K2(a.clan,a.n)));
  for(const a of pack.archive.ally)chk(evk.has(a.key)&&allyk.has(K2(a.clan,a.n))&&(a.v==='oui'||a.v==='pe'),`ally ${a.key} ${a.n}`);
  for(const a of pack.allies)chk(pack.allianceClans.includes(a.clan)&&CLASSES.includes(a.c)&&[...a.n].length<=40,`allié ${a.clan} ${a.n}`);
  for(const mv of pack.draft.moves)chk(names.has(mv.n)&&/^(\d\.\d)?$/.test(mv.team),`brouillon ${mv.n}`);   // '' = sans équipe
  for(const u of pack.uncertain)chk(u.a&&u.b&&u.why,`uncertain ${u.a}`);
  return ERR;
}

const api={toPack,check,_:{txt,er2norm,bnorm,keysOf,rank,reso,cls,cleanName,RANK_NAMES}};
root.ER2XlsxImport=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
