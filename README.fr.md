<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo.svg" alt="doc-assistant" height="64">
  </picture>
</h1>

**Des réponses que vous pouvez vérifier.**

[English](README.md) · **Français**

Assistant qui répond aux questions à partir de vos documents, en citant ses sources. Le code ne dépend d'aucun domaine : tout ce qui est propre au vôtre se règle dans `config/assistant.json` et dans l'en-tête des documents.

Fastify 5 et TypeScript exécuté directement par Node 24, PostgreSQL avec pgvector, Vue 3 et Nuxt UI.

## Démarrer en local

L'application est faite de deux programmes, à garder ouverts chacun dans son terminal :

```mermaid
flowchart LR
  N[Navigateur] -- "localhost:5173" --> W["Interface (dossier web/)<br>npm run dev:web"]
  W -- "adresses /api" --> S["Serveur (dossier src/)<br>npm run dev:server, port 3000"]
  S --> B[(PostgreSQL + pgvector<br>port 5432)]
  S --> I[API du modèle d'IA]
```

- **Le serveur** cherche dans les documents, interroge l'IA et gère les comptes. Lui seul lit le fichier `.env` et connaît la clé d'API.
- **L'interface** affiche les pages et transmet au serveur les adresses en `/api`. Elle n'a rien à configurer.

Vous n'ouvrez donc qu'une adresse dans le navigateur : <http://localhost:5173>.

### Avant de commencer

| Il vous faut | Pour vérifier |
| --- | --- |
| [Node.js](https://nodejs.org) 24 ou plus | `node --version` |
| PostgreSQL, démarré, avec l'extension [pgvector](https://github.com/pgvector/pgvector#installation) 0.5 ou plus ; 0.8 ou plus conseillé, pour que la recherche reste rapide sur un grand corpus | étape 2 |
| Une clé d'API OpenAI, ou d'un service compatible | l'usage est facturé par le fournisseur |

Sauf indication contraire, lancez les commandes à la racine du projet.

### Première installation

**1. Récupérer le projet et ses dépendances**

```bash
git clone https://github.com/rongeb/doc-assistant.git
cd doc-assistant
npm install
```

Un seul `npm install` suffit : il installe le serveur et l'interface.

**2. Créer la base de données.** Connectez-vous à PostgreSQL en superutilisateur, avec `psql -U postgres` (sous Windows : « SQL Shell (psql) » dans le menu Démarrer), puis exécutez :

```sql
CREATE ROLE doc_assistant LOGIN PASSWORD 'choisissez_un_mot_de_passe';
CREATE DATABASE doc_assistant OWNER doc_assistant;
\connect doc_assistant
CREATE EXTENSION vector;
```

L'extension se crée *dans* la nouvelle base, d'où le `\connect`. Pour cette base locale, un mot de passe fait de lettres et de chiffres évite d'avoir à encoder des caractères comme `@`, `#` ou `/` dans l'adresse de connexion.

**3. Configurer le serveur.** Copiez le fichier d'exemple :

```bash
cp .env.example .env
```

Dans `.env`, complétez deux lignes et gardez les autres telles quelles :

```ini
DATABASE_URL=postgres://doc_assistant:choisissez_un_mot_de_passe@localhost:5432/doc_assistant
OPENAI_API_KEY=votre_clé
```

`.env` contient vos secrets : Git l'ignore, ne le partagez pas.

**4. Préparer la base**

```bash
npm run db:init
npm run corpus:index
```

`db:init` crée les tables et affiche `Database ready`. `corpus:index` envoie le document d'exemple au modèle d'embedding et affiche `1 indexed, 0 unchanged, 0 error(s)` : c'est aussi le premier essai de votre clé d'API.

Si vos documents ne sont pas en français, voyez d'abord « Langue des documents » dans [Adapter à votre domaine](#adapter-à-votre-domaine).

**5. Démarrer le serveur**, dans un premier terminal

```bash
npm run dev:server
```

Il est prêt à la ligne `Server listening at http://127.0.0.1:3000`. Ouvrez <http://localhost:3000/api/health> : `{"status":"ok"}` confirme que le serveur répond et qu'il atteint la base.

**6. Démarrer l'interface**, dans un second terminal

```bash
npm run dev:web
```

Ouvrez <http://localhost:5173>, choisissez FR en haut de la page (l'interface démarre en anglais) et cliquez sur la question suggérée « Combien de temps puis-je garder un livre ? ». Les visiteurs n'ont pas besoin de compte.

**7. Créer le premier administrateur**, dans un troisième terminal, les deux autres restant ouverts

```bash
npm run admin:create -- vous@exemple.fr "Votre nom"
```

Ouvrez le lien affiché pour choisir votre mot de passe (15 caractères au moins). Vous accédez alors aux documents, aux comptes et au contrôle qualité.

### Les fois suivantes

PostgreSQL étant démarré, il suffit de `npm run dev:server` et `npm run dev:web`, dans deux terminaux. `Ctrl+C` arrête chacun d'eux.

| Vous avez… | Il faut… |
| --- | --- |
| modifié `src/` | rien : le serveur redémarre seul |
| modifié `web/src/` | rien : la page se met à jour seule |
| modifié `.env` ou `config/assistant.json` | arrêter et relancer `dev:server` |
| récupéré une nouvelle version du projet | relancer `npm install`, puis `npm run db:init` (vos données sont conservées ; les anciens thèmes deviennent des catégories) |

### En cas de problème

| Ce que vous voyez | Cause et solution |
| --- | --- |
| `env must have required property '…'` | La variable manque : `.env` est absent, ou n'est pas à la racine du projet. |
| `ECONNREFUSED` pendant `db:init` | PostgreSQL n'est pas démarré, ou son port n'est pas celui de `DATABASE_URL`. |
| `password authentication failed` | Le nom ou le mot de passe de `DATABASE_URL` ne correspond pas à celui de l'étape 2. |
| `extension "vector" is not available` | pgvector n'est pas installé sur ce serveur PostgreSQL. |
| `permission denied to create extension "vector"` | Exécutez `CREATE EXTENSION vector;` en superutilisateur, dans la base `doc_assistant`. |
| `OPENAI_BASE_URL must be a full address` | Laissez cette ligne vide pour OpenAI ; sinon, l'adresse commence par `https://`. |
| `/api/health` répond une erreur | Le serveur tourne, mais n'atteint pas la base : vérifiez PostgreSQL et `DATABASE_URL`. |
| La page s'affiche, mais tout échoue | Le serveur est arrêté : regardez le terminal de `dev:server`. |
| La connexion est refusée alors que le mot de passe est bon | L'adresse du navigateur doit être exactement celle de `PUBLIC_URL` : `localhost`, et non `127.0.0.1`, avec le même port. |
| `EADDRINUSE` au démarrage du serveur | Le port 3000 est pris. Mettez par exemple `PORT=3001` dans `.env` et indiquez-le à l'interface : `API_URL=http://127.0.0.1:3001 npm run dev:web` (PowerShell : `$env:API_URL="http://127.0.0.1:3001"; npm run dev:web`). |

## Comptes et rôles

Les visiteurs posent leurs questions sans compte. Les autres écrans demandent une connexion :

| Action | Contributeur | Administrateur |
| --- | --- | --- |
| Déposer un fichier, corriger ses brouillons, les soumettre | Oui | Oui |
| Voir et corriger les dépôts des autres | Non | Oui |
| Valider ou refuser avec un motif | Non | Oui |
| Archiver, rétablir ou supprimer un document publié | Non | Oui |
| Gérer les catégories | Non | Oui |
| Lancer le contrôle qualité et gérer ses questions | Non | Oui |
| Gérer les comptes | Non | Oui |

Il n'y a pas d'inscription libre : un administrateur crée le compte (écran `/users`), et la personne reçoit un lien valable 3 jours, une seule fois. Elle y choisit un mot de passe, ou relie son compte Google ou Microsoft si cette option est activée. Sans `SMTP_URL`, le lien s'affiche à l'écran et l'administrateur le transmet lui-même ; il en va de même pour un mot de passe oublié.

### Connexion Google et Microsoft (en option)

Par défaut, seule la connexion par e-mail et mot de passe est proposée. Chaque fournisseur s'active séparément :

1. Créez une application web chez le fournisseur et déclarez l'adresse de retour.
2. Dans `.env`, renseignez `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`, puis passez `GOOGLE_LOGIN` à `true` (ou les variables `MICROSOFT_…`).
3. Redémarrez le serveur : le bouton apparaît. S'il manque l'identifiant ou le secret, le serveur refuse de démarrer et le dit.

| Fournisseur | Où | Adresse de retour |
| --- | --- | --- |
| Google | [Google Cloud](https://console.cloud.google.com/apis/credentials), identifiant client OAuth « Application Web » | `<PUBLIC_URL>/api/auth/oidc/google/callback` |
| Microsoft | [Entra ID](https://entra.microsoft.com), inscription d'application, plateforme « Web » | `<PUBLIC_URL>/api/auth/oidc/microsoft/callback` |

`MICROSOFT_TENANT` limite la connexion à votre organisation.

Remettre l'option à `false` masque le bouton et bloque ce mode de connexion. Les personnes qui n'avaient pas de mot de passe en choisissent alors un par « mot de passe oublié » (avec `SMTP_URL`) ou par un nouveau lien demandé à un administrateur ; les sessions déjà ouvertes durent jusqu'à leur terme (12 heures au plus).

### Ce qui protège les comptes

- **Mots de passe** : seule leur empreinte Argon2id est stockée (64 Mio, 3 passes, sel aléatoire par mot de passe). 15 caractères au moins, refus des mots de passe divulgués.
- **Essais** : 10 par minute et par adresse IP ; après 10 échecs de suite, le compte est bloqué 15 minutes. La réponse ne dit jamais si le compte existe.
- **Sessions** : 12 heures, cookie `HttpOnly`, `Secure`, `SameSite=Strict`. La base ne contient que l'empreinte des jetons et des liens. Changer de mot de passe, de rôle ou désactiver un compte ferme ses sessions.
- **Google et Microsoft** : OpenID Connect avec PKCE, `state` et `nonce`. Un compte externe n'est reconnu que s'il a été relié par une invitation, jamais d'après son adresse e-mail.
- **Autres sites** : toute écriture dont l'origine n'est pas `PUBLIC_URL` est refusée. `https` est obligatoire hors `localhost`.
- **Historique** : connexions, échecs, comptes et validations sont dans la table `events`.

Il n'y a pas de second facteur pour la connexion par mot de passe ; Google et Microsoft appliquent celui du compte de la personne.

## Ajouter des documents

1. **Déposer.** Sur l'écran `/documents`, un fichier Word, Excel, PDF, HTML ou Markdown est converti en Markdown, en brouillon. Pour une page web publique, donnez simplement son adresse : le serveur la télécharge et garde le lien, affiché ensuite avec la source.
2. **Relire.** Le texte d'origine et le texte converti sont côte à côte. Les alertes signalent les montants et durées modifiés, les titres absents, les blocs trop longs et les tableaux irréguliers. Corrigez, puis soumettez.
3. **Valider.** Un administrateur valide ou refuse. **La validation indexe aussitôt le document** ; si l'indexation échoue, rien n'est publié et l'ancienne version reste en service.

Un document publié peut être modifié ou remplacé : la nouvelle version suit le même circuit. Le fichier d'origine de chaque version est conservé en base.

L'écran `/documents` a trois onglets : à valider, publiés, brouillons et historique. « Rechercher un document » cherche dans tous les états, par titre ou nom de fichier ; « Guide de bonnes pratiques » explique, exemples à l'appui, ce qui rend un document facile à exploiter.

- **Archiver** retire un document des réponses ; il peut être rétabli. **Supprimer** est définitif : le document, toutes ses versions et les fichiers d'origine. L'historique garde qui a supprimé quoi.
- **L'approbation automatique** est désactivée au départ. Chaque administrateur peut l'activer dans « Mon compte » : ses propres dépôts sont alors publiés dès qu'il les soumet, à condition qu'aucune alerte ne soit signalée. Les dépôts des autres attendent toujours un administrateur.

### Catégories

Les administrateurs gèrent la liste sur l'écran `/categories`. Un document va dans « Général », sauf si une autre catégorie est choisie au dépôt ou à la relecture. Dès que les documents publiés couvrent deux catégories, un menu apparaît au-dessus de la question : « Général », choisi par défaut, cherche dans tous les documents, quelle que soit leur catégorie ; toute autre catégorie limite la recherche à ses propres documents. Le choix est retenu dans le navigateur.

- Renommer s'applique aussitôt à tous les documents, sans nouvelle validation ni coût d'IA. Supprimer une catégorie range d'abord ses documents dans une autre : c'est aussi la façon de fusionner des doublons.
- « Général » existe toujours ; son nom en base est `general`. Un document rangé dans « Général » n'est donc trouvé que par une question posée dans « Général ». Les majuscules ne comptent pas : `java` et `Java` sont la même catégorie.
- Changer la catégorie d'un seul document publié passe par une nouvelle version, comme toute modification.
- Une section citée dans « Sections liées » est jointe à la réponse même si elle est dans une autre catégorie.
- C'est un critère de recherche, pas un droit d'accès : tous les visiteurs voient toutes les catégories.

### Déposer un fichier Markdown

- Le texte est gardé tel quel, sauf les titres, qui changent de niveau, et les tableaux, qui reçoivent des barres au bord s'ils n'en ont pas. Un titre unique en `#` devient `##` et donne son nom au document ; s'il y en a plusieurs, tous les titres descendent d'un niveau.
- L'en-tête YAML éventuel est retiré, et seul son `title` est repris : le statut, la catégorie et la validation se décident dans l'interface.
- Les images ne sont pas lues, et les liens vers d'autres fichiers ne mènent nulle part.

### Importer une page par son adresse

- La page est copiée une fois : si elle change en ligne, utilisez « Remplacer » sur le document publié et redonnez son adresse.
- Les pages qui demandent une connexion ne sont pas accessibles, et le texte ajouté par JavaScript est absent. Dans ces cas, enregistrez la page en `.html` et déposez le fichier.
- Le serveur n'accepte que `http` et `https`, sur les ports habituels, et refuse les adresses internes ou réservées, y compris après une redirection. Limites : 5 Mo, 15 secondes, 10 imports par minute.

### Documents longs ou piégés

Le serveur convertit et découpe les documents dans deux processus séparés (`src/ingestion/processor.ts`) : il continue de répondre pendant ce temps, et un fichier piégé ne peut ni le bloquer ni l'arrêter.

- Au-delà de `CONVERSION_TIMEOUT_SECONDS` (30 par défaut, de 1 à 600) ou de 1 Go de mémoire, le document est refusé et rien n'est enregistré ni publié. Le temps d'attente ne compte pas.
- Un fichier peut peser 20 Mo, mais son texte est limité à 500 000 caractères (environ 170 pages) : au-delà, il est refusé dès le dépôt, avant tout brouillon. Séparez-le, par exemple par chapitre.
- Dix documents au plus attendent leur tour ; ensuite, l'interface demande de réessayer.
- Les commandes `convert`, `import-site` et `corpus:index` travaillent directement, sans ces limites.

### Importer en masse

Les commandes suivantes passent par des fichiers du dossier `corpus`, sans circuit de validation dans l'interface : celui qui passe `status` à `approved` dans l'en-tête en est responsable.

1. `npm run convert -- fichier.docx`, ou `npm run import-site -- https://exemple.fr/sitemap.xml "/aide/"`.
2. Relisez, complétez l'en-tête et passez `status` à `approved`. Une alerte sans gravité se recopie dans `accepted_alerts`.
3. `npm run corpus:check`, puis `npm run corpus:index`. Seuls les documents modifiés sont recalculés, et ceux validés dans l'interface ne sont pas écrasés, ni ceux supprimés dans l'interface remis en service (sauf `--force`).

| En-tête | Rôle |
| --- | --- |
| `id`, `title`, `source_type`, `source_ref` | Identité et origine (obligatoires) |
| `collection` | Catégorie : `general`, ou un nom qui existe sur l'écran `/categories` |
| `document_type`, `tags` | Classement libre, utilisable comme filtre dans l'API |
| `status` | `draft`, `approved` ou `archived` ; seuls les documents approuvés servent aux réponses |
| `doc_version`, `effective_date`, `expiry_date` | Hors de ses dates, un document est ignoré |
| `synonyms` | Mots du public absents du texte ; aident la recherche |
| `related_references` | Sections à joindre : `2.3` (même document) ou `autre-document#2.3` |
| `public_url` | Lien affiché avec la source |

## Contrôler la qualité

Valider un document confirme que son texte est juste. L'écran `/quality`, réservé aux administrateurs, vérifie que l'assistant *retrouve* toujours le bon passage parmi tous les documents. Un texte d'explication y rappelle à quoi sert ce contrôle et quand le lancer.

1. **Ajoutez des questions de référence** dont vous connaissez la réponse : la question, le passage où elle se trouve et, si besoin, les mots attendus ou interdits. Elle peut viser une catégorie, comme un visiteur qui l'aurait choisie. Une question hors sujet vérifie que l'assistant sait dire qu'il ne sait pas. Les questions des visiteurs peuvent être reprises : les 50 dernières s'affichent avec leurs avis, « Voir plus » montre les précédentes, et la liste se filtre par note et par date.
2. **Lancez un contrôle.**
3. **Lisez le rapport** : il explique chaque échec, propose une piste et compare avec le contrôle précédent de même nature.

| Contrôle | Ce qu'il vérifie | Coût | Quand |
| --- | --- | --- | --- |
| Rapide | Le passage attendu est-il fourni à l'IA ? | Vecteurs des questions, et reranker s'il est configuré | Après avoir validé, remplacé ou archivé des documents importants |
| Complet | La même chose, plus les réponses rédigées et les questions hors sujet | Une réponse de l'IA par question | Avant l'ouverture au public, puis après un changement de modèle, de consignes ou de réglages |

- Le contrôle avance en arrière-plan, un seul à la fois, sur 200 questions au plus. Il s'arrête après trois pannes de suite. Les 50 derniers rapports sont conservés.
- Les mots attendus sont cherchés tels quels : une réponse juste, dite autrement, peut être signalée. Relisez-la avant de conclure.
- Un passage est repéré par le numéro de sa section, ou par son titre si elle n'a pas de numéro : le changer demande de mettre à jour la question.

**Mise à jour d'une version antérieure :** relancez `npm run db:init` pour créer les nouvelles tables et colonnes ; vos données sont conservées.

## Adapter à votre domaine

`config/assistant.json` contient les règles propres à votre domaine (`instructions`), les réglages de recherche (`search`) et, pour chaque langue (`locales.en`, `locales.fr`), le nom, le périmètre, les questions suggérées, le contact, la mention finale (`disclaimer`), les formulations interdites (expressions régulières) et les réponses toutes faites. `relevanceThreshold` ne s'applique que si un reranker est configuré.

Autres points de réglage :

- **Fournisseur d'IA** : `src/services/index.ts`. Une API compatible OpenAI se règle avec `OPENAI_BASE_URL` et `LLM_API=chat`.
- **Langue des documents** : la recherche par mots utilise la configuration `french` (`src/db/schema.sql` et `src/search/hybrid.ts`). Une question posée dans une autre langue que les documents ne s'appuie donc que sur la recherche par le sens : choisissez un modèle d'embedding multilingue. Les mots vides anglais (« how », « can »…) y sont ignorés aussi, et, sans reranker, les deux extraits les plus proches par le sens passent devant : des mots courants ne peuvent pas les évincer.
- **Dimension des vecteurs** : changer `EMBEDDING_DIMS` impose de recréer la table `chunks`.

## Langues

L'interface s'affiche en anglais par défaut, quelle que soit la langue du navigateur. Les boutons EN et FR en changent, et ce choix est retenu. L'assistant répond dans la langue affichée, même si les documents sont dans une autre.

- **Textes de l'interface** : `web/src/locales/en.json` et `fr.json` (vue-i18n). Un test vérifie que les deux fichiers ont les mêmes clés et les mêmes variables.
- **Textes de l'assistant** : `locales` dans `config/assistant.json`.
- **Erreurs et alertes** : l'API renvoie un code, que l'interface traduit.

Pour ajouter une langue : un fichier dans `web/src/locales`, puis une entrée dans `web/src/i18n.ts`, `web/src/App.vue`, `src/locales.ts`, `src/assistant.ts` et `config/assistant.json`.

À côté des boutons de langue, un menu choisit le thème : « Système » (par défaut, celui de l'appareil), « Clair » ou « Sombre ». Ce choix est retenu dans le navigateur.

## API

| Route | Rôle |
| --- | --- |
| `POST /api/questions` | `{ question, locale?, sessionId?, filters? }`, réponse en flux SSE : `sources`, `text` (répété), `replacement` éventuel, puis `done` ou `error` |
| `POST /api/feedback` | `{ exchangeId, value: 1 ou -1, comment? }` |
| `GET /api/info?locale=`, `GET /api/collections`, `GET /api/health` | Présentation de l'assistant, catégories, état du serveur |
| `/api/auth/*` | Session, connexion, déconnexion, mots de passe, Google et Microsoft |
| `/api/users` | Comptes (administrateur) |
| `/api/revisions` | Versions proposées : dépôt, modification, soumission, validation, refus |
| `/api/documents` | Documents publiés, recherche dans tous les états, archivage, suppression |
| `/api/collections/*` | Gestion des catégories |
| `/api/quality` | Questions de référence, contrôles et rapports (administrateur) |

`locale` vaut `en` (par défaut) ou `fr`. `filters` accepte `collection` (la catégorie), `tags`, `documentTypes` et `referenceDate`. Ce sont des critères de recherche, pas des droits d'accès : tout document approuvé est consultable par tous.

## Vérifier

- `npm test` : aucun service à installer, PostgreSQL et pgvector tournent en mémoire.
- `npm run test:web` : composants et composables Vue, isolément, avec Vitest et le vrai Nuxt UI ; seul le réseau est simulé. En continu pendant le développement : `npm run test:watch -w web`.
- `npm run test:e2e` : tests Playwright de l'interface construite, avec la vraie API, PostgreSQL en mémoire et un faux modèle d'IA (`e2e/server.ts`). La première fois : `npx playwright install chromium`. Pour les suivre à l'écran : `npm run test:e2e -- --ui`.
- `npm run typecheck`
- `npm run eval` : le contrôle qualité complet en ligne de commande, par exemple pour une intégration continue, avec des questions gardées dans un fichier. Copiez `eval/questions.example.jsonl` en `eval/questions.jsonl` et mettez-y vos questions.

## Mettre en production

`npm run build:web` produit `web/dist`, à servir par votre serveur web, qui relaie `/api` vers Fastify et renvoie `index.html` pour les autres adresses. Derrière ce relais, mettez dans `TRUST_PROXY` l'adresse de ce relais (`127.0.0.1` s'il est sur la même machine), sinon la limite de débit compte tous les visiteurs ensemble. Seules les adresses indiquées sont crues : un visiteur ne peut pas en inventer une autre avec l'en-tête `X-Forwarded-For`. Renseignez aussi `PUBLIC_URL` en `https`. Avec plusieurs instances de Fastify, cette limite demande un stockage partagé (Redis).

Le délai de lecture du relais doit rester supérieur à `CONVERSION_TIMEOUT_SECONDS` (60 secondes par défaut pour Nginx : `proxy_read_timeout`). Il doit aussi laisser passer des fichiers de 20 Mo : Nginx s'arrête à 1 Mo par défaut (`client_max_body_size 21m;`). Prévoyez 200 à 600 Mo de mémoire au total pour les deux processus de conversion, et jusqu'à 1 Go chacun pour un très gros document.

### Données conservées

- **Questions des visiteurs et réponses** (table `exchanges`) : supprimées automatiquement après `QUESTION_RETENTION_DAYS` jours, 90 par défaut ; `0` les conserve sans limite. La suppression passe tous les `QUESTION_CLEANUP_EVERY_DAYS` jours (1 par défaut) à `QUESTION_CLEANUP_TIME_UTC` (`01:00` par défaut, en temps universel), et à chaque démarrage du serveur, pour rattraper un passage manqué. Entre deux passages, une question peut rester un peu plus longtemps que la durée annoncée. La durée est affichée sous le champ de question. Une question reprise comme question de référence est une copie : elle reste jusqu'à ce qu'un administrateur la supprime.
- **Historique** (table `events`) : actions des utilisateurs et connexions, avec l'adresse IP des échecs. Rien ne le supprime automatiquement.
- **Journaux du serveur** : adresse IP et heure de chaque requête, sans le texte des questions. Leur durée dépend de votre hébergement.
- **Sauvegardes de la base** : elles contiennent encore les questions supprimées depuis.
- **Fournisseur d'IA** : il reçoit les questions et les extraits de documents, et applique ses propres règles de conservation.

## Responsabilité et respect de la loi

Ce logiciel est un outil. **L'entité qui l'installe et l'exploite (entreprise, administration, association ou particulier) est seule responsable de l'usage qu'elle en fait et du respect de la législation en vigueur dans chaque pays où elle l'utilise ou le propose.** Cela concerne notamment :

- la protection des données personnelles, par exemple le RGPD dans l'Union européenne : information des visiteurs, durée de conservation, droits des personnes, contrat avec le fournisseur d'IA et transferts hors du pays ;
- les règles sur l'intelligence artificielle, dont l'information des personnes qui dialoguent avec un système automatique ;
- les droits d'auteur et la confidentialité des documents publiés ;
- l'accessibilité, les mentions légales et les règles propres à votre secteur.

Les réglages par défaut, dont les 90 jours de conservation et la phrase affichée aux visiteurs, sont un point de départ et ne garantissent pas la conformité. Les réponses de l'IA peuvent être fausses : vérifiez-les avant tout usage qui engage votre responsabilité. Cette note n'est pas un conseil juridique ; en cas de doute, consultez un professionnel du droit. Elle n'ajoute aucune restriction à la [licence](LICENSE).

## Licence

Copyright (C) 2026 rongeb

doc-assistant est un logiciel libre, sous [licence publique générale GNU](LICENSE), version 3 ou toute version ultérieure à votre choix. Il est fourni sans aucune garantie.

En bref : les entreprises peuvent l'utiliser gratuitement, et chacun peut faire payer l'installation ou le paramétrage. Qui distribue une version modifiée doit en fournir le code source sous la même licence. Seul le texte anglais de la licence fait foi.
