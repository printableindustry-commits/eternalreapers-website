"""Lance tous les tests en parallèle (un site jetable chacun) : python tests/run.py"""
import glob,os,subprocess,sys
D=os.path.dirname(os.path.abspath(__file__))
P=[subprocess.Popen([sys.executable,'-B',f],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env={**os.environ,'PYTHONIOENCODING':'utf-8'}) for f in sorted(glob.glob(D+'/test_*.py'))]
if hasattr(sys.stdout,'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
ko=0
for p in P: print(p.communicate()[0].decode('utf-8','replace').strip()); ko|=p.returncode
print('TOUT EST BON' if not ko else 'DES TESTS ÉCHOUENT'); sys.exit(1 if ko else 0)
