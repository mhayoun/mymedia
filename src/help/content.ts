// In-app help, in the three languages. Plain data: sections with paragraphs or bullet lists.

import type { Language } from '../store'

export interface HelpSection {
  title: string
  intro?: string
  items?: string[]
}

export interface HelpContent {
  title: string
  tagline: string
  sections: HelpSection[]
}

const fr: HelpContent = {
  title: 'Aide',
  tagline: 'MyMedia range, reconnaît et allège vos photos et vidéos directement dans votre Google Drive — sans les envoyer ailleurs.',
  sections: [
    {
      title: 'MyMedia en 10 points',
      items: [
        'Une bibliothèque pour toute la famille : vos photos rangées dans votre Google Drive, partagées avec les membres de la famille.',
        'Rangement par événements, personnes, voyages… : des catégories et des albums qui sont de vrais dossiers Drive.',
        'Il apprend à reconnaître les visages et apprend de vos albums : il propose le bon album pour chaque nouvelle photo.',
        'Boutique de modèles : créez votre modèle de classement (par exemple 127 espèces d’oiseaux d’Israël), publiez-le dans la boutique et vendez-le, ou installez celui d’un autre.',
        'Import de partout : WhatsApp et la Galerie (Partager → MyMedia), l’ordinateur, une clé USB, une carte SD, des dossiers entiers, un export Facebook.',
        'Photos, vidéos, PDF et documents rangés ensemble ; les photos et vidéos sont compressées pour gagner de la place, et les doublons sont repérés à l’envoi.',
        'Nettoyage en un geste : doublons, photos floues et photos mal rangées.',
        'Recherche instantanée : par date, nom, événement, personne, espèce ou texte.',
        'Partage avec vos amis : un album par un simple lien, ou toute une bibliothèque transférée vers un autre compte.',
        'Privé et partout : l’analyse se fait sur votre appareil, vos photos ne quittent jamais votre Drive. Android, iPhone et ordinateur, en hébreu, français et anglais.',
      ],
    },
    {
      title: 'Ce qui rend MyMedia différent',
      items: [
        'Vos photos restent chez vous. Elles restent de simples fichiers dans des dossiers de votre Google Drive. Pas de format propriétaire : si vous arrêtez MyMedia demain, tout reste rangé et lisible.',
        'Aucun serveur MyMedia. L’application parle directement à votre Drive. Pas de compte à créer, pas d’abonnement, pas de publicité. L’essentiel est gratuit ; MyMedia Pro (achat unique) ajoute quelques outils.',
        'L’intelligence sur votre appareil. La reconnaissance des visages et l’apprentissage de vos albums se font sur votre téléphone ou votre ordinateur. Les visages ne sont jamais envoyés à un service.',
        'Elle apprend VOTRE classement. MyMedia étudie vos propres albums (par exemple une espèce d’oiseau par album) et range les nouvelles photos de la même façon. Il vous montre son degré de certitude et ne décide seul que s’il est sûr.',
        'Elle libère de la place, sous votre contrôle. Elle vous propose une liste des gros fichiers avec la taille avant → après. Vous choisissez. Date, appareil photo et position GPS sont conservés.',
        'La vraie date de chaque photo. Elle la lit dans la photo, la vidéo ou le nom du fichier, même quand une copie dans Drive l’avait perdue.',
        'Une seule application pour tous vos appareils : téléphone Android, iPhone, ordinateur. Elle est pensée en hébreu (de droite à gauche), en français et en anglais.',
      ],
    },
    {
      title: 'Démarrer',
      items: [
        'Charger les nouveaux fichiers : lit ce qui a changé dans votre dossier MyMedia sur Drive. En mode automatique, il le fait aussi seul toutes les 15 minutes.',
        'Ajouter : envoie des photos et vidéos depuis votre appareil, une clé USB ou une carte SD. Les fichiers gardent leur vraie date et sont compressés avant l’envoi. Les doublons sont repérés. « Nouveau dossier » crée sur place le dossier où les mettre.',
        'Sur téléphone, le bouton appareil photo (à côté de Ajouter) prend une photo et la met directement dans l’album ouvert. Touchez « Encore une » pour enchaîner. La photo reste gardée sur le téléphone jusqu’à ce que Google Drive l’ait reçue entière : sans réseau, elle attend et part toute seule plus tard (le petit nombre sur le bouton compte celles qui attendent). Elle n’est pas ajoutée à la Galerie du téléphone. L’icône caméra, juste à côté, permet de filmer : la vidéo est envoyée dans sa taille d’origine (en connexion lente, elle attend, sauf si vous touchez « Envoyer maintenant »), et MyMedia vous propose de la compresser quand vous l’ouvrez sur un ordinateur. Pour une longue vidéo, filmez plutôt avec l’appareil du téléphone, puis importez-la. C’est gratuit.',
        'Papiers scannés et documents (PDF, Word, Excel, PowerPoint…) : Ajouter les accepte aussi, et ils se rangent dans les albums comme les photos. La grille montre leur première page et leur nom ; les ouvrir affiche la page et le bouton « Ouvrir le document » (toutes les pages, dans Google Drive). Le filtre « Documents » ne montre qu’eux. MyMedia ne les compresse pas, ne les tourne pas et ne les range pas tout seul. C’est gratuit.',
        'Menu de gauche : vos catégories et albums sont les dossiers de votre Drive. Les dossiers créés directement dans Drive apparaissent aussi.',
        'Sur ordinateur, le bouton ☰ en haut ferme le menu des albums pour voir les photos en grand, et le rouvre. La recherche est sur la même ligne que Ajouter et Compresser.',
        'Sur Android, dans la Galerie ou WhatsApp : Partager → MyMedia.',
        'Ajouter un dossier de l’ordinateur : MyMedia demande « Où mettre ces fichiers ? ». Par défaut, dans un nouvel album du nom du dossier (le dossier « Cigogne » devient l’album « Cigogne ») ; ou directement dans l’album choisi, sans nouvel album. Les sous-dossiers deviennent des sous-albums.',
        'Dans ציפורים (ou dans « Tous les médias »), un 3ᵉ choix : MyMedia range chaque photo dans l’album de son espèce ; celles dont il n’est pas sûr attendent dans « À classer ». « Résultat » montre où ira chaque chose avant l’envoi.',
        'Pendant l’envoi, un compteur montre les fichiers traités sur le total.',
        'Les photos s’ouvrent en pleine qualité automatiquement ; le pourcentage montre le chargement.',
        'Tourner une photo : ouvrez-la, puis ⟲ ou ⟳ en haut (ou sélectionnez plusieurs photos, puis Tourner à gauche / à droite). La rotation est sans perte de qualité ; la photo garde sa date, son album, son espèce et ses personnes. Seules les photos JPEG peuvent être tournées. Les vidéos MP4 / MOV (celles des téléphones) se tournent de la même façon, jusqu’à 1 Go : la vidéo est téléchargée puis renvoyée en entier, ce qui peut prendre du temps.',
        'Vue « Albums » (par défaut) : les photos sont groupées album par album. Le bouton « Grille » / « Albums » passe d’une vue à l’autre. Votre choix est gardé sur l’appareil.',
        'Les vignettes de l’écran s’affichent en premier, de haut en bas ; celles qui suivent sont préparées en arrière-plan à partir de l’endroit où vous êtes.',
        'En bas du menu : l’espace Google Drive (utilisé, libre, et la part de MyMedia).',
        'Sur téléphone, quand un album est ouvert, son nom et les boutons modifier, nouvel album et supprimer sont sur la première ligne.',
      ],
    },
    {
      title: 'Installer sur le téléphone',
      items: [
        'iPhone : ouvrez MyMedia dans Safari, touchez le bouton Partager (le carré avec une flèche vers le haut), puis « Sur l’écran d’accueil » et Ajouter. Si vous ne le voyez pas, faites défiler la liste vers le bas.',
        'Ensuite, ouvrez MyMedia depuis sa nouvelle icône : il s’affiche en plein écran, comme une application. Connectez-vous une fois à Google dans cette icône (elle ne partage pas la connexion de Safari).',
        'Sur iPhone, Apple ne permet pas de partager une photo vers MyMedia depuis Photos ou WhatsApp : utilisez le bouton Ajouter dans MyMedia.',
        'Android : ouvrez MyMedia dans Chrome, menu ⋮ → « Installer l’application » (ou « Ajouter à l’écran d’accueil »). MyMedia apparaît alors aussi dans Partager.',
      ],
    },
    {
      title: 'Classer automatiquement',
      items: [
        '« À classer » : photos posées en vrac. MyMedia propose l’album le plus probable avec un pourcentage ; un toucher suffit pour accepter.',
        '« Classés automatiquement » : ce que MyMedia a rangé seul (85 % ou plus). Vérifiez et corrigez si besoin ; chaque correction lui apprend.',
        '« À classer » contient les photos posées à la racine de MyMedia ou dans une catégorie qui a des albums (par exemple directement dans ציפורים).',
        '« Accepter N suggestions ≥ 60 % » : accepte d’un coup toutes les propositions dont MyMedia est assez sûr.',
        '« Classer maintenant » : relance tout de suite la reconnaissance sur les photos à classer. Utile après avoir créé un album ou rangé quelques photos à la main : les propositions changent sans attendre. Si l’analyse des photos était en pause, elle reprend aussi : les photos « En attente d’analyse » sont triées au fur et à mesure.',
        '« Laisser ici » : la photo reste où elle est et ne sera plus proposée. « À vérifier » : MyMedia n’est pas très sûr de sa proposition.',
        'Dans « Classés automatiquement » : « Correct » confirme, « Corriger vers… » la met dans le bon album, « Tout est correct » confirme toute la liste.',
        'Vue « Albums » dans « À classer » et « Classés automatiquement » : les photos sont groupées par album proposé. Cochez tout le groupe (ou touchez les photos une à une) puis « Transférer », « Correct » ou 🗑 Supprimer d’un seul coup. La loupe agrandit une photo.',
        'Un fichier dont le nom contient le nom d’un album (par exemple « נחליאלי לבן.jpg » ou « IMG_1234 נחליאלי לבן.jpg ») va directement dans cet album, sans attendre la reconnaissance. Si deux albums conviennent, le nom le plus long gagne.',
        'Une photo qui ne ressemble à aucun album, par exemple une espèce qui n’a pas encore d’album, n’est jamais rangée toute seule : créez l’album ou choisissez-en un.',
        'Nouvel album depuis « À classer » : bouton Nouvel album, touchez les photos à mettre dedans, puis « Créer l’album avec… ». Le petit bouton dossier + d’une carte le fait pour une seule photo.',
        'Dans la fiche d’une photo : « Nouvel album avec cette photo » crée l’album et y met la photo.',
        'Dès 3 photos dans un album, MyMedia peut ranger seul les suivantes.',
        'Analyse des photos : la pastille bleue en haut se remplit pendant que MyMedia calcule l’empreinte des nouvelles photos. Une photo pas encore analysée reste « En attente d’analyse » dans À classer. ⏸ met l’analyse en pause jusqu’au prochain chargement. Touchez la pastille pour les statistiques : exactitude par album, confusions, albums qui manquent d’exemples.',
      ],
    },
    {
      title: 'Personnes',
      items: [
        'Personnes → Visages à nommer : chaque rond est un groupe de visages de la même personne. Donnez-lui un nom ; toutes ses photos, et les nouvelles, le reçoivent.',
        '« Est-ce Noa ? » : MyMedia demande quand il n’est pas sûr. Oui ou Non.',
        'Une photo avec plusieurs personnes apparaît chez chacune, sans copie.',
        'Dans la fenêtre d’une personne, cochez seulement les visages erronés pour les corriger. Pour les bébés et les jeunes enfants, plus vous confirmez, mieux c’est reconnu.',
        'La fenêtre « La reconnaissance des visages est activée » ne s’affiche qu’une fois par compte Google, sur n’importe quel appareil. Le réglage reste dans Réglages.',
      ],
    },
    {
      title: 'Compresser',
      items: [
        'Après un chargement, MyMedia propose la liste des nouveaux gros fichiers avec la taille avant → après. Vous cochez ceux à compresser.',
        'Bouton Compresser : sur un album, une catégorie ou une sélection.',
        'L’original reste récupérable environ 30 jours dans l’historique des versions de Drive (ou dans le dossier _Originals, selon vos paramètres).',
        'Réglages → Compression, « Quand de gros nouveaux fichiers arrivent dans Drive » : concerne les photos et vidéos ajoutées à Drive sans passer par Ajouter (application Drive, ordinateur, sauvegarde du téléphone). « Me montrer la liste » : vous choisissez. « Les compresser automatiquement » : MyMedia les compresse seul puis vous prévient. « Ne rien faire » : seul le bouton Compresser agit.',
        '« Photos de plus de 3 Mo » (case cochée) : seules les nouvelles photos plus grosses que ce seuil sont concernées. Case décochée : aucune nouvelle photo n’est concernée, seulement les vidéos.',
        '« Taille maximale (plus grand côté) » : une photo plus grande est réduite à cette dimension, sans changer sa forme (6 000 × 4 000 px → 3 000 × 2 000 px). C’est ce qui fait gagner le plus de place : 2 048 px pèse environ deux fois moins que 3 000 px.',
        '« Qualité JPEG » : plus le pourcentage est bas, plus le fichier est léger, mais plus on voit de défauts en zoomant. 85 % : différence presque invisible ; 80 % : plus léger, encore difficile à voir.',
        'Ordre de grandeur pour une photo d’oiseau : 3 000 px à 85 % ≈ 1 à 2 Mo ; 2 048 px à 80 % ≈ 400 à 800 Ko. Les photos venant de Facebook sont déjà très réduites (environ 100 Ko). Un changement de réglage vaut pour les prochaines compressions.',
      ],
    },
    {
      title: 'Retrouver',
      items: [
        'Recherche : nom, description, album, espèce, personne. Les accents et les points-voyelles sont ignorés.',
        'Filtres : album, origine (appareil photo, WhatsApp, web…), classement, compression, personne.',
        'Sélectionner (ou appui long sur une photo) : déplacer, créer un album, décrire, ajouter une personne, compresser, supprimer plusieurs fichiers d’un coup. Dans « À classer » et « Classés automatiquement », toucher une photo la coche directement et la loupe 🔍 l’ouvre en grand.',
        'Trier par « Plus gros » pour voir ce qui prend de la place ; la taille s’affiche sur chaque vignette.',
        'Menu → Provenance : les photos par groupe Facebook ou par import (dossier ou ZIP, avec le jour).',
        'Doublons (menu de gauche) : les photos qui se ressemblent, par groupes. La plus grande est gardée, les autres sont cochées ; « Corbeille » les met dans la corbeille de Drive (récupérables 30 jours), « Pas des doublons » ne propose plus le groupe. Le curseur règle la ressemblance (95 % par défaut). Seules les photos déjà analysées sont comparées.',
        'Photos floues (menu de gauche) : les photos où rien n’est net, la plus floue en premier. Un oiseau net sur un fond flou n’est pas compté comme flou. Le curseur Sévérité en montre plus ou moins ; « Pas floue » retire une photo de la liste.',
        'Dans une partie seulement : choisissez d’abord un album, une catégorie, une provenance ou une personne, puis Doublons ou Photos floues ; seules ses photos sont regardées (un doublon dont l’autre copie est ailleurs est montré aussi, avec son album). « Tous les médias » en haut élargit à toute la bibliothèque.',
        'Changer la date : dans une photo, le crayon à côté de la date ; pour plusieurs, sélectionnez-les puis « Changer la date ». Mettez une date pour toutes (sans heure, chacune garde la sienne) ou décalez-les (par exemple -2 heures si l’horloge de l’appareil était fausse). « Remettre la date d’origine » annule. Le fichier lui-même n’est pas modifié : Google Photos et Drive gardent l’ancienne date.',
      ],
    },
    {
      title: 'Facebook',
      items: [
        'Ajouter → Export Facebook (ZIP) : choisissez les groupes. Chaque photo garde la date et le texte du post, et va dans l’album de l’espèce si le texte la nomme.',
        'Une photo déjà présente en plus petit est remplacée par la version du ZIP ; la même photo pas plus grande est un doublon, ignoré.',
      ],
    },
    {
      title: 'Donner des photos à un autre compte',
      items: [
        'Menu ☰ → Transfert vers un autre compte (ou Compte, votre photo en haut à droite) : choisissez une catégorie ou un album (par exemple ציפורים) et l’adresse Gmail, puis Envoyer.',
        'Par années : choisissez « Des années » et cochez par exemple 2019. Les photos prises en 2019 partent, où qu’elles soient : chez l’autre compte, chacune arrive dans sa catégorie et son album (créés s’il ne les a pas), qui ne contiennent que 2019. En « Donner », vos albums gardent les autres années ; en attendant l’acceptation, les photos données sont regroupées chez vous dans un dossier « 2019 → adresse ».',
        'L’autre compte ouvre MyMedia, menu ☰ → Transfert vers un autre compte, et clique sur Accepter. Le dossier arrive au même endroit dans son MyMedia, avec espèces, textes, dates et personnes.',
        '« Copier » (choisi au départ) : l’autre compte reçoit sa propre copie et vous gardez tout ; les photos prennent de la place sur les deux comptes. « Donner » : les photos changent de propriétaire et quittent votre MyMedia ; après l’acceptation, la place est libérée sur le premier compte.',
        'Seuls vos propres fichiers peuvent être donnés ; MyMedia indique ceux qui appartiennent à un autre compte.',
      ],
    },
    {
      title: 'Modèles de classement (boutique)',
      items: [
        'Un modèle, ce sont les noms des albums d’une catégorie et les « empreintes » de ses photos rangées, sans les photos. Il permet à un autre compte de ranger ses propres photos dès le début.',
        '🛒 Boutique (en haut, ou dans le menu ☰) → Publier mon modèle : choisissez la catégorie (par exemple ציפורים), un nom, votre nom de vendeur et un prix (0 = gratuit). Pour un prix, indiquez aussi votre compte PayPal : MyMedia y verse vos ventes, moins sa commission, sous 7 jours après chaque vente. « Mes ventes » montre ce qui vous est dû et ce que vous avez déjà reçu. Au plus 60 exemples par album sont envoyés.',
        'Un modèle acheté ne se revend pas : les photos qu’il a rangées (automatiquement, par une suggestion acceptée, ou parce que c’est le même fichier qu’un de ses exemples) ne sont jamais publiées dans vos propres modèles, tant qu’elles restent dans l’album qu’il a choisi. Seul votre propre classement compte, et vous le certifiez en cochant la case avant de publier.',
        'Pour obtenir un modèle : 🛒 Boutique → Obtenir. vos photos à classer sont comparées à ses exemples, puis rangées ou proposées dans « À classer ». Un album du modèle est créé quand une première photo y est rangée : pas d’albums vides.',
        'Acheter : « Acheter avec PayPal » ouvre la page de paiement PayPal, puis vous ramène dans MyMedia, qui installe le modèle. Le paiement va à MyMedia, qui garde sa commission et reverse le reste au vendeur ; si vous annulez, rien n’est débité. Tant que PayPal n’est pas branché sur le serveur, tout reste gratuit.',
        'Un modèle est lié au compte Google qui l’a obtenu : copié vers un autre compte, il est refusé. Le retirer garde ses albums et vos photos.',
      ],
    },
    {
      title: 'MyMedia Pro',
      items: [
        'La version gratuite fait l’essentiel, y compris les doublons, les photos floues et le partage par un lien (toute personne qui a le lien voit votre MyMedia, sans compte). Pro ajoute : l’accès complet à Google Drive (les photos ajoutées hors MyMedia, l’import des fichiers que d’autres comptes ont partagés avec vous, les MyMedia partagés avec vous), le partage avec des personnes choisies par leur adresse Gmail (elles aussi doivent avoir Pro), et l’envoi et la réception d’un transfert vers un autre compte. Importer vos propres photos depuis Google Drive et changer la date des photos sont gratuits.',
        'Menu ☰ → MyMedia Pro : 1 an pour 36 ₪ (3 ₪ par mois, payés en une fois, sans renouvellement automatique) ou à vie pour 50 ₪. Le paiement se fait sur la page de PayPal, qui vous ramène dans MyMedia.',
        'Pro est lié à votre compte Google : il marche sur le site et dans l’appli Android, sur tous vos appareils.',
      ],
    },
    {
      title: 'Questions fréquentes',
      items: [
        'Mes photos sont-elles envoyées quelque part ? Non. Seulement entre votre appareil et votre propre Google Drive. Si vous publiez un modèle de classement, seules les empreintes et les noms des albums vont à la boutique MyMedia.',
        'Où sont mes noms, descriptions, visages ? Dans votre Drive, dossier MyMedia : mymedia.json, mymedia-faces.json, mymedia-index.*. Vos autres appareils les retrouvent.',
        'Supprimer est-il définitif ? Non. Les fichiers vont dans la corbeille de Google Drive, récupérables 30 jours.',
        'Bandeau « Se reconnecter » : la connexion Google doit être renouvelée (surtout sur iPhone). Votre travail est conservé.',
        'iPhone : le menu Partager n’est pas disponible pour MyMedia. Utilisez le bouton Ajouter.',
        'Un nouveau compte Google n’arrive pas à se connecter ? Il doit d’abord être ajouté à la liste des comptes autorisés de MyMedia (Google Cloud → utilisateurs test).',
        'Combien de photos tiennent dans 15 Go gratuits ? Avec des photos de 100 Ko en moyenne, environ 150 000. Exemple réel : 652 photos occupent 61,7 Mo, soit environ 95 Ko par photo. Les photos ajoutées en taille d’origine depuis le téléphone pèsent plus. Les 15 Go sont partagés avec Gmail et Google Photos.',
      ],
    },
  ],
}

const en: HelpContent = {
  title: 'Help',
  tagline: 'MyMedia organises, recognises and slims down your photos and videos right in your Google Drive — without sending them anywhere else.',
  sections: [
    {
      title: 'MyMedia in 10 points',
      items: [
        'One library for the whole family: your photos organized in your Google Drive, shared with your family members.',
        'Organized by events, people, trips…: categories and albums that are real Drive folders.',
        'It learns to recognize faces and learns from your albums: it suggests the right album for each new photo.',
        'Model shop: create your own sorting model (for example 127 bird species of Israel), publish it in the shop and sell it, or install someone else’s.',
        'Import from everywhere: WhatsApp and the Gallery (Share → MyMedia), the computer, a USB stick, an SD card, whole folders, a Facebook export.',
        'Photos, videos, PDFs and documents filed together; photos and videos are compressed to save space, and duplicates are spotted when uploading.',
        'Clean up in one go: duplicates, blurry photos and misfiled photos.',
        'Instant search: by date, name, event, person, species or text.',
        'Share with your friends: an album with a simple link, or a whole library transferred to another account.',
        'Private and everywhere: the analysis runs on your device, your photos never leave your Drive. Android, iPhone and computer, in Hebrew, French and English.',
      ],
    },
    {
      title: 'What makes MyMedia different',
      items: [
        'Your photos stay yours. They remain plain files in folders of your Google Drive. No proprietary format: if you stop using MyMedia tomorrow, everything stays organised and readable.',
        'No MyMedia server. The app talks directly to your Drive. No account to create, no subscription, no ads. The essentials are free; MyMedia Pro (one-time purchase) adds a few tools.',
        'Intelligence on your device. Face recognition and learning your albums run on your phone or computer. Faces are never sent to any service.',
        'It learns YOUR way of organising. MyMedia studies your own albums (for example one bird species per album) and files new photos the same way. It shows how sure it is, and only decides alone when it is confident.',
        'It frees space, under your control. You get a list of big files with size before → after, and you choose. Date, camera and GPS position are kept.',
        'The real date of every photo. It is read from the photo, the video or the file name, even when a copy into Drive had lost it.',
        'One app for all your devices: Android phone, iPhone, computer. It is designed for Hebrew (right-to-left), French and English.',
      ],
    },
    {
      title: 'Getting started',
      items: [
        'Load new files: reads what changed in your MyMedia folder on Drive. In automatic mode it also does this on its own every 15 minutes.',
        'Add: upload photos and videos from this device, a USB stick or an SD card. Files keep their real date, are compressed before upload, and duplicates are spotted. "New folder" makes the folder to put them in on the spot.',
        'On a phone, the camera button (next to Add) takes a photo and puts it straight into the open album. Tap “Another one” to take more. The photo is kept on the phone until Google Drive has received it whole: without a network it waits and is sent by itself later (the small number on the button counts those waiting). It is not added to the phone’s Gallery. The video icon next to it films: the video is sent in its original size (on a slow connection it waits, unless you tap “Send now”), and MyMedia proposes to compress it when you open it on a computer. For a long video, film with the phone’s own camera, then import it. It is free.',
        'Scanned papers and documents (PDF, Word, Excel, PowerPoint…): Add accepts them too, and they go into albums like photos. The grid shows their first page and their name; opening one shows the page and the “Open the document” button (all pages, in Google Drive). The “Documents” filter shows only them. MyMedia does not compress, turn or sort them on its own. It is free.',
        'Left menu: your categories and albums are the folders of your Drive. Folders created directly in Drive appear too.',
        'On a computer, the ☰ button at the top closes the albums menu to see the photos larger, and opens it again.',
        'On Android, in Gallery or WhatsApp: Share → MyMedia.',
        'Add a folder from the computer: MyMedia asks "Where should these files go?". By default, into a new album named after the folder (the folder "Stork" becomes the album "Stork"); or straight into the chosen album, no new album. Sub-folders become sub-albums.',
        'In ציפורים (or in "All media"), a 3rd choice: MyMedia files each photo in its species album; those it is not sure about wait in "To classify". "Result" shows where everything will go before uploading.',
        'While uploading, a counter shows the files done out of the total.',
        'Photos open in full quality automatically; the percentage shows the loading.',
        'Rotate a photo: open it, then ⟲ or ⟳ at the top (or select several photos, then Rotate left / right). Rotation does not lose quality; the photo keeps its date, album, species and people. Only JPEG photos can be rotated. MP4 / MOV videos (those from phones) turn the same way, up to 1 GB: the video is downloaded and uploaded again whole, which can take a while.',
        '"Albums" view (the default): photos are grouped album by album. The "Grid" / "Albums" button switches from one view to the other. Your choice is kept on the device.',
        'The thumbnails on screen show first, top to bottom; the next ones are prepared in the background from where you are.',
        'At the bottom of the menu: your Google Drive space (used, free, and MyMedia\'s share).',
        'On a phone, with an album open, its name and the rename, new album and delete buttons are on the first line.',
      ],
    },
    {
      title: 'Install on your phone',
      items: [
        'iPhone: open MyMedia in Safari, tap the Share button (the square with an arrow pointing up), then « Add to Home Screen » and Add. If you do not see it, scroll the list down.',
        'Then open MyMedia from its new icon: it fills the screen, like an app. Sign in to Google once in this icon (it does not share Safari’s sign-in).',
        'On iPhone, Apple does not let you share a photo to MyMedia from Photos or WhatsApp: use the Add button in MyMedia.',
        'Android: open MyMedia in Chrome, menu ⋮ → « Install app » (or « Add to Home screen »). MyMedia then also shows up in Share.',
      ],
    },
    {
      title: 'Automatic classification',
      items: [
        '"To classify": loose photos. MyMedia suggests the most likely album with a percentage; one tap accepts it.',
        '"Classified automatically": what MyMedia filed on its own (85 % or more). Check and correct if needed; every correction teaches it.',
        '"To classify" holds the photos put at the root of MyMedia or in a category that has albums (for example directly in ציפורים).',
        '"Accept N suggestions ≥ 60 %": accepts at once every suggestion MyMedia is sure enough of.',
        '"Classify now": runs recognition again right away on the photos to classify. Useful after creating an album or filing a few photos by hand: the suggestions change without waiting. If the analysis of photos was paused, it resumes too: the photos "Waiting for analysis" are sorted as they are analysed.',
        '"Keep here": the photo stays where it is and is no longer suggested. "To check": MyMedia is not very sure of its suggestion.',
        'In "Classified automatically": "Correct" confirms, "Correct to…" puts it in the right album, "All correct" confirms the whole list.',
        '"Albums" view in "To classify" and "Classified automatically": photos are grouped by proposed album. Tick the whole group (or tap photos one by one), then "Move", "Correct" or 🗑 Delete in one go. The magnifier enlarges a photo.',
        'A file whose name contains an album name (e.g. "נחליאלי לבן.jpg" or "IMG_1234 נחליאלי לבן.jpg") goes straight into that album, without waiting for recognition. If two albums fit, the longest name wins.',
        'A photo that resembles no album, for example a species that has no album yet, is never filed on its own: create the album or choose one.',
        'New album from "To classify": New album button, tap the photos to put in it, then "Create the album with…". The small folder + button of a card does it for one photo.',
        'In a photo\'s information: "New album with this photo" creates the album and puts the photo in it.',
        'From 3 photos in an album, MyMedia can file the next ones on its own.',
        'Analysing photos: the blue pill at the top fills up while MyMedia computes the fingerprint of new photos. A photo not analysed yet stays “Waiting for analysis” in To classify. ⏸ pauses the analysis until the next load. Tap the pill for the statistics: accuracy per album, confusions, albums that need more examples.',
      ],
    },
    {
      title: 'People',
      items: [
        'People → Faces to name: each circle is a group of faces of one person. Give it a name; all their photos, and new ones, get it.',
        '"Is it Noa?": MyMedia asks when it is not sure. Yes or No.',
        'A photo with several people appears for each of them, without copies.',
        'In a person’s window, tick only wrong faces to fix them. For babies and young children, the more you confirm, the better it recognises them.',
        'The "Face recognition is on" window shows only once per Google account, on any device. The setting stays in Settings.',
      ],
    },
    {
      title: 'Compress',
      items: [
        'After a load, MyMedia lists the new big files with size before → after. You tick the ones to compress.',
        'Compress button: on an album, a category or a selection.',
        'The original can be recovered for about 30 days in Drive’s version history (or in the _Originals folder, depending on your settings).',
        'Settings → Compression, "When big new files are found in Drive": about photos and videos added to Drive without Add (Drive app, computer, phone backup). "Show me the list": you choose. "Compress them automatically": MyMedia compresses them on its own, then tells you. "Do nothing": only the Compress button acts.',
        '"Consider photos bigger than 3 MB" (ticked): only new photos above that size are concerned. Unticked: no new photo is concerned, only videos.',
        '"Maximum size (longest side)": a bigger photo is reduced to that size, keeping its shape (6,000 × 4,000 px → 3,000 × 2,000 px). This saves the most space: 2,048 px weighs about half of 3,000 px.',
        '"JPEG quality": the lower the percentage, the lighter the file, but the more flaws show when zooming. 85 %: almost invisible difference; 80 %: lighter, still hard to see.',
        'For a bird photo, roughly: 3,000 px at 85 % ≈ 1 to 2 MB; 2,048 px at 80 % ≈ 400 to 800 KB. Photos from Facebook are already much reduced (about 100 KB). A change of setting applies to the next compressions.',
      ],
    },
    {
      title: 'Find',
      items: [
        'Search: name, description, album, species, person. Accents and Hebrew vowel points are ignored.',
        'Filters: album, origin (camera, WhatsApp, web…), classification, compression, person.',
        'Select (or long press a photo): move, create an album, describe, add a person, compress, delete several files at once. In “To classify” and “Auto”, tapping a photo ticks it directly and the magnifier 🔍 opens it large.',
        'Sort by "Largest" to see what takes space; the size shows on each thumbnail.',
        'Menu → Provenance: photos by Facebook group or by import (folder or ZIP, with the day).',
        'Duplicates (left menu): photos that look alike, in groups. The largest is kept, the others are ticked; « Bin » moves them to Drive\'s bin (can be restored for 30 days), « Not duplicates » stops showing the group. The slider sets the resemblance (95 % by default). Only photos already analysed are compared.',
        'Blurred photos (left menu): photos where nothing is sharp, most blurred first. A sharp bird on a blurred background does not count as blurred. The Severity slider shows more or fewer; « Not blurred » removes a photo from the list.',
        'Only part of the library: first choose an album, a category, a provenance or a person, then Duplicates or Blurred photos; only its photos are looked at (a duplicate whose other copy is elsewhere is shown too, with its album). « All media » at the top widens it to the whole library.',
        'Change the date: in a photo, the pencil next to the date; for several, select them then "Change the date". Set one date for all (without a time, each keeps its own) or shift them (for example -2 hours if the camera clock was wrong). "Back to the original date" undoes it. The file itself is not changed: Google Photos and Drive keep the old date.',
      ],
    },
    {
      title: 'Facebook',
      items: [
        'Add → Facebook export (ZIP): choose the groups. Each photo keeps the post\'s date and text, and goes into the species album when the text names it.',
        'A photo already there in a smaller size is replaced by the ZIP\'s version; the same photo not bigger is a duplicate, skipped.',
      ],
    },
    {
      title: 'Give photos to another account',
      items: [
        'Menu ☰ → Transfer to another account (or Account, your photo at the top right): choose a category or an album (e.g. ציפורים) and the Gmail address, then Send.',
        'By years: choose "Years" and tick, for example, 2019. The photos taken in 2019 go, wherever they are: on the other account each lands in its category and album (created if missing), which hold only 2019. With "Give", your albums keep the other years; until it is accepted, the photos given are gathered on your side in a folder "2019 → address".',
        'The other account opens MyMedia, menu ☰ → Transfer to another account, and clicks Accept. The folder lands at the same place in their MyMedia, with species, texts, dates and people.',
        '"Copy" (chosen at first): the other account gets its own copy and you keep everything; the photos take space on both accounts. "Give": the photos change owner and leave your MyMedia; once accepted, the space is freed on the first account.',
        'Only your own files can be given; MyMedia tells which ones belong to another account.',
      ],
    },
    {
      title: 'Classification models (shop)',
      items: [
        'A model is the album names of a category and the “fingerprints” of its sorted photos, without the photos. It lets another account sort its own photos from the start.',
        '🛒 Shop (at the top, or in the ☰ menu) → Publish my model: choose the category (e.g. ציפורים), a name, your seller name and a price (0 = free). For a price, also give your PayPal account: MyMedia sends your sales there, less its commission, within 7 days of each sale. « My sales » shows what you are owed and what you already received. At most 60 examples per album are sent.',
        'A bought model cannot be resold: the photos it sorted (automatically, through an accepted suggestion, or because they are the same file as one of its examples) are never published in your own models, as long as they stay in the album it chose. Only your own sorting counts, and you certify it by ticking the box before publishing.',
        'To get a model: 🛒 Shop → Get. your photos to classify are compared with its examples, then sorted or suggested in “To classify”. An album of the model is created when a first photo goes into it: no empty albums.',
        'Buying: « Buy with PayPal » opens PayPal\'s payment page, then brings you back to MyMedia, which installs the model. The payment goes to MyMedia, which keeps its commission and passes the rest to the seller; if you cancel, nothing is charged. While PayPal is not plugged in on the server, everything stays free.',
        'A model is bound to the Google account that got it: copied to another account, it is refused. Removing it keeps its albums and your photos.',
      ],
    },
    {
      title: 'MyMedia Pro',
      items: [
        'The free version does the essentials, including duplicates, blurry photos and sharing by a link (anyone with the link sees your MyMedia, without an account). Pro adds: full access to Google Drive (photos added outside MyMedia, import of the files other accounts shared with you, the MyMedia shared with you), sharing with chosen people by their Gmail address (they need Pro too), and sending and receiving a transfer to another account. Importing your own photos from Google Drive and changing the date of photos are free.',
        'Menu ☰ → MyMedia Pro: 1 year for ₪36 (₪3 a month, paid at once, no automatic renewal) or for life for ₪50. You pay on PayPal’s page, which brings you back to MyMedia.',
        'Pro is bound to your Google account: it works on the website and in the Android app, on all your devices.',
      ],
    },
    {
      title: 'Questions',
      items: [
        'Are my photos sent anywhere? No. Only between your device and your own Google Drive. If you publish a classification model, only the fingerprints and album names go to the MyMedia shop.',
        'Where are my names, descriptions, faces? In your Drive, MyMedia folder: mymedia.json, mymedia-faces.json, mymedia-index.*. Your other devices find them there.',
        'Is deleting permanent? No. Files go to the Google Drive trash, recoverable for 30 days.',
        '"Reconnect" banner: the Google connection must be renewed (mostly on iPhone). Your work is kept.',
        'iPhone: the Share menu is not available for MyMedia. Use the Add button.',
        'A new Google account cannot sign in? It must first be added to MyMedia\'s allowed accounts (Google Cloud → test users).',
        'How many photos fit in the free 15 GB? With photos of 100 KB on average, about 150,000. Real example: 652 photos take 61.7 MB, about 95 KB per photo. Photos added at full size from a phone weigh more. The 15 GB are shared with Gmail and Google Photos.',
      ],
    },
  ],
}

const he: HelpContent = {
  title: 'עזרה',
  tagline: 'MyMedia מסדרת, מזהה ומקטינה את התמונות והסרטונים שלך ישירות ב-Google Drive שלך — בלי לשלוח אותם לשום מקום אחר.',
  sections: [
    {
      title: 'MyMedia ב-10 נקודות',
      items: [
        'ספרייה אחת לכל המשפחה: התמונות שלך מסודרות ב-Google Drive שלך, ומשותפות עם בני המשפחה.',
        'סידור לפי אירועים, אנשים, טיולים…: קטגוריות ואלבומים שהם תיקיות אמיתיות ב-Drive.',
        'לומד לזהות פנים ולומד מהאלבומים שלך: מציע את האלבום הנכון לכל תמונה חדשה.',
        'חנות מודלים: יוצרים מודל מיון משלכם (למשל 127 מיני ציפורים של ישראל), מפרסמים אותו בחנות ומוכרים אותו, או מתקינים מודל של מישהו אחר.',
        'ייבוא מכל מקום: WhatsApp והגלריה (שיתוף ← MyMedia), המחשב, דיסק און קי, כרטיס SD, תיקיות שלמות, ייצוא מפייסבוק.',
        'תמונות, סרטונים, PDF ומסמכים מסודרים יחד; תמונות וסרטונים נדחסים כדי לחסוך מקום, וכפילויות מזוהות בזמן ההעלאה.',
        'ניקוי בפעולה אחת: כפילויות, תמונות מטושטשות ותמונות שלא במקומן.',
        'חיפוש מיידי: לפי תאריך, שם, אירוע, אדם, מין או טקסט.',
        'שיתוף עם חברים: אלבום בקישור פשוט, או ספרייה שלמה שמועברת לחשבון אחר.',
        'פרטי ובכל מקום: הניתוח נעשה במכשיר שלך, והתמונות לא יוצאות מה-Drive שלך. Android, iPhone ומחשב, בעברית, בצרפתית ובאנגלית.',
      ],
    },
    {
      title: 'מה מייחד את MyMedia',
      items: [
        'התמונות נשארות שלך. הן נשארות קבצים רגילים בתיקיות של ה-Google Drive שלך. אין פורמט סגור: אם תפסיקו להשתמש ב-MyMedia מחר, הכול נשאר מסודר וקריא.',
        'אין שרת של MyMedia. האפליקציה מדברת ישירות עם ה-Drive שלך. אין חשבון לפתוח, אין מנוי ואין פרסומות. העיקר בחינם; MyMedia Pro (רכישה חד-פעמית) מוסיף כמה כלים.',
        'הבינה נמצאת במכשיר שלך. זיהוי הפנים והלמידה של האלבומים שלך מתבצעים בטלפון או במחשב. הפנים לעולם לא נשלחות לשום שירות.',
        'היא לומדת את הסידור שלך. MyMedia לומדת את האלבומים שלך (למשל אלבום לכל מין של ציפור) ומסדרת תמונות חדשות באותה דרך. היא מראה עד כמה היא בטוחה, ומחליטה לבד רק כשהיא בטוחה.',
        'היא מפנה מקום, בשליטה שלך. מוצגת לך רשימה של הקבצים הגדולים עם הגודל לפני ← אחרי, ואת/ה בוחר/ת. התאריך, המצלמה והמיקום (GPS) נשמרים.',
        'התאריך האמיתי של כל תמונה. הוא נקרא מהתמונה, מהסרטון או משם הקובץ, גם כשהעתקה ל-Drive איבדה אותו.',
        'אפליקציה אחת לכל המכשירים: טלפון אנדרואיד, אייפון ומחשב. היא מתוכננת לעברית (מימין לשמאל), לצרפתית ולאנגלית.',
      ],
    },
    {
      title: 'מתחילים',
      items: [
        'טעינת קבצים חדשים: קורא את מה שהשתנה בתיקיית MyMedia ב-Drive. במצב אוטומטי זה קורה גם לבד כל 15 דקות.',
        'הוספה: העלאת תמונות וסרטונים מהמכשיר, מדיסק און קי או מכרטיס SD. הקבצים שומרים על התאריך האמיתי, נדחסים לפני ההעלאה, וכפילויות מזוהות. ״תיקייה חדשה״ יוצרת במקום את התיקייה שאליה הם ייכנסו.',
        'בטלפון, כפתור המצלמה (ליד הוספה) מצלם תמונה ומכניס אותה ישר לאלבום הפתוח. הקישו „עוד אחת” כדי להמשיך לצלם. התמונה נשמרת בטלפון עד ש-Google Drive קיבל אותה במלואה: בלי רשת היא ממתינה ונשלחת לבד אחר כך (המספר הקטן על הכפתור סופר את הממתינות). היא לא נוספת לגלריה של הטלפון. סמל הווידאו שלידו מצלם סרטונים: הסרטון נשלח בגודלו המקורי (בחיבור איטי הוא ממתין, אלא אם מקישים „לשלוח עכשיו”), ו-MyMedia מציעה לדחוס אותו כשפותחים אותה במחשב. לסרטון ארוך עדיף לצלם במצלמה של הטלפון ואז לייבא. זה בחינם.',
        'מסמכים ונייר סרוק (PDF‏, Word‏, Excel‏, PowerPoint…): גם אותם אפשר להוסיף, והם נכנסים לאלבומים כמו תמונות. ברשת רואים את העמוד הראשון ואת השם; בפתיחה רואים את העמוד ואת הכפתור „פתיחת המסמך” (כל העמודים, ב-Google Drive). המסנן „מסמכים” מראה רק אותם. MyMedia לא דוחסת, לא מסובבת ולא ממיינת אותם לבד. זה בחינם.',
        'התפריט הצדדי: הקטגוריות והאלבומים הם התיקיות של ה-Drive שלך. גם תיקיות שנוצרו ישירות ב-Drive מופיעות.',
        'במחשב, הכפתור ☰ למעלה סוגר את תפריט האלבומים כדי לראות את התמונות בגדול, ופותח אותו שוב.',
        'באנדרואיד, בגלריה או בוואטסאפ: שיתוף ← MyMedia.',
        'הוספת תיקייה מהמחשב: MyMedia שואלת "לאן להכניס את הקבצים?". כברירת מחדל, לאלבום חדש בשם התיקייה (התיקייה "חסידה" הופכת לאלבום "חסידה"); או ישר לאלבום שנבחר, בלי אלבום חדש. תתי-התיקיות הופכות לתתי-אלבומים.',
        'בציפורים (או ב"כל המדיה") יש אפשרות שלישית: MyMedia ממיינת כל תמונה לאלבום של המין שלה; אלה שהיא לא בטוחה לגביהן מחכות ב"למיון". "התוצאה" מראה לאן ילך כל דבר לפני ההעלאה.',
        'בזמן ההעלאה, מונה מראה כמה קבצים טופלו מתוך הסך הכול.',
        'התמונות נפתחות באיכות מלאה אוטומטית; האחוז מראה את הטעינה.',
        'סיבוב תמונה: פתחו אותה ולחצו ⟲ או ⟳ למעלה (או בחרו כמה תמונות ואז סיבוב שמאלה / ימינה). הסיבוב לא פוגע באיכות; התמונה שומרת על התאריך, האלבום, המין והאנשים שלה. אפשר לסובב רק תמונות JPEG. סרטוני MP4 / MOV (של הטלפונים) מסתובבים באותה דרך, עד 1 GB: הסרטון מורד ומועלה מחדש בשלמותו, וזה יכול לקחת זמן.',
        'תצוגת "אלבומים" (ברירת המחדל): התמונות מקובצות אלבום אחרי אלבום. הכפתור "רשת" / "אלבומים" עובר מתצוגה לתצוגה. הבחירה נשמרת במכשיר.',
        'התמונות הממוזערות שעל המסך מופיעות ראשונות, מלמעלה למטה; הבאות מוכנות ברקע החל מהמקום שבו אתם נמצאים.',
        'בתחתית התפריט: המקום ב-Google Drive (בשימוש, פנוי, והחלק של MyMedia).',
        'בטלפון, כשאלבום פתוח, השם שלו והכפתורים עריכה, אלבום חדש ומחיקה נמצאים בשורה הראשונה.',
      ],
    },
    {
      title: 'התקנה בטלפון',
      items: [
        'אייפון: פתחו את MyMedia ב־Safari, הקישו על כפתור השיתוף (הריבוע עם החץ למעלה), ואז « הוספה למסך הבית » ו«הוספה». אם אינכם רואים אותו, גללו את הרשימה למטה.',
        'אחר כך פתחו את MyMedia מהסמל החדש: הוא נפתח במסך מלא, כמו אפליקציה. התחברו ל־Google פעם אחת דרך הסמל הזה (הוא לא משתמש בחיבור של Safari).',
        'באייפון, Apple לא מאפשרת לשתף תמונה ל־MyMedia מתוך תמונות או WhatsApp: השתמשו בכפתור הוספה בתוך MyMedia.',
        'אנדרואיד: פתחו את MyMedia ב־Chrome, תפריט ⋮ ← « התקנת האפליקציה » (או « הוספה למסך הבית »). כך MyMedia מופיע גם בתפריט השיתוף.',
      ],
    },
    {
      title: 'מיון אוטומטי',
      items: [
        '"למיון": תמונות שלא בתיקייה. MyMedia מציעה את האלבום הסביר ביותר עם אחוז ביטחון; לחיצה אחת מאשרת.',
        '"מוינו אוטומטית": מה ש-MyMedia סידרה לבד (85% ומעלה). כדאי לבדוק ולתקן במידת הצורך; כל תיקון מלמד אותה.',
        '"למיון" כולל את התמונות שהונחו בשורש של MyMedia או בקטגוריה שיש בה אלבומים (למשל ישירות בציפורים).',
        '"אישור N הצעות ≥ 60%": מאשר בבת אחת את כל ההצעות ש-MyMedia בטוחה בהן מספיק.',
        '"מיון עכשיו": מפעיל מחדש מיד את הזיהוי על התמונות שלמיון. שימושי אחרי יצירת אלבום או מיון כמה תמונות ביד: ההצעות משתנות בלי לחכות. אם ניתוח התמונות הושהה, הוא גם ממשיך: התמונות "ממתין לניתוח" ממוינות תוך כדי.',
        '"להשאיר כאן": התמונה נשארת במקומה ולא תוצע יותר. "לבדיקה": MyMedia לא בטוחה מאוד בהצעה שלה.',
        'ב"מוינו אוטומטית": "נכון" מאשר, "תיקון אל…" מעביר לאלבום הנכון, "הכול נכון" מאשר את כל הרשימה.',
        'תצוגת "אלבומים" ב"למיון" וב"מוינו אוטומטית": התמונות מקובצות לפי האלבום המוצע. סמנו את כל הקבוצה (או הקישו על תמונות אחת-אחת) ואז "העברה", "נכון" או 🗑 מחיקה בפעם אחת. הזכוכית המגדלת מגדילה תמונה; "חדש?" מסמן תמונה שלא דומה לאף אלבום.',
        'קובץ שהשם שלו מכיל שם של אלבום (למשל "נחליאלי לבן.jpg" או "IMG_1234 נחליאלי לבן.jpg") נכנס ישר לאלבום הזה, בלי לחכות לזיהוי. אם שני אלבומים מתאימים, השם הארוך יותר קובע.',
        'תמונה שלא דומה לאף אלבום, למשל מין שעוד אין לו אלבום, אף פעם לא מועברת לבד: יוצרים את האלבום או בוחרים אחד.',
        'אלבום חדש מ"למיון": כפתור אלבום חדש, נוגעים בתמונות שייכנסו אליו, ואז "צור אלבום עם…". כפתור התיקייה + הקטן בכרטיס עושה זאת לתמונה אחת.',
        'בפרטי תמונה: "אלבום חדש עם התמונה" יוצר את האלבום ומכניס אליו את התמונה.',
        'מ-3 תמונות באלבום, MyMedia יכולה לסדר לבד את הבאות.',
        'ניתוח תמונות: הכדור הכחול למעלה מתמלא בזמן ש-MyMedia מחשבת את טביעת האצבע של התמונות החדשות. תמונה שעוד לא נותחה מופיעה כ„ממתין לניתוח” ב„למיון”. ⏸ משהה את הניתוח עד הטעינה הבאה. נוגעים בכדור לסטטיסטיקה: דיוק לכל אלבום, בלבולים, אלבומים שחסרות בהם דוגמאות.',
      ],
    },
    {
      title: 'אנשים',
      items: [
        'אנשים ← פנים לתת להן שם: כל עיגול הוא קבוצת פנים של אדם אחד. נותנים לה שם, וכל התמונות שלו, גם החדשות, מקבלות אותו.',
        '"האם זה נועה?": MyMedia שואלת כשהיא לא בטוחה. כן או לא.',
        'תמונה עם כמה אנשים מופיעה אצל כל אחד מהם, בלי העתקה.',
        'בחלון של אדם מסמנים רק פנים שגויות כדי לתקן. אצל תינוקות וילדים קטנים, ככל שמאשרים יותר, הזיהוי משתפר.',
        'החלון "זיהוי הפנים פעיל" מופיע פעם אחת בלבד לכל חשבון Google, בכל מכשיר. ההגדרה נשארת בהגדרות.',
      ],
    },
    {
      title: 'דחיסה',
      items: [
        'אחרי טעינה, MyMedia מציגה את הקבצים הגדולים החדשים עם הגודל לפני ← אחרי. מסמנים את אלה שרוצים לדחוס.',
        'כפתור דחיסה: על אלבום, קטגוריה או בחירה.',
        'אפשר לשחזר את המקור כ-30 יום בהיסטוריית הגרסאות של Drive (או בתיקייה ‎_Originals, לפי ההגדרות).',
        'הגדרות ← דחיסה, "כשמגיעים ל-Drive קבצים חדשים גדולים": נוגע לתמונות ולסרטונים שנוספו ל-Drive בלי הכפתור הוספה (אפליקציית Drive, מחשב, גיבוי הטלפון). "להציג לי את הרשימה": אתם בוחרים. "לדחוס אותם אוטומטית": MyMedia דוחסת לבד ומודיעה. "לא לעשות כלום": רק הכפתור דחיסה פועל.',
        '"תמונות הגדולות מ-3 MB" (מסומן): רק תמונות חדשות מעל הגודל הזה. לא מסומן: אף תמונה חדשה, רק סרטונים.',
        '"גודל מרבי (הצלע הארוכה)": תמונה גדולה יותר מוקטנת לגודל הזה בלי לשנות את הצורה (6,000 × 4,000 פיקסלים ← 3,000 × 2,000). זה מה שחוסך הכי הרבה מקום: 2,048 פיקסלים שוקל בערך חצי מ-3,000.',
        '"איכות JPEG": ככל שהאחוז נמוך יותר, הקובץ קל יותר, אבל רואים יותר פגמים בהגדלה. 85%: הבדל כמעט בלתי נראה; 80%: קל יותר, עדיין קשה לראות.',
        'בערך, לתמונת ציפור: 3,000 פיקסלים ב-85% ≈ 1 עד 2 MB; 2,048 פיקסלים ב-80% ≈ 400 עד 800 KB. תמונות מפייסבוק כבר מוקטנות מאוד (כ-100 KB). שינוי הגדרה חל על הדחיסות הבאות.',
      ],
    },
    {
      title: 'חיפוש',
      items: [
        'חיפוש: שם, תיאור, אלבום, מין, אדם. הניקוד והאותיות הגדולות לא משנים.',
        'סינון: אלבום, מקור (מצלמה, וואטסאפ, אינטרנט…), מיון, דחיסה, אדם.',
        'בחירה (או לחיצה ארוכה על תמונה): העברה, יצירת אלבום, תיאור, הוספת אדם, דחיסה ומחיקה של כמה קבצים בבת אחת. ב„למיון” וב„מוינו אוטומטית”, נגיעה בתמונה מסמנת אותה ישירות וזכוכית המגדלת 🔍 פותחת אותה בגדול.',
        'מיון לפי "הגדולים ביותר" כדי לראות מה תופס מקום; הגודל מופיע על כל תמונה ממוזערת.',
        'תפריט ← מקור: תמונות לפי קבוצת פייסבוק או לפי ייבוא (תיקייה או ZIP, עם היום).',
        'כפילויות (בתפריט הצד): תמונות דומות, בקבוצות. הגדולה ביותר נשמרת והאחרות מסומנות; « לפח » מעביר אותן לפח של Drive (אפשר לשחזר במשך 30 יום), « לא כפילויות » מפסיק להציג את הקבוצה. הסרגל קובע את רמת הדמיון (95% כברירת מחדל). רק תמונות שכבר נותחו מושוות.',
        'תמונות מטושטשות (בתפריט הצד): תמונות שאין בהן שום דבר חד, המטושטשת ביותר ראשונה. ציפור חדה על רקע מטושטש לא נחשבת מטושטשת. סרגל החומרה מציג יותר או פחות; « לא מטושטשת » מוציא תמונה מהרשימה.',
        'רק בחלק מהספרייה: בחרו קודם אלבום, קטגוריה, מקור או אדם, ואז כפילויות או תמונות מטושטשות; רק התמונות שלו נבדקות (כפילות שהעותק השני שלה נמצא במקום אחר מוצגת גם היא, עם האלבום שלה). « כל המדיה » למעלה מרחיב לכל הספרייה.',
        'שינוי התאריך: בתמונה, העיפרון ליד התאריך; לכמה תמונות, בוחרים אותן ואז „שינוי התאריך”. קובעים תאריך אחד לכולן (בלי שעה, כל אחת שומרת את שלה) או מזיזים אותן (למשל ‎-2 שעות אם השעון של המצלמה היה שגוי). „חזרה לתאריך המקורי” מבטל. הקובץ עצמו לא משתנה: Google Photos ו-Drive שומרים את התאריך הישן.',
      ],
    },
    {
      title: 'פייסבוק',
      items: [
        'הוספה ← ייצוא מפייסבוק (ZIP): בוחרים את הקבוצות. כל תמונה שומרת את התאריך והטקסט של הפוסט, ונכנסת לאלבום המין כשהטקסט מזכיר אותו.',
        'תמונה שכבר קיימת בגודל קטן יותר מוחלפת בגרסה מה-ZIP; אותה תמונה שאינה גדולה יותר היא כפילות ומדולגת.',
      ],
    },
    {
      title: 'מסירת תמונות לחשבון אחר',
      items: [
        'תפריט ☰ ← העברה לחשבון אחר (או חשבון, התמונה שלכם למעלה): בוחרים קטגוריה או אלבום (למשל ציפורים) ואת כתובת ה-Gmail, ואז שליחה.',
        'לפי שנים: בוחרים „שנים” ומסמנים למשל 2019. התמונות שצולמו ב-2019 נשלחות, איפה שהן: בחשבון השני כל אחת מגיעה לקטגוריה ולאלבום שלה (נוצרים אם חסרים), שמכילים רק את 2019. ב„מסירה” האלבומים שלך שומרים את שאר השנים; עד הקבלה, התמונות הנמסרות מקובצות אצלך בתיקייה „2019 → כתובת”.',
        'החשבון השני פותח את MyMedia, תפריט ☰ ← העברה לחשבון אחר, ולוחץ לקבל. התיקייה מגיעה לאותו מקום ב-MyMedia שלו, עם המינים, הטקסטים, התאריכים והאנשים.',
        '„העתקה” (הבחירה ההתחלתית): החשבון השני מקבל עותק משלו והכול נשאר אצלך; התמונות תופסות מקום בשני החשבונות. „מסירה”: הבעלים של התמונות משתנה והן יוצאות מה-MyMedia שלך; אחרי הקבלה, המקום מתפנה בחשבון הראשון.',
        'אפשר למסור רק קבצים שלך; MyMedia מציינת אילו שייכים לחשבון אחר.',
      ],
    },
    {
      title: 'מודלים למיון (חנות)',
      items: [
        'מודל הוא שמות האלבומים של קטגוריה ו„טביעות האצבע” של התמונות הממוינות בה, בלי התמונות. הוא מאפשר לחשבון אחר למיין את התמונות שלו כבר מההתחלה.',
        '🛒 חנות (למעלה, או בתפריט ☰) ← פרסום המודל שלי: בוחרים קטגוריה (למשל ציפורים), שם, שם מוכר ומחיר (0 = חינם). כשיש מחיר, מציינים גם חשבון PayPal: MyMedia מעבירה אליו את המכירות, פחות העמלה שלה, תוך 7 ימים מכל מכירה. «המכירות שלי» מראה מה מגיע לך ומה כבר התקבל. נשלחות עד 60 דוגמאות לכל אלבום.',
        'מודל שנקנה אי אפשר למכור מחדש: התמונות שהוא מיין (אוטומטית, בהצעה שאושרה, או כי זה אותו קובץ כמו אחת הדוגמאות שלו) לעולם לא מתפרסמות במודלים שלכם, כל עוד הן נשארות באלבום שהוא בחר. רק המיון שלכם נחשב, ואתם מאשרים זאת בסימון התיבה לפני הפרסום.',
        'כדי לקבל מודל: 🛒 חנות ← קבלה. התמונות למיון מושוות לדוגמאות שלו, וממוינות או מוצעות ב„למיון”. אלבום של המודל נוצר כשתמונה ראשונה מסודרת בו: בלי אלבומים ריקים.',
        'קנייה: «קנייה ב-PayPal» פותחת את דף התשלום של PayPal, ואז מחזירה ל-MyMedia, שמתקינה את המודל. התשלום עובר ל-MyMedia, ששומרת את העמלה שלה ומעבירה את השאר למוכר; ביטול לא מחייב דבר. כל עוד PayPal לא מחובר בשרת, הכול נשאר בחינם.',
        'מודל קשור לחשבון Google שקיבל אותו: אם מעתיקים אותו לחשבון אחר, הוא נדחה. הסרתו משאירה את האלבומים ואת התמונות שלכם.',
      ],
    },
    {
      title: 'MyMedia Pro',
      items: [
        'הגרסה החינמית עושה את העיקר, כולל כפילויות, תמונות מטושטשות ושיתוף בקישור (כל מי שיש לו את הקישור רואה את ה-MyMedia שלך, בלי חשבון). Pro מוסיף: גישה מלאה ל-Google Drive (תמונות שנוספו מחוץ ל-MyMedia, ייבוא קבצים שחשבונות אחרים שיתפו איתך, ספריות MyMedia ששותפו איתך), שיתוף עם אנשים נבחרים לפי כתובת Gmail (גם להם נדרש Pro), ושליחה וקבלה של העברה לחשבון אחר. ייבוא התמונות שלך מ-Google Drive ושינוי התאריך של תמונות הם בחינם.',
        'תפריט ☰ ← MyMedia Pro: שנה ב-36 ₪ (3 ₪ לחודש, בתשלום אחד, ללא חידוש אוטומטי) או לכל החיים ב-50 ₪. התשלום בדף של PayPal, שמחזיר אותך ל-MyMedia.',
        'Pro מקושר לחשבון Google שלך: הוא עובד באתר ובאפליקציית Android, בכל המכשירים שלך.',
      ],
    },
    {
      title: 'שאלות נפוצות',
      items: [
        'האם התמונות שלי נשלחות לאנשהו? לא. רק בין המכשיר שלך ל-Google Drive שלך. אם מפרסמים מודל למיון, רק טביעות האצבע ושמות האלבומים נשלחים לחנות של MyMedia.',
        'איפה נשמרים השמות, התיאורים והפנים? ב-Drive שלך, בתיקיית MyMedia: mymedia.json, mymedia-faces.json, mymedia-index.*. המכשירים האחרים שלך מוצאים אותם שם.',
        'האם מחיקה היא סופית? לא. הקבצים עוברים לאשפה של Google Drive וניתנים לשחזור במשך 30 יום.',
        'הודעת "התחברות מחדש": יש לחדש את החיבור ל-Google (בעיקר באייפון). העבודה שלך נשמרת.',
        'אייפון: תפריט השיתוף לא זמין ל-MyMedia. יש להשתמש בכפתור הוספה.',
        'חשבון Google חדש לא מצליח להתחבר? צריך קודם להוסיף אותו לרשימת החשבונות המורשים של MyMedia (Google Cloud ← משתמשי בדיקה).',
        'כמה תמונות נכנסות ב-15 ג\'יגה החינמיים? עם תמונות של 100 קילובייט בממוצע, בערך 150,000. דוגמה אמיתית: 652 תמונות תופסות 61.7 מגה, כלומר כ-95 קילובייט לתמונה. תמונות שנוספו בגודל המקורי מהטלפון שוקלות יותר. ה-15 ג\'יגה משותפים עם Gmail ו-Google Photos.',
      ],
    },
  ],
}

export const HELP: Record<Language, HelpContent> = { fr, en, he }
