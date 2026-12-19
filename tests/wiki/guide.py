# -*- coding: utf-8 -*-
"""Contenu des guides du wiki. Une page = (fichier, titre, introduction, sections).
Une section = (ancre, titre, texte, capture) ; capture = dict(url, as, w, h, do, marks=[(sélecteur, explication)]) ou None.
Sélecteur : CSS, ou « css~texte » ; « a+b » entoure les deux d'un même cadre."""

def O(url, h, marks, do=None): return dict(url='officiers.html#/' + url, w=1100, h=h, marks=marks, **({'do': do} if do else {}))
def C(url, h, marks, do=None): return dict(url='chef.html#/' + url, w=430, h=h, marks=marks, **{'as': 'm9'}, **({'do': do} if do else {}))
def M(url, h, marks, do=None): return dict(url='index.html#/' + url, w=430, h=h, marks=marks, **{'as': 'm2'}, **({'do': do} if do else {}))

CONNEXION = ('connexion', 'Se connecter', 'La même connexion sert pour les trois espaces.',
    dict(url='connexion.html', w=430, h=900, anon=True, marks=[
        ('input[name=username]', 'Ton <b>pseudo</b> exactement comme dans le clan.'),
        ('input[name=code]', 'Ton <b>mot de passe</b>. La toute première fois : le code reçu d\'un officier (Pseudo-1234), puis tu choisis ton mot de passe.'),
        ('button~Entrer', 'Entrer. Tu restes connecté sur cet appareil.'),
        ('button.cx-link', '<b>Mot de passe oublié</b> : ton chef de guerre et les officiers sont prévenus, ils te donnent un nouveau code.')]))

OFFICIER = ('guide-officiers', 'Guide des officiers',
 'Tout ce que tu fais dans l\'espace Officier, écran par écran. En haut : <b>Membres et groupes</b>, <b>Statistiques</b>, <b>Paramètres</b>.', [
  CONNEXION,
  ('membres', 'Membres : la liste du clan', 'Membres et groupes › Membres.', O('members', 1000, [
      ('button~Ajouter un membre', '<b>Ajouter un membre</b> : pseudo et classe, puis envoie-lui son code.'),
      ('[data-x=recov]', '<b>Accès à redonner</b> : joueurs qui ont oublié leur mot de passe. « Donner un nouveau code » ou « Écarter » si la demande est douteuse. N\'envoie le code qu\'au compte Discord que tu connais, ou en jeu.'),
      ('input[placeholder^="Rechercher"]', 'Chercher un pseudo, ou filtrer la liste avec le menu à côté.'),
      ('select.om-sel+input.om-pts', 'Rang et points d\'Ombre, enregistrés dès la saisie.'),
      ('button~Générer un code', '<b>Générer un code</b> : nouveau code d\'accès (l\'ancien mot de passe est effacé, ses appareils sont déconnectés).'),
      ('button.medit', 'Le crayon ouvre la fiche : équipe, reroll, notes des officiers, <b>retirer du clan</b>. Un membre retiré est déconnecté de son appli ; son historique est conservé.')])),
  ('groupes', 'Groupes : les équipes et les chefs', 'Membres et groupes › Groupes. Tout est enregistré tout seul.', O('members/groups', 1100, [
      ('input[name=n]', 'Ajouter un joueur directement dans une équipe.'),
      ('h2~Membres du clan^', 'La liste complète : attrape un joueur par la poignée ⠿ et glisse-le dans une équipe.'),
      ('.plv-bh', 'Un bloc par <b>bataille 25 contre 25</b> (8, 4, 2, 1) : son effectif sur 25 et son <b>chef de bataille</b>.'),
      ('.plv-team', 'Une des trois équipes de la bataille : la couronne désigne son <b>chef de guerre</b>, ✕ retire le joueur du groupe (pas du clan).')])),
  ('brouillon', 'Brouillon d\'équipes', 'Pour préparer une nouvelle composition sans rien changer pour les membres.', O('members/draft', 1000, [
      ('button~Rien à appliquer+button~Tout effacer', 'Appliquer le brouillon d\'un coup, ou tout effacer.'),
      ('h2~Bilan par équipe^', 'Effectif et résonance de chaque équipe proposée.'),
      ('input[placeholder^="Rechercher"]', 'Chercher un joueur, puis choisir son « équipe proposée » sur sa ligne.')])),
  ('retour', 'Pseudo et retour : garder les données', 'Membres et groupes › Pseudo et retour. À utiliser au lieu de recréer une fiche.', O('members/transfer', 720, [
      ('[data-x=rename]', '<b>Changement de pseudo</b> : choisis le joueur, écris le nouveau pseudo. Présences, réponses et mot de passe restent ; l\'ancien pseudo reste reconnu à la connexion et sur les captures.'),
      ('[data-x=back]', '<b>Ancien membre qui revient</b> : sa fiche et son historique sont repris et il reçoit un nouveau code. Choisis ensuite son équipe.'),
      ('[data-x=merge]', '<b>Deux fiches pour la même personne</b> (rajouté à neuf) : choisis l\'ancienne fiche et la fiche à garder. Le nombre de présences à transférer s\'affiche avant de valider. Cela ne s\'annule pas depuis le site.')])),
  ('invitation', 'Message d\'invitation', 'Le texte envoyé avec le code.', O('members/invite', 900, [
      ('button~Membre+button~Chef de guerre', 'Un message pour les membres, un pour les chefs de guerre.'),
      ('textarea', 'Le texte. Les mots entre accolades ({pseudo}, {lien}, {code}) sont remplacés automatiquement.'),
      ('button~Enregistrer le message', 'Enregistre pour tous les officiers.')])),
  ('gdo', 'GdO par équipe : suivre une guerre', 'Statistiques › GdO par équipe.', O('stats/gdo', 1060, [
      ('select', 'Choisir la soirée.'),
      ('h2~Batailles^', 'Résultat de chaque bataille 25 contre 25 : Gagné ou Perdu (un second clic efface).'),
      ('button~À compléter+button~Toutes', 'Filtrer : équipes dont le tableau de présence est à compléter, complètes, ou toutes.'),
      ('button.gdo-tile', 'Ouvre une équipe pour corriger les présences ou lire une capture d\'écran.')])),
  ('remontees', 'Remontées des chefs', 'Les remarques envoyées par les chefs de guerre après une soirée.', O('stats/reports', 900, [
      ('button~Par événement+button~Statistiques', 'Lire par soirée, ou voir les chiffres.'),
      ('button~Non lues+button~Toutes', 'Ne voir que ce qui est à traiter. Marque « lue » ou réponds : le chef voit ta réponse.')])),
  ('bilan', 'Bilan : ce qu\'il reste à faire', 'Statistiques › Bilan. Réservé aux officiers.', O('stats/bilan', 1000, [
      ('button~Dernière GdO+button~8 semaines', 'La période observée.'),
      ('button~Copier le bilan', 'Copie un résumé à coller dans le salon des officiers.'),
      ('h2~À faire^', '<b>À faire</b> : tableaux non remplis, résultats manquants, accès à redonner, équipes sans chef. Chaque bouton mène au bon écran.'),
      ('h2~Équipes^', 'Présence, absences sans prévenir et résultats par équipe.')])),
  ('detail', 'Détail des présences', 'Statistiques › Détail. Présent, absent prévenu et absent sans prévenir.', O('stats/detail', 1000, [
      ('button~Tout+select', 'Filtrer par jour ou par date.'),
      ('h3~Guerre des ombres^', 'Répartition des présences.'),
      ('h3~Présence par équipe^', 'Comparaison des équipes.')])),
  ('sante', 'Santé du clan', 'Ce qui demande ton attention.', O('stats/health', 1150, [
      ('[data-x=kMonth]+[data-x=kReports]', 'Les quatre chiffres clés.'),
      ('[data-x=hTeams]', 'Équipes incomplètes, en trop-plein ou sans chef.'),
      ('h2~Absences déclarées^', 'Qui a prévenu d\'une absence.'),
      ('h2~Joueurs silencieux^', 'Aucune réponse ni présence depuis 3 semaines : à contacter.')])),
  ('publication', 'Publication Discord', 'Préparer un message à coller sur Discord.', O('stats/publi', 1100, [
      ('[data-x=model]', 'Choisir un modèle (bilan de GdO, rappel…).'),
      ('[data-x=metrics]', 'Toucher une donnée l\'ajoute au message ou l\'enlève.'),
      ('textarea', 'Le texte, modifiable.'),
      ('button~Copier pour Discord', 'Copie le message final, chiffres remplis.')])),
  ('alliance', 'Alliance', 'Statistiques › Alliance.', O('stats/alliance', 900, [
      ('[data-x=alName]', 'Nom de l\'alliance.'),
      ('table', 'Points Immortel et Ombre de chaque clan, avec l\'évolution depuis le dernier relevé.'),
      ('[data-x=clanName]+button~Ajouter un clan', 'Ajouter un clan de l\'alliance.')])),
  ('autres', 'Les autres onglets', '<b>Par compte</b> : un joueur et ses rerolls comptent une fois par soirée. <b>Joueurs alliés</b> : les renforts venus d\'autres clans. <b>Historique</b> : qui a fait quoi sur le site. <b>Archive Excel</b> : les anciennes données importées.', None),
  ('parametres', 'Paramètres du clan', 'Les réglages valent pour tout le clan.', O('settings', 1500, [
      ('h2~Rôles du clan^', 'Nommer le chef de clan et les officiers.'),
      ('h2~Calendrier^', 'Jours des Rites, semaines ouvertes aux réponses, verrouillage.'),
      ('input[name=clanName]+input[name=publicPage]', 'Nom du clan, alliance, lien de contact, page publique.')])),
 ])

CHEF = ('guide-chef', 'Guide du chef de guerre',
 'Ton espace pour ton équipe. En bas : <b>Où aller</b>, <b>Mon groupe</b>, <b>Équipe</b>, <b>Contacts</b>. Le menu en haut permet de revenir à l\'espace Membre.', [
  CONNEXION,
  ('groupe', 'Mon groupe : la soirée', 'Ton écran principal avant et après la guerre.', C('groupe', 1500, [
      ('[data-x=ev]', 'Choisir la soirée.'),
      ('[data-x=battle]', 'Ta bataille 25 contre 25 et les trois équipes qui la composent.'),
      ('[data-x=cprev]+[data-x=cnext]+[data-x=cal]', 'Calendrier : touche une date pour l\'ouvrir.'),
      ('h2~Disponibilités^', 'Les réponses de tes joueurs ; tu peux les corriger.')])),
  ('presences', 'Présences par capture d\'écran', 'Plus bas sur la même page, pour les soirées en cours ou passées non verrouillées.', C('groupe', 3900, [
      ('[data-x=ocr]', 'Dépose tes captures d\'écran (ou glisse-les) : le tableau de présence se remplit, tu vérifies puis tu valides. La saisie à la main reste possible.'),
      ('[data-x=mine]', 'Ta propre réponse.'),
      ('h2~Relancer^', 'Relancer ton équipe : message prêt à copier, que tu peux personnaliser et enregistrer.')])),
  ('equipe', 'Équipe', 'Ton effectif et ses réponses à venir.', C('equipe', 1100, [
      ('[data-x=recov]', '<b>Accès à redonner</b> : un joueur a oublié son mot de passe. Envoie le nouveau code seulement au compte Discord que tu connais, ou en jeu.'),
      ('table', 'Résonance et réponses aux prochaines soirées, modifiables.'),
      ('button.t-akaedit', '<b>Pseudo en jeu</b> différent : note-le pour que les captures le reconnaissent.'),
      ('button.t-reset', 'Redonner un accès à un joueur de ton équipe.')])),
  ('guerres', 'Guerres : noter la présence', 'Après la soirée (icône calendrier / écran Guerres).', C('guerres', 1150, [
      ('[data-x=cal]', 'Choisir la date (un point vert = déjà saisi).'),
      ('h3~Résultats^', 'Résultat de ta bataille.'),
      ('[data-x=tbl]', 'Pour chaque joueur : « annoncé » est sa réponse, « Présent » est ce que tu as constaté.')])),
  ('contacts', 'Contacts', 'Discord et Battle.net de ton équipe.', C('contacts', 900, [
      ('button.chip', 'Toucher copie l\'identifiant. « non renseigné » : demande au joueur de remplir son profil.')])),
  ('probleme', 'Un souci avec un joueur ?', 'Sur la page Mon groupe, le bloc « Problème avec un joueur. Préviens les officiers. » envoie ta remarque aux officiers. Pour une soirée pas encore commencée, tu peux aussi demander un renfort.', None),
 ])

MEMBRE = ('guide-membre', 'Guide du membre',
 'Ce que tu fais en tant que joueur. En bas : <b>Où aller</b>, <b>Événements</b>, <b>Absences</b>, <b>Moi</b>.', [
  CONNEXION,
  ('ou', 'Où aller', 'La prochaine soirée et ta place.', M('ou', 1000, [
      ('h2.ou-name', 'La prochaine soirée.'),
      ('button.rsvp-yes+button.rsvp-maybe', 'Ta réponse. Toucher de nouveau le même choix l\'efface.'),
      ('button.evch-b', 'Le personnage que tu joues (principal ou reroll).'),
      ('h2~Autres événements^', 'Les soirées suivantes.')])),
  ('evenements', 'Événements', 'Répondre à l\'avance.', M('evenements', 1000, [
      ('[data-x=mTitle]+[data-x=mNext]', 'Changer de mois.'),
      ('h2~Cette semaine^', 'La semaine en cours et le compte de tes réponses.'),
      ('button.oui+button.pas_sur', 'Présent, Absent ou Pas sûr, date par date.')])),
  ('absences', 'Absences', 'Pour les vacances ou une longue absence.', M('absences', 850, [
      ('input[name=from]+input[name=to]', 'Du premier au dernier jour.'),
      ('button~Déclarer mon absence', 'Tes réponses sur la période passent à « Absent » et ton chef le voit.')])),
  ('moi', 'Moi', 'Ton profil.', M('moi', 2000, [
      ('[data-x=badgesCard]', 'Tes présences, séries et badges (visibles par toi seul).'),
      ('[data-x=chars]+[data-x=add]', 'Ta classe et tes rerolls.'),
      ('button~Enregistrer mon profil', 'Résonance, Discord et BattleTag : ton chef s\'en sert pour te contacter.'),
      ('[data-x=logout]', 'Se déconnecter (utile sur un appareil partagé).')])),
  ('appli', 'L\'appli sur ton téléphone', 'Le site s\'installe comme une appli : voir <a href="installer-appli.html">Installer l\'appli</a>. Les nouveautés arrivent toutes seules à la réouverture, sans réinstaller.', None),
 ])

PAGES = [OFFICIER, CHEF, MEMBRE]
