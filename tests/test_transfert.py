"""Pseudo et retour : changement de pseudo, transfert d'une ancienne fiche vers la fiche gardée, droits."""
import json
from commun import Bilan,Site,jour
t=Bilan('Transfert')
with Site() as site:
    j1,j2,j3=jour('2026-12-03'),jour('2026-12-05'),jour('2026-11-28')
    d=site.lire('db'); M=d['members']; M['m30'].update(a=0,x=j2,team='',since='2026-11-26',discord='ancien#1',aka=['Vieux Nom']); M['m31'].update(discord='',since='2026-12-01',main='m30'); M['m32']['rank']='officier'
    d['presence']['m30']={j3:{'p':'oui','t':'1.1'},j1:{'p':'oui','t':'1.1'}}; d['presence']['m31']={j1:{'p':'non','t':'1.2'}}
    d['avail']['m30']={j3:{'g':'oui','ts':5}}; d['absences']={'m30':[{'id':'a1','from':j3,'to':j3,'ts':1}]}
    d['events']['over']={'g-'+j1:{'subs':{'8.1':['m30','m31']}}}; d['reports']=[{'id':'r1','by':'m30','ev':'g-'+j1,'date':j1,'text':'x','ts':1,'n':M['m30']['n']}]; d['teamDraft']={'name':'b','ts':1,'by':'x','moves':{'m30':'8.1'}}
    site.ecrire('db',d); ancien=M['m30']['n']
    r=site.api('m9','transferMember',**{'from':'m30','to':'m31'}); t('réservé aux officiers',r[0]==403,r)
    for nom,a,b in (('même fiche','m31','m31'),('vers un ancien','m31','m30'),('fiche à retirer avec titre','m32','m31'),('inconnue','zz','m31')):
        r=site.api('admin','transferMember',**{'from':a,'to':b}); t('refusé : '+nom,r[0] in (400,404),r)
    r=site.api('admin','transferMember',**{'from':'m30','to':'m31'}); t('transfert',r[0]==200,r)
    d=site.lire('db'); M=d['members']; p=d['presence']['m31']
    t('ancienne fiche retirée',all('m30' not in d[k] for k in ('members','presence','avail','absences')))
    t('présence manquante reprise',p[j3]['p']=='oui',p); t('en cas de conflit, la fiche gardée gagne',p[j1]=={'p':'non','t':'1.2'},p)
    t('réponses et absences reprises',d['avail']['m31'][j3]['g']=='oui' and len(d['absences']['m31'])==1)
    t('fiche complétée',M['m31']['discord']=='ancien#1' and M['m31']['since']=='2026-11-26' and set(M['m31']['aka'])>={ancien,'Vieux Nom'},M['m31'])
    t('références suivies',d['events']['over']['g-'+j1]['subs']['8.1']==['m31'] and d['reports'][0]['by']=='m31' and 'm30' not in d['teamDraft'].get('moves',{}) and 'main' not in M['m31'],d['events'])
    t('fiche retirée conservée à part',d['merged']['m30']['into']=='m31')
    import glob; t('base copiée avant',glob.glob(site.dir+'/data/backup/db-*-transfer.php'))
    vieux=M['m40']['n']; r=site.api('admin','updateMember',id='m40',n='Nouveau Pseudo'); d=site.lire('db'); t('changement de pseudo : ancien gardé',r[0]==200 and d['members']['m40']['aka']==[vieux],d['members']['m40'])
    site.api('admin','updateMember',id='m40',n=vieux); a=site.lire('db')['members']['m40'].get('aka'); t('retour à l\'ancien : pas de doublon',a==['Nouveau Pseudo'],a)
    t('aucune erreur PHP',not site.erreurs_php(),site.erreurs_php()[:3])
raise SystemExit(t.fin())
