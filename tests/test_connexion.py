"""Connexion : pseudo + mot de passe personnel, codes, espace officiers, accès root, blocages, stockage."""
import hashlib,hmac,json,subprocess
from commun import PHP,ENV,Bilan,Site
t=Bilan('Connexion')

class P:
    """Une personne et ses cookies."""
    def __init__(s,site): s.site,s.c=site,{}
    def __call__(s,action,sp='membre',porte=True,**k):
        h={'Content-Type':'application/json','X-ER2':'1','X-ER2-Space':sp,'Cookie':'; '.join(f'{x}={y}' for x,y in s.c.items())}
        if porte: h['X-ER2-Gate-Test']='1'
        st,b,r=s.site.envoi('api.php',json.dumps(dict(action=action,**k)).encode(),h)
        for v in r.get_all('Set-Cookie') or []: n,q=v.split(';')[0].split('=',1); s.c[n]=q
        return st,b
    def who(s): return s('me')[1].get('user',{}).get('id')

with Site() as site:
    def clear(): a=site.lire('auth'); a['fails']={}; site.ecrire('auth',a)
    d=site.lire('db')
    for i,p in [('m1','1111'),('m2','2222'),('m3','3333'),('m9','9999'),('m98','9898')]: d['members'][i]['pin']=p; d['members'][i]['login']=d['members'][i]['n']
    d['members']['m9']['n']='Renommé'; d['members']['m3']['aka']=['VéX ar2']; site.ecrire('db',d)
    PW='Tempete-Noire 77'
    a=P(site);r=a('login',code='Kael-1111');t('code complet sans pseudo (lien)',r[0]==200 and r[1]['needId'] and a.who()=='m1',r)
    b=P(site);r=b('login',n='mirou',code='Mirou-2222');t('pseudo + code complet',r[0]==200 and b.who()=='m2',r)
    c=P(site);r=c('login',n='Vexar',code='3333');t('pseudo + chiffres',r[0]==200 and c.who()=='m3',r)
    e=P(site);r=e('login',n='Quorn',code='9999');t('ancien pseudo après renommage',r[0]==200 and e.who()=='m9',r)
    for s in (a,b): r=s('setLoginId',id=PW); t('même mot de passe accepté pour deux membres',r[0]==200,r)
    L=[site.lire('db')['members'][i]['lid'] for i in ('m1','m2')];t('stockage lent, et rien ne montre que deux membres ont le même',L[0]!=L[1] and all(v.startswith('$2y$10$') for v in L),L)
    x=P(site);r=x('login',n='Kael',code=PW);t('Kael -> Kael',r[0]==200 and r[1]['via']=='id' and x.who()=='m1',r)
    x=P(site);r=x('login',n='MIROU ',code=PW);t('Mirou -> Mirou',r[0]==200 and x.who()=='m2',r)
    x=P(site);r1=x('login',code=PW);t('mot de passe seul refusé',r1[0]==401 and not x.c,r1)
    r2=x('login',n='Vexar',code=PW);r3=x('login',n='Inconnu',code=PW);t('même réponse : mauvais compte, inconnu, sans pseudo',r1==r2==r3,(r1,r2,r3))
    r=x('login',n='Kael',code='Kael-1111');t('ancien code désactivé',r[0]==401,r)
    r=x('login',n=['x'],code={'a':1});t('types invalides',r[0]==401,r)
    clear()
    for bad_,w in [('diablo2026','facile'),('Azerty123','facile'),('1234motdepasse','facile'),('a1a1a1a1a1','facile'),('Vexar-12345','pseudo'),('court1','8 à 40'),('sanschiffre','chiffre')]:
        r=c('setLoginId',id=bad_);t('refus '+bad_,r[0]==400 and w in r[1]['error'],r)
    r=c('setLoginId',id='Orage-Violet 9');t('bon mot de passe',r[0]==200,r)
    x=P(site);r=x('login',n='vexar2',code='Orage-Violet 9');t('pseudo en jeu',r[0]==200 and x.who()=='m3',r)
    # espace officiers : m1 a un rang, m2 non, même mot de passe
    x=P(site);r=x('loginPassword','officiers',password=PW);t('officier : mot de passe seul refusé',r[0]==403,r)
    r=x('loginPassword','officiers',password=PW,n='Mirou');t('sans rang refusé',r[0]==403 and not x.c,r)
    r=x('loginPassword','officiers',password=PW,n='Kael');t('officier pseudo + mdp',r[0]==200 and x.who()=='m1' and x('admin','officiers')[0]==200,r)
    x=P(site);x('login',n='Mirou',code=PW);r=x('loginPassword','officiers',password=PW);t('membre connecté sans rang refusé',r[0]==403,r)
    x=P(site);x('login',n='Kael',code=PW);r=x('loginPassword','officiers',password=PW);t('officier connecté, sans retaper le pseudo',r[0]==200,r)
    clear()
    # blocages
    x=P(site);L=[x('login',n='Vexar',code='faux%d xyz'%i)[0] for i in range(6)];t('5 essais puis blocage',L==[401]*5+[429],L)
    r=x('login',n='Vexar',code='Orage-Violet 9');t('bon mot de passe bloqué aussi 15 min',r[0]==429,r)
    r=x('login',n='Kael',code=PW);t('les autres comptes marchent',r[0]==200,r)
    au=site.lire('auth');k='u:m3@';f=[q for q in au['fails'] if q.startswith(k)][0];au['fails']['u:m3@9.9.9.9']=au['fails'].pop(f);au['fails']={q:v for q,v in au['fails'].items() if not q.startswith('ip:')};site.ecrire('auth',au)
    r=x('login',n='Vexar',code='Orage-Violet 9');t('bloqué ailleurs, pas chez le vrai joueur',r[0]==200,r)
    clear()
    for i in range(5): x('login',n='Basil',code='00%02d'%i)
    r=x('login',n='Basil',code='9898');t('code à 4 chiffres : 5 essais au total',r[0]==429,r)
    clear();L=[x('login',n='Fantome',code='faux%d xyz'%i)[0] for i in range(6)];t('pseudo inconnu : même blocage',L==[401]*5+[429],L)
    # nouveau code donné par un officier
    clear();o=P(site);o('loginPassword','officiers',password=PW,n='Kael')
    r=o('newCode','officiers',id='m3');pin=site.lire('db')['members']['m3']['pin'];t('nouveau code',r[0]==200 and pin,r)
    r=x('login',n='Vexar',code='Orage-Violet 9');t('ancien mot de passe effacé',r[0]==401,r)
    r=x('login',n='Vexar',code=pin);t('nouveau code marche',r[0]==200 and x.who()=='m3',r)
    t('aucune empreinte dans la vue officiers','"lid"' not in json.dumps(o('admin','officiers')[1]))

    # mot de passe commun des officiers et accès root (sans pseudo)
    clear()
    r=P(site)('loginPassword','officiers',porte=False,password=site.mdp['password_hash']);t('mot de passe commun',r[0]==200,r)
    r=P(site)('loginPassword','officiers',password=site.mdp['password_hash'],n='Mirou');t('mot de passe commun refusé sans compte officier',r[0]==403,r)
    r=P(site)('loginPassword','officiers',password=site.mdp['root_password_hash'],n='Kael');t('root',r[0]==200,r)
    for k,w in (('root_member_hash','Root Membre'),('root_chef_hash','Root Chef')): r=P(site)('login',code=site.mdp[k]);t(w,r[0]==200 and r[1]['n']==w,r)

    # mots de passe enregistrés à l'ancien format (jusqu'à la 7.9) : ils marchent, et passent au nouveau sans rien demander
    clear()
    cle=site.lire('secrets')['lidKey'].encode()
    vieux=lambda norm:hmac.new(cle,norm.encode(),hashlib.sha256).hexdigest()
    d=site.lire('db')
    for i in range(20,41): d['members']['m%d'%i].update(lid=vieux('ancienid%d'%i),lidTs='2026-12-01',pin='')
    site.ecrire('db',d)
    lents=lambda:sum(site.lire('db')['members']['m%d'%i]['lid'].startswith('$2y$') for i in range(20,41))
    n=lambda i:d['members']['m%d'%i]['n']
    x=P(site);r=x('login',n=n(40),code='Ancien-ID 99');t('ancien format : mauvais mot de passe refusé',r[0]==401 and lents()==0,r)
    r=x('login',n=n(40),code='Ancien-ID 40');t('ancien format : entre, et passe au nouveau',r[0]==200 and site.lire('db')['members']['m40']['lid'].startswith('$2y$'),r)
    t('d\'autres comptes suivent',lents()==3,lents())
    r=x('login',n=n(40),code=vieux('ancienid40'));t('l\'empreinte volée n\'est pas un mot de passe',r[0]==401,r)
    r=P(site)('login',n=n(40),code='ancien id 40');t('nouveau format : entre de nouveau',r[0]==200,r)
    q=subprocess.run([PHP,'-d','date.timezone=Europe/Paris',site.dir+'/cron.php'],capture_output=True,text=True,env=ENV);j=json.loads(q.stdout)
    t('tâche planifiée : tous les autres',j['ok'] and j.get('passwords')==15 and lents()==21 and not j.get('errors'),q.stdout+q.stderr)
    r=P(site)('login',n=n(25),code='Ancien-ID 25');t('compte passé par la tâche planifiée : entre',r[0]==200,r)
    avant=site.lire('db');q=subprocess.run([PHP,site.dir+'/cron.php'],capture_output=True,text=True,env=ENV);t('rien à refaire ensuite','passwords' not in json.loads(q.stdout) and site.lire('db')==avant,q.stdout)
    # membre retiré du clan : déconnecté partout, et ne peut plus revenir
    clear()
    d=site.lire('db');d['members']['m50'].update(pin='5050',login=d['members']['m50']['n']);d['members']['m50'].pop('lid',None);site.ecrire('db',d)
    x=P(site);code=d['members']['m50']['n']+'-5050';x('login',code=code)
    t('avant le départ : connecté',x.who()=='m50')
    r=site.api('admin','removeMember',id='m50');t('retrait du clan',r[0]==200,r[0])
    for a in ('me','pulse'): r=x(a);t('après le départ : '+a+' refusé',r[0]==401,r)
    r=P(site)('login',code=code);t('après le départ : plus de connexion',r[0]==401,r)
    t('aucune erreur PHP',not site.erreurs_php(),site.erreurs_php()[:3])
raise SystemExit(t.fin())
