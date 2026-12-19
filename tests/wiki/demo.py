# Site de démonstration jetable (clan fictif) pour les captures du guide. Reste actif jusqu'à l'arrêt du processus.
import sys,json,time,random,datetime as D
import os
sys.path.insert(0,os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from commun import Site,jour
random.seed(5)
with Site() as s:
    d=s.lire('db'); au=D.date.today()
    js=[(au-D.timedelta(days=k)).isoformat() for k in range(1,29) if (au-D.timedelta(days=k)).weekday() in (3,5)]
    js=[j for j in js if j>='2026-11-26']
    for i,m in d['members'].items():
        if not m['team']: continue
        q=random.choice([1,1,.95,.85,.6])
        for j in js:
            if j==js[0] and m['team'] in ('2.3','1.2'): continue
            if j==js[0] and m['team']=='4.1' and random.random()<.5: continue
            d['presence'].setdefault(i,{})[j]={'p':'oui' if random.random()<q else 'non','t':m['team']}
            if d['presence'][i][j]['p']=='non' and random.random()<.55: d['avail'].setdefault(i,{})[j]={'g':'non','ts':1}
    d['results']={j:{b:{'r':random.choice(['gagne','gagne','perdu']),'c':'x'} for b in (['B8','B4','B2','B1'] if j>=s.debut else list(d['teams']))} for j in js[1:]}
    d['members']['m3']['main']='m2'
    for i,n in (('m10','mirou_demo'),('m2','mirou')): d['members'][i]['discord']=n
    for i,p in (('m4','1482'),('m12','7310'),('m1','1111'),('m9','9999')): d['members'][i].update(pin=p,login=d['members'][i]['n'])
    d['members']['m98']['since']=au.isoformat()
    d['recov']={'m10':int(time.time())-7200,'m41':int(time.time())-600}
    d['teams']['2.1']['leader']=None
    d['absences']={'m5':[{'id':'a1','from':au.isoformat(),'to':(au+D.timedelta(days=10)).isoformat(),'ts':int(time.time())}]}
    for i in ('m2','m9','m25'): d['members'][i].update(lid='demo',lidTs='2026-12-01')     # mot de passe déjà choisi : pas de carte à l'écran
    d['members']['m60'].update(a=0,x=au.isoformat(),lt=d['members']['m60']['team'],team='')
    s.ecrire('db',d)
    r=[s.api('m9','chefReport',text='Deux joueurs en retard samedi, un remplaçant à prévoir.',event='g-'+js[0]),s.api('m25','chefReport',text='Bonne soirée, équipe au complet.',event='g-'+js[0])]
    json.dump(dict(port=s.port,jetons=s.jetons,dates=js,reports=r),open(sys.argv[1],'w'))
    while True: time.sleep(5)
