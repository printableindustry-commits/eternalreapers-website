// Charge les calculs du site hors du navigateur : node calculs.js < {data, me} → résultats en JSON (voir test_calculs.py)
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const R=path.join(__dirname,'..'), src=f=>fs.readFileSync(path.join(R,f),'utf8');
const {data,me}=JSON.parse(fs.readFileSync(0,'utf8'));
const app=src('app.js'), pick=re=>{const m=app.match(re);if(!m)throw new Error('introuvable dans app.js : '+re);return m[0]};
const subs={}, c=vm.createContext({console,Intl,URL,window:{},document:{addEventListener(){}},ui:{fmtDay:d=>'Jour '+d}});
// Petites fonctions communes, prises telles quelles dans app.js
vm.runInContext(app.split('\n').slice(0,26).filter(l=>/^const (CLASSES|JOURS|MOIS|esc|norm|byName|ymd|parts|dayOf|fmt)=/.test(l)).join('\n')
  +'\nvar ER2={page:"officiers",hidden:new Set(),views:{register(){}}};\n'+pick(/^ER2\.slots=.*$/m)+'\nER2.slotKeys='+pick(/slotKeys:(.*),/).replace(/^slotKeys:|,$/g,'')+';\n'
  +pick(/^ER2\.round=[\s\S]*?^};$/m)+'\n'+pick(/^ER2\.ROUND=.*$/m)+'\n'+pick(/^ER2\.teamSize=.*$/m),c);
c.ER2.subs={register:(v,id,d)=>subs[v+'/'+id]=d};c.ER2.me=me;
for(const f of ['presence.js','stats.js','health.js','recap.js','bilan.js'])vm.runInContext(src(f),c,{filename:f});
const E=c.ER2,P=E.pres,out={onglets:Object.keys(subs)};
out.clan=P.tally(data,{k:'p'});out.rite=P.tally(data,{k:'v'});out.joueurs=P.group(data,{k:'p'},'id');out.equipes=P.group(data,{k:'p'},'t');
const all=[...new Set(Object.values(data.presence).flatMap(Object.keys))].sort();
out.detail=vm.runInContext('(d,l,k)=>presenceTally(d,l,k)',c)(data,vm.runInContext('(d,k)=>recordedDates(d,k)',c)(data,'p'),'p');
const st=E.statsCalc(data,me.today);out.stats={avg:st.avg,players:st.players.map(x=>[x.m.id,x.rate,x.fiab,x.oui,x.tot]),accounts:st.accounts.map(x=>[x.m.id,x.oui,x.tot,x.rate])};
out.sante=E.healthCalc(data,me.today).trend;
out.gdo=P.gdoDates(data,all[0],me.today);
out.bilan={};for(const k of ['last','4','8']){const b=E.bilanCalc(data,me.today,k);out.bilan[k]={dates:b.span.dates,prev:b.span.prev&&b.span.prev.dates,gdo:b.gdo,rite:b.rite,delta:b.delta,sheets:b.sheets,wins:b.wins,follow:b.follow.map(x=>[x.m.id,x.p.np]),praise:b.praise.map(x=>x.m.id),
  teams:b.teams.map(t=>[t.t,t.p.oui,t.p.tot,t.p.np,t.done,t.sheets.length,t.won,t.lost]),todoRes:b.todoRes,todoSheets:b.todoSheets,text:E.bilanText(b)}}
process.stdout.write(JSON.stringify(out));
