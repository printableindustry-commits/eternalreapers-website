"""Statistiques : chaque calcul du site est refait ici, à part, puis comparé (Node.js nécessaire)."""
import copy,datetime as D,json,os,random,shutil,subprocess,sys
from commun import Bilan,clan
t=Bilan('Calculs')
node=shutil.which('node')
if not node: print('Calculs : NON VÉRIFIÉS (Node.js absent)'); raise SystemExit(0)
def lance(data,me):
    q=subprocess.run([node,os.path.join(os.path.dirname(os.path.abspath(__file__)),'calculs.js')],input=json.dumps(dict(data=data,me=me)).encode(),capture_output=True)
    if q.returncode: t('le script se lance',False,q.stderr.decode()[-900:]); raise SystemExit(t.fin())
    return json.loads(q.stdout)
pct=lambda a,b:int(a/b*100+.5) if b else None
AUJ=D.date(2027,2,13); iso=lambda k:(AUJ-D.timedelta(days=k)).isoformat(); DEBUT='2026-11-26'; D25='2026-12-24'   # un samedi

def prepare(graine):
    random.seed(graine); d=clan(); d['presence']={};d['avail']={};d['results']={};d['cancelled']=[];d['absences']={};random.seed(graine)
    jours=[iso(k) for k in range(-9,90)]; gdo=[j for j in jours if D.date.fromisoformat(j).weekday() in (3,5)]; rites=[j for j in jours if D.date.fromisoformat(j).weekday()==1]
    d['cancelled']=['g-'+random.choice(gdo),'r-'+random.choice(rites),'e2']; d['settings']['hiddenWeeks']=[]
    for i,m in d['members'].items():
        if random.random()<.06: m.update(a=0,lt=m['team'],team='')
        for j in gdo+rites:
            k='p' if j in gdo else 'v'; c={}
            if random.random()<.8: c={k:random.choices(['oui','non',''],[7,3,1])[0],'t':m['team'] if random.random()<.95 else random.choice(list(d['teams']))}
            # événements créés : une seule date chacun (e1 compte, e2 est annulé)
            for e,q in ((1,12),(2,14)):
                if j==min(gdo+rites,key=lambda x:abs((D.date.fromisoformat(x)-AUJ).days+q)) and random.random()<.5: c['e%d'%e]=random.choice(['oui','non'])
            if c: d['presence'].setdefault(i,{})[j]=c
            if random.random()<.6: d['avail'].setdefault(i,{})[j]={('g' if k=='p' else 'r'):random.choice(['oui','non','pas_sur']),'ts':random.randint(100,900)}
        if random.random()<.4:
            a=random.randint(-9,80); d['absences'][i]=[{'id':'a1','from':iso(a),'to':iso(a-random.randint(0,9)),'ts':random.randint(100,900)}]
    l=list(d['members'].values())
    for m in random.sample(l,6): m['main']=random.choice([x for x in l if x is not m and not x.get('main') and x['a']])['id']
    for j in gdo:
        if random.random()<.8: d['results'][j]={k:{'r':random.choice(['gagne','perdu'])} for k in (['B8','B4','B2','B1'] if j>=D25 else list(d['teams'])) if random.random()<.9}
    v=copy.deepcopy(d); v['members']=list(d['members'].values()); v['teams']=[{'t':k,**x} for k,x in d['teams'].items()]; v['battles']=[]; return d,v

def prevenu(d,i,j,k):
    c=d['avail'].get(i,{}).get(j,{}); s={'p':'g','v':'r'}.get(k,k); r=c.get(s,''); ts=c.get('ts',0)
    ab=max([a['ts'] for a in d['absences'].get(i,[]) if a['from']<=j<=a['to']],default=None)
    return r=='non' if ab is None or (r and ts>=ab) else True
def notes(d,k=None,de=DEBUT,a=AUJ.isoformat(),dates=None):
    for i,l in d['presence'].items():
        for j,c in l.items():
            if not max(de,DEBUT)<=j<=min(a,AUJ.isoformat()) or (dates is not None and j not in dates): continue
            for kk,v in c.items():
                if kk=='t' or v not in ('oui','non') or (k and kk!=k): continue
                ev={'p':'g-'+j,'v':'r-'+j}.get(kk,kk)
                if ev in d['cancelled']: continue
                yield i,j,ev,v,(v=='non' and prevenu(d,i,j,kk)),c.get('t','')
def total(l):
    l=list(l); o=sum(x[3]=='oui' for x in l); pr=sum(x[4] for x in l); np=len(l)-o-pr
    return dict(oui=o,non=len(l)-o,prev=pr,np=np,tot=len(l),rate=pct(o,len(l)),fiab=pct(o,o+np))
def par(l,k):
    g={}
    for x in l:
        if x[k]: g.setdefault(x[k],[]).append(x)
    return {a:total(b) for a,b in g.items()}

for graine in range(1,7):
    d,v=prepare(graine); me=dict(today=AUJ.isoformat(),warStart=DEBUT,gdo25=D25); r=lance(v,me); N=f'[{graine}] '
    M=d['members']; eq=lambda nom,a,b:t(N+nom,a==b,f'site {json.dumps(a)[:220]} / attendu {json.dumps(b)[:220]}')
    eq('présence GdO',r['clan'],total(notes(d,'p'))); eq('présence Rite',r['rite'],total(notes(d,'v')))
    eq('par joueur',r['joueurs'],par(notes(d,'p'),0))
    att={}
    for x in notes(d,'p'): att.setdefault(x[5] or M[x[0]]['team'] or M[x[0]].get('lt',''),[]).append(x)
    eq('par équipe',r['equipes'],{k:total(l) for k,l in att.items() if k})
    eq('écran Détail',{k:r['detail']['clan'][k] for k in ('oui','non','prev','np')},{k:total(notes(d,'p'))[k] for k in ('oui','non','prev','np')}); t(N+'Détail : le total est le nombre de notes',r['detail']['total']==r['clan']['tot'])
    # 8 semaines (lundi à dimanche), classement et comptes
    lundi=AUJ-D.timedelta(days=AUJ.weekday()); de=(lundi-D.timedelta(days=49)).isoformat(); l8=list(notes(d,None,de)); eq('8 semaines',r['stats']['avg'],total(l8))
    pj=par(l8,0); cl=r['stats']['players']; t(N+'classement : tous les actifs',{x[0] for x in cl}=={i for i,m in M.items() if m['a']})
    t(N+'classement : chiffres',all([a,b,c,e]==[pj.get(i,total([]))[k] for k in ('rate','fiab','oui','tot')] for i,a,b,c,e in cl))
    ass=[x[4]>=3 for x in cl]; t(N+'classement : moins de 3 notes à la fin',ass==sorted(ass,reverse=True)); tx=[x[1] for x in cl if x[4]>=3]; t(N+'classement : par taux',tx==sorted(tx,reverse=True))
    act={i for i,m in M.items() if m['a']}; cpt={}
    for i in act: cpt.setdefault(M[i]['main'] if M[i].get('main') in act else i,[]).append(i)
    ok=True
    for i,o,n,tau in r['stats']['accounts']:
        e={}
        for x in l8:
            if x[0] in cpt[i]: e.setdefault((x[1],x[2]),set()).add(x[3])
        w=[sum('oui' in s for s in e.values()),len(e)]; ok=ok and [o,n,tau]==w+[pct(*w)]
    t(N+'comptes : une présence par événement',ok and len(r['stats']['accounts'])==len(cpt))
    eq('Santé : 4 semaines',[r['sante']['cur']['rate'],r['sante']['prev']['rate']],[total(notes(d,None,iso(27)))['rate'],total(notes(d,None,iso(55),iso(28)))['rate']])
    # bilan
    joue=[j for j in (iso(k) for k in range(89,-1,-1)) if D.date.fromisoformat(j).weekday() in (3,5) and j>=DEBUT and 'g-'+j not in d['cancelled']]
    for k,dates,prev in (('last',joue[-1:],joue[-2:-1]),('4',[j for j in joue if j>=iso(27)],[j for j in joue if iso(55)<=j<=iso(28)]),('8',[j for j in joue if j>=iso(55)],[j for j in joue if iso(111)<=j<=iso(56)])):
        b=r['bilan'][k]; n='bilan '+k+' : '; eq(n+'dates',[b['dates'],b['prev']],[dates,prev]); g=total(notes(d,'p',dates=dates)); eq(n+'présence',b['gdo'],g)
        p=total(notes(d,'p',dates=prev))['rate'] if prev else None; eq(n+'évolution',b['delta'],None if p is None or g['rate'] is None else g['rate']-p)
        W=[[x['r'] for x in d['results'].get(j,{}).values()] for j in dates]; W=[(w.count('gagne'),w.count('perdu')) for w in W if w]
        eq(n+'victoires',b['wins'],dict(won=sum(a for a,_ in W),lost=sum(z for _,z in W),days=len(W),rate=int(sum(a/(a+z) for a,z in W)/len(W)*100+.5) if W else None))
        pp=par(notes(d,'p',dates=dates),0); mini=1 if k=='last' else 2
        eq(n+'à suivre',sorted(map(tuple,b['follow'])),sorted((i,x['np']) for i,x in pp.items() if x['np']>=mini and M[i]['a']))
        eq(n+'à féliciter',sorted(b['praise']),[] if k=='last' else sorted(i for i,x in pp.items() if x['rate']==100 and x['tot']>=max(3,-(-len(dates)//2)) and M[i]['a']))
        fait=att2=0; bon=True
        for T,o,tot,np,done,nb,won,lost in b['teams']:
            f=s=w=q=0
            for j in dates:
                no=sum((d['presence'].get(i,{}).get(j,{}).get('t') or m['team'] or m.get('lt',''))==T and d['presence'].get(i,{}).get(j,{}).get('p') in ('oui','non') for i,m in M.items())
                mi=sum(bool(m['a']) and m['team']==T and d['presence'].get(i,{}).get(j,{}).get('p') not in ('oui','non') for i,m in M.items())
                if no+mi: s+=1; f+=(not mi and no>0)
                x=d['results'].get(j,{}); x=(x.get(T) or x.get('B'+T[0]) or {}).get('r'); w+=x=='gagne'; q+=x=='perdu'
            fait+=f; att2+=s; bon=bon and [done,nb,won,lost]==[f,s,w,q]
        t(N+n+'tableaux et résultats par équipe',bon and b['sheets']==dict(done=fait,total=att2),b['sheets'])
        t(N+n+'texte à copier',len(b['text'])<=1990 and '@' not in b['text'].replace('@\u200b',''),len(b['text']))

# cas limites : clan vide, et pseudo qui tenterait une mention
d,v=prepare(1); vide=dict(v,presence={},avail={},results={},absences={},members=[],teams=[]); r=lance(vide,dict(today='2026-11-26',warStart=DEBUT,gdo25=D25))
t('clan vide',r['clan']['rate'] is None and r['bilan']['8']['sheets']=={'done':0,'total':0} and r['bilan']['last']['delta'] is None,r['bilan']['last'])
i=next(x for x in v['members'] if x['a'])['id']; [x for x in v['members'] if x['id']==i][0]['n']='@everyone **x**'; v['presence'][i]={j:{'p':'non','t':'8.1'} for j in [iso(0),iso(2),iso(7)]}; v['avail'][i]={}; v['absences'][i]=[]
r=lance(v,dict(today=AUJ.isoformat(),warStart=DEBUT,gdo25=D25)); t('pseudo piégé neutralisé','@everyone' not in r['bilan']['last']['text'] and 'everyone' in r['bilan']['last']['text'],r['bilan']['last']['text'][:300])
t('onglet Bilan présent','stats/bilan' in r['onglets'])
raise SystemExit(t.fin())
