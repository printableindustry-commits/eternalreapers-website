"""GdO en 4 batailles de 25 (à partir du 24/12/2026), et ancien format avant cette date."""
import struct,uuid,zlib
from commun import Bilan,Site,jour
t=Bilan('GdO 25 contre 25')

with Site() as s:
    G='g-'+jour('2026-12-17'); O='g-'+jour('2026-12-05')
    db=s.lire; call=s.api
    # --- chef de bataille
    c,j=call('m97','groupView',event=G); t('simple membre refusé',c==403,j)
    c,j=call('admin','setBattleLeader',battle='4',id='m97'); t('mauvais niveau refusé',c==400,j)
    c,j=call('m1','setBattleLeader',battle='8',id='m97'); t('réservé officier',c==403,j)
    c,j=call('admin','setBattleLeader',battle='8',id='m97'); t('chef nommé',c==200 and j['battles'][0]=={'b':'8','leader':'m97'},j)
    c,j=call('m97','me'); t('leadsEvents',c==200 and G in [*j['leadsEvents']] or len(j.get('leadsEvents',[]))>0,j)
    e=next((x for x in j['events'] if x['key'].startswith('g-')),{}); t('me bataille',e.get('battle')=='8' and bool(e.get('battleLeader')),e)
    c,j=call('m97','groupView',event=G); t('chef bataille voit 3 équipes, la sienne d abord',c==200 and j['parts']==['8.2','8.1','8.3'],j)
    t('bataille 25',j['battle']['total']==25 and j['battle']['size']==25,j['battle'])
    c,j=call('m97','groupView',event=O); t('ancien format : rien de plus',c==403,j)
    c,j=call('m1','groupView',event=O); t('ancien : battle null',c==200 and j['battle'] is None and j['parts']==['8.1'],j)
    c,j=call('m1','groupView',event=G); t('chef équipe : sa partie seule',j['parts']==['8.1'] and j['battle']['id']=='8',j)
    t('aucun pseudo des autres équipes hors chefs',all(r['id'] in ['m%d'%i for i in range(1,9)] for r in j['rows']),j)
    # --- captures
    D=db('db');nm=lambda i:D['members'][i]['n']
    names=[nm('m%d'%i) for i in range(1,23)]+[nm('m97')]
    c,m=call('m1','captureMatch',event=G,part='8.1',rows=[[n] for n in names]+[[nm('m40')]]+[['Adv%02dxx'%i] for i in range(25)],words=[])
    t('match 49 lignes',c==200,m)
    w={f['id']:f['where'] for f in m['found']}
    t('où',[w.get('m1'),w.get('m9'),w.get('m17'),w.get('m97'),w.get('m40')]==['group','battle','battle','battle','clan'],w)
    t('unseen',sorted(x['id'] for x in m['unseen'])==['m23','m24'],m['unseen'])
    call('m9','setPresenceBatch',event=G,part='8.2',rows=[{'id':'m10','v':'non'}])
    ids=[f['id'] for f in m['found'] if f['where']!='clan']
    c,a=call('m1','captureApply',event=G,part='8.1',ids=ids,others=[],seen={f['id']:f['seen'] for f in m['found'] if f['id'] in ids},absentIds=['m23','m24'])
    t('apply',c==200 and a['outside']==[] and a['absent']==2 and a['mates']==14,a)
    D=db('db');p=lambda i:D['presence'].get(i,{}).get(jour('2026-12-17'),{})
    t('réparti',all(p(i).get('p')=='oui' for i in ids if i!='m10') and p('m23')['p']=='non',[(i,p(i)) for i in ids])
    t('saisie à la main gardée',p('m10')['p']=='non',p('m10'))
    t('pas de hors groupe ni de remontée',not D.get('reports') and not D.get('capGuests',{}).get(G,{}).get('8.1'),(D.get('reports'),D.get('capGuests')))
    c,j=call('m9','groupView',event=G); t('chef 8.2 voit ses présents, sans invité',sum(r['real']=='oui' for r in j['rows'])==8 and not any(r.get('guest') for r in j['rows']),j['rows'])
    c,a=call('m1','captureApply',event=G,part='8.1',ids=['m40'],others=[],seen={'m40':nm('m40')},absentIds=[]); t('autre bataille : toujours signalé',c==200 and len(a['outside'])==1,a)
    c,a=call('m1','captureApply',event=G,part='8.1',ids=[],others=[],seen={},absentIds=['m50']); t('absent autre bataille ignoré',c==200 and a['absent']==0,a)
    # --- résultats
    c,j=call('m25','setResult',event=G,part='B8',result='gagne'); t('autre bataille refusée',c==403,j)
    c,j=call('m2','setResult',event=G,part='B8',result='gagne'); t('membre refusé',c==403,j)
    c,j=call('m1','setResult',event=G,team='8.1',result='gagne'); t('résultat par équipe -> bataille',c==200 and db('db')['results'][jour('2026-12-17')]=={'B8':{'r':'gagne','c':nm('m97')}},db('db')['results'].get(jour('2026-12-17')))
    c,j=call('m97','setResult',event=G,part='8.3',result='perdu'); t('chef de bataille saisit',c==200 and db('db')['results'][jour('2026-12-17')]['B8']['r']=='perdu',j)

    call('admin','setResult',event=G,part='B8',result='gagne');call('admin','setResult',date=jour('2026-12-17'),team='B4',result='gagne')
    call('admin','setResult',event=G,part='B2',result='perdu');c,j=call('admin','setResult',date=jour('2026-12-17'),team='1.2',result='perdu');t('par date',c==200,j)
    c,j=call('admin','gdoTeams',event=G); t('2-2',j['round']=={'won':2,'lost':2,'total':4,'state':'egalite','tie':True},j['round'])
    t('4 batailles',[b['id'] for b in j['battles']]==['8','4','2','1'] and j['teams'][0]['battle']=='8' and j['teams'][2]['result']=='gagne',j['battles'])
    c,j=call('admin','setRound',event=G,v='gagne'); t('départage',c==200 and j['round']['state']=='gagne',j)
    call('admin','setNote',date=jour('2026-12-17'),clan='Adverse'); t('note garde round',db('db')['notes'][jour('2026-12-17')]=={'round':'gagne','clan':'Adverse'},db('db')['notes'])
    c,j=call('m1','setRound',event=G,v='gagne'); t('départage officier',c==403,j)
    c,j=call('admin','setRound',event=O,v='gagne'); t('départage ancien refusé',c==400,j)
    call('admin','setResult',event=G,part='B1',result='gagne'); c,j=call('admin','gdoTeams',event=G); t('3-1 gagne',j['round']['state']=='gagne' and j['round']['won']==3 and not j['round']['tie'],j['round'])
    c,j=call('admin','setResult',event=O,team='8.1',result='perdu'); t('ancien : par équipe',db('db')['results'][jour('2026-12-05')]['8.1']['r']=='perdu' and 'B8' not in db('db')['results'][jour('2026-12-05')],j)
    c,j=call('admin','setResult',event=O,team='B8',result='perdu'); t('ancien : B8 refusé',c>=400,j)
    c,j=call('m1','war',date=jour('2026-12-17')); t('war chef',c==200 and [b['t'] for b in j['battles']]==['B8'] and jour('2026-12-17') in j['dates'],j)
    c,j=call('admin','war',date=jour('2026-12-17')); t('war officier',len(j['battles'])==4,j['battles'])
    c,j=call('admin','war',date=jour('2026-12-05')); t('war ancien',j['battles'] is None,j['battles'])
    c,j=call('m1','setResult',event='r-'+jour('2026-12-15'),team='8.1',result='gagne'); t('Rite : par équipe',c in(200,403) and 'B8' not in db('db')['results'].get(jour('2026-12-15'),{}),j)
    # événement GdO créé (à la volée)
    # --- déplacement
    c,j=call('admin','move',id='m97',team='8.3'); t('même niveau : reste chef',db('db')['battles']=={'B8':'m97'},j)
    c,j=call('admin','move',id='m97',team='4.1'); t('autre niveau : place libérée',not db('db').get('battles'),db('db').get('battles'))
    call('admin','move',id='m97',team='8.2');call('admin','setBattleLeader',battle='8',id='m97')
    c,j=call('admin','setBattleLeader',battle='8',id=None); t('retrait',c==200 and j['battles'][0]['leader'] is None,j.get('battles'))
    call('admin','setBattleLeader',battle='8',id='m97');call('admin','setBattleLeader',battle='4',id='m26')
    c,j=call('m1','renfortText',event=G,part='8.1'); t('renfort',c==200,j)
    c,j=call('admin','gdoTeams'); t('gdoTeams défaut',c==200,j)
    # captures : quotas 4 / 2
    def png():
        import random as R
        raw=b''.join(b'\0'+bytes(R.randrange(256) for _ in range(64*3)) for _ in range(64)); c=lambda a,b:struct.pack('>I',len(b))+a+b+struct.pack('>I',zlib.crc32(a+b))
        return b'\x89PNG\r\n\x1a\n'+c(b'IHDR',struct.pack('>IIBBBBB',64,64,8,2,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b'')
    def up(s,u,ev,part):
        b='x'+uuid.uuid4().hex; f=lambda n,v:f'--{b}\r\nContent-Disposition: form-data; name="{n}"\r\n\r\n{v}\r\n'.encode()
        d=f('event',ev)+f('part',part)+f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n'.encode()+png()+f'\r\n--{b}--\r\n'.encode()
        return s.envoi('upload.php',d,{'Content-Type':'multipart/form-data; boundary='+b,'X-ER2':'1','X-ER2-Space':'membre','Cookie':'er2='+s.jetons[u]})[:2]
    r=[up(s,'m1',G,'8.1') for _ in range(5)]; t('4 captures',[x[0] for x in r[:4]]==[200]*4 and r[4][0]==409 and 'Quatre' in r[4][1]['error'],r)
    t('aucune erreur PHP',not s.erreurs_php(),s.erreurs_php()[:3])

# Date de passage plus tard : l'ancien format reste en place avant, le nouveau s'applique le jour même
with Site('2026-12-24') as s:
    G='g-'+jour('2026-12-17')
    c,j=s.api('m1','groupView',event=G); t('avant : pas de bataille',c==200 and j['battle'] is None and j['parts']==['8.1'],j)
    c,j=s.api('m97','groupView',event=G); t('avant : simple membre refusé',c==403,j)
    r=[up(s,'m1',G,'8.1') for _ in range(3)]; t('avant : 2 captures au plus',[x[0] for x in r[:2]]==[200]*2 and r[2][0]==409 and 'Deux' in r[2][1]['error'],r)
    c,j=s.api('m1','setResult',event=G,team='8.1',result='gagne'); t('avant : résultat par équipe',c==200 and s.lire('db')['results'][jour('2026-12-17')]['8.1']['r']=='gagne',j)
    c,j=s.api('admin','gdoTeams',event=G); t('avant : tableau officiers',c==200,j)
    c,j=s.api('m1','groupView',event='g-'+jour('2026-12-24')); t('le jour du passage : bataille',c==200 and j['battle'] and j['battle']['id']=='8',j)
    c,j=s.api('m1','groupView',event='g-'+jour('2026-12-19')); t('la GdO juste avant : ancien format',c==200 and j['battle'] is None,j)
    t('aucune erreur PHP (avant)',not s.erreurs_php(),s.erreurs_php()[:3])
raise SystemExit(t.fin())
