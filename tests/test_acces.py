"""Mot de passe oublié : demande, alertes, nouvel accès, droits et limites."""
import json,time
from commun import Bilan,Site,jour
t=Bilan('Accès oublié')

with Site() as site:
    H={'Content-Type':'application/json','X-ER2':'1','X-ER2-Space':'membre'}
    def pub(action,**k): return site.envoi('api.php',json.dumps(dict(action=action,**k)).encode(),H)[:2]
    def libre(): site.ecrire('rate',{})
    def recov(): return site.lire('db').get('recov',{})
    def n(i): return site.lire('db')['members'][i]['n']
    d=site.lire('db')
    for i,p in (('m1','1111'),('m9','9999'),('m10','1010'),('m11','1212')): d['members'][i].update(pin=p,login=d['members'][i]['n'])
    d['members']['m12']['aka']=['Ancien Nom']; d['members']['m13']['a']=0
    d['settings']['notify']={'absOn':True}
    site.ecrire('db',d); s0=site.lire('secrets') if __import__('os').path.exists(site.dir+'/data/secrets.php') else {}
    # adresse locale fermée : le message reste dans la file, rien ne sort de la machine
    site.ecrire('secrets',{**s0,'hooks':{'abs':{'url':'http://127.0.0.1:9/hook/abs','label':'x'}}})

    # la réponse ne dit jamais si le pseudo existe, et rien ne change sur le compte
    avant=site.lire('db')['members']
    a=pub('forgot',n='Personne Du Tout'); t('pseudo inconnu : rien d\'enregistré',a==(200,{'ok':True}) and not recov(),a)
    b=pub('forgot',n=n('m10')); t('pseudo connu : même réponse',b==a,b)
    t('demande enregistrée',list(recov())==['m10'],recov())
    t('compte inchangé',site.lire('db')['members']==avant)
    q=json.dumps(site.lire('outbox'),ensure_ascii=False); t('alerte Discord avec le pseudo, sans code',n('m10') in q and '1010' not in q,q[:300])
    pub('forgot',n=n('m10').upper()); t('deux demandes : une seule ligne, une seule alerte',list(recov())==['m10'] and json.dumps(site.lire('outbox')).count('recov:m10')==1)
    r=pub('forgot',n='ancien nom'); t('ancien pseudo reconnu',set(recov())=={'m10','m12'},recov())
    libre(); pub('forgot',n=d['members']['m13']['n']); t('ancien membre : ignoré','m13' not in recov())
    for k,v in (('vide','   '),('nombre',5),('trop long','x'*61)): r=pub('forgot',n=v); t('refusé : '+k,r[0]==400,r)
    libre(); l=[pub('forgot',n='Inconnu%d'%i)[0] for i in range(6)]; t('cinq demandes par heure et par adresse',l==[200]*5+[429],l)
    libre(); r=site.envoi('api.php',json.dumps({'action':'forgot','n':n('m11')}).encode(),{'Content-Type':'application/json'}); t('depuis un autre site : refusé',r[0] in (400,403) and 'm11' not in recov(),r[:2])

    # qui voit quoi
    v=site.api('admin','admin')[1]; t('officiers : liste, la plus ancienne d\'abord',[x['id'] for x in v['recov']]==['m10','m12'],v.get('recov'))
    t('membre : ne voit rien','recov' not in json.dumps(site.api('m2','me')[1]))
    t('chef : compte les demandes de son équipe',site.api('m9','me')[1].get('asks')==2,site.api('m9','me')[1].get('asks'))
    t('autre chef : aucune',site.api('m25','me')[1].get('asks')==0)
    r=site.api('m9','teamAvail')[1]['rows']; t('page Équipe : joueurs signalés',{x['id'] for x in r if x['ask']}=={'m10','m12'},r[:2])

    # le chef redonne un accès à son joueur, pas à un gradé, un autre chef ou un joueur d'une autre équipe
    libre(); pub('forgot',n=n('m9')); pub('forgot',n=n('m1'))
    t('sa propre demande ne compte pas',site.api('m9','me')[1]['asks']==2); t('demande d\'un gradé : pour les officiers',site.api('m1','me')[1].get('asks')==0)
    r=site.api('m25','resetMemberCode',id='m10'); t('autre équipe : refusé',r[0]==403,r)
    r=site.api('m9','resetMemberCode',id='m10'); t('son joueur : nouveau code',r[0]==200 and r[1]['code'].startswith(n('m10')+'-'),r); code=r[1]['code']
    t('demande effacée','m10' not in recov(),recov())
    r=pub('login',n=n('m10'),code=code); t('le nouveau code marche',r[0]==200,r)
    r=pub('login',n=n('m10'),code=n('m10')+'-1010'); t('l\'ancien ne marche plus',code.endswith('-1010') or r[0]==401,r)

    # officiers : nouveau code ou demande écartée
    t('écarter : réservé aux officiers',site.api('m9','recovDismiss',id='m12')[0]==403 and 'm12' in recov())
    p=site.lire('db')['members']['m12']; r=site.api('admin','recovDismiss',id='m12'); t('écarter',r[0]==200 and 'm12' not in recov() and site.lire('db')['members']['m12']==p,r[0])
    r=site.api('admin','newCode',id='m9'); t('nouveau code d\'un officier',r[0]==200 and 'm9' not in recov(),r[0])
    r=pub('login',n=n('m1'),code=n('m1')+'-1111'); t('connexion par code : la demande reste tant que le mot de passe n\'est pas choisi',r[0]==200,r)
    r=site.api('m1','setLoginId',id='Corbeau-Violet-88'); t('mot de passe choisi : demande effacée',r[0]==200 and not recov(),(r,recov()))
    libre(); pub('forgot',n=n('m1')); t('nouvelle demande',list(recov())==['m1'])
    r=pub('login',n=n('m1'),code='mauvais mot 1'); t('mot de passe faux : la demande reste',r[0]==401 and list(recov())==['m1'],r)
    r=pub('login',n=n('m1'),code='Corbeau-Violet-88'); t('mot de passe retrouvé : demande effacée, accès gardé',r[0]==200 and not recov() and 'recov' not in site.lire('db'),r)

    # une vieille demande disparaît d'elle-même et peut être refaite
    d=site.lire('db'); d['recov']={'m2':int(time.time())-15*86400}; site.ecrire('db',d)
    t('plus de 14 jours : cachée',site.api('admin','admin')[1]['recov']==[]); libre(); pub('forgot',n=n('m2')); t('puis redemandée',len(site.api('admin','admin')[1]['recov'])==1)

    # événements annulés : connus des statistiques
    d=site.lire('db'); d['events'].update(over={},list={}); d['events']['over']['g-'+jour('2026-12-03')]={'cancelled':True}; d['settings']['noRite']=[jour('2026-12-01')]; d['events']['list']['e1']={'date':jour('2026-12-06'),'cancelled':True}; d['events']['list']['e2']={'date':jour('2026-12-06')}; site.ecrire('db',d)
    r=site.api('admin','admin')[1]['cancelled']; t('événements annulés transmis',sorted(r)==sorted(['g-'+jour('2026-12-03'),'r-'+jour('2026-12-01'),'e1']),r)
    d=site.lire('db'); vieux=jour('2026-12-17'); import datetime as D
    au=D.date.today(); dd=lambda k:(au-D.timedelta(days=k)).isoformat(); d['absences']={'m2':[{'id':'a1','from':dd(95),'to':dd(90),'ts':1},{'id':'a2','from':dd(140),'to':dd(130),'ts':1}]}; site.ecrire('db',d)
    f=(au+D.timedelta(days=9)).isoformat(); r=site.api('m2','addAbsence',**{'from':f,'to':f}); t('absences gardées 120 jours',r[0]==200 and [a['id'] for a in site.lire('db')['absences']['m2']][:1]==['a1'] and len(site.lire('db')['absences']['m2'])==2,(r,site.lire('db')['absences']))
    t('aucune erreur PHP',not site.erreurs_php(),site.erreurs_php()[:3])
raise SystemExit(t.fin())
