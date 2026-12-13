<?php
// Bot Discord (facultatif). Copier ce fichier en « discord_config.php » sur le serveur et le remplir.
// Ne jamais committer discord_config.php : le jeton donne le contrôle du bot.
//
// 1. https://discord.com/developers/applications > New Application > onglet Bot
// 2. Activer « Server Members Intent », puis « Reset Token » et copier le jeton
// 3. OAuth2 > URL Generator > scope « bot » (aucune permission nécessaire) > ouvrir l'URL et choisir le serveur
// 4. Dans Discord (mode développeur activé) : clic droit sur le serveur > Copier l'identifiant
return [
    'bot_token' => '',
    'guild_id' => '',
];
