# API de gestion scolaire — PostgreSQL/Supabase

Backend Node.js/Express. Les données (écoles, élèves, frais, notes, présences) sont
stockées sur **Supabase** (PostgreSQL gratuit et permanent) au lieu d'un fichier local —
elles ne disparaissent donc plus au redémarrage du serveur, même sur le plan gratuit de Render.

## 1. Créer le projet Supabase

1. Va sur supabase.com et crée un compte gratuit
2. Crée un nouveau projet (choisis une région proche, ex: Europe)
3. Note le mot de passe de la base de données que tu choisis à la création — il ne sera
   affiché qu'une fois
4. Une fois le projet créé, va dans **Project Settings** (icône engrenage) → **Database**
5. Descends jusqu'à **Connection string** → onglet **URI** → copie l'adresse
   (elle ressemble à `postgresql://postgres.xxxx:[PASSWORD]@aws-...supabase.com:6543/postgres`)
6. Remplace `[PASSWORD]` par le mot de passe noté à l'étape 3

## 2. Configurer Render

1. Dans ton service backend sur Render → **Environment** → **Environment Variables**
2. Ajoute une variable :
   - Clé : `DATABASE_URL`
   - Valeur : l'adresse complète copiée à l'étape précédente
3. Ajoute aussi (si pas déjà fait) :
   - Clé : `JWT_SECRET`
   - Valeur : une phrase secrète longue et aléatoire, différente de la valeur par défaut du code
4. Sauvegarde — Render redéploie automatiquement

## 3. Installation

```bash
npm install
npm start
```

Au démarrage, le serveur se connecte à Supabase et crée automatiquement toutes les
tables si elles n'existent pas encore (aucune commande SQL manuelle à lancer).

## Authentification et permissions

Il n'y a plus de rôles fixes (admin/secrétaire/caissier/enseignant imposés par le code).
À la place, chaque compte reçoit une liste de **permissions individuelles**, choisies
librement par le directeur à la création du compte :

- `gerer_eleves` — ajouter/modifier les élèves
- `gerer_presences` — faire l'appel
- `gerer_notes` — notes, bulletins, matières, périodes
- `gerer_cahier_textes` — cahier de textes (matières par heure)
- `gerer_rapports` — rapport journalier de classe
- `gerer_frais` — créer et assigner les frais scolaires
- `encaisser_paiements` — enregistrer un paiement
- `emettre_depenses` — déclencher une dépense (sortie de caisse)
- `gerer_inventaire` — ressources matérielles de l'école
- `voir_rapports_financiers` — tableaux de bord et journal de caisse
- `gerer_personnel` — créer des comptes et gérer les permissions des autres

Le tout premier compte créé pour une école (aucun utilisateur existant) reçoit
**automatiquement toutes les permissions** — c'est le directeur, pas besoin de les
cocher manuellement. C'est le seul cas où `POST /api/auth/register` ne demande pas de
token (bootstrap initial, via `frontend/setup.html`). Après ça, créer un compte ou
modifier les permissions de quelqu'un nécessite la permission `gerer_personnel`.

Chaque requête protégée doit inclure le header :
```
Authorization: Bearer <token reçu au login>
```

Le token contient déjà les permissions de l'utilisateur (pas de requête supplémentaire
nécessaire pour les vérifier à chaque appel).

## Gestion du personnel

- `GET /api/schools/:id/staff` — liste du personnel avec ses permissions (gerer_personnel)
- `PUT /api/users/:id/permissions` (body: `{ permissions: [...] }`) — modifier les
  permissions d'un compte existant (gerer_personnel)
- `GET /api/permissions` — liste des permissions possibles

Ces endpoints sont utilisés par l'écran "Personnel" du frontend, qui permet de créer
des comptes avec des cases à cocher plutôt que d'appeler l'API directement.

## Flux d'utilisation typique

1. `POST /api/schools` — créer l'école (une fois)
2. `POST /api/auth/register` (role: "admin") — créer le compte administrateur
3. `POST /api/auth/login` — récupérer le token JWT
4. `POST /api/students` — ajouter les élèves (admin/secrétaire)
5. `POST /api/fee-types` — définir les types de frais (admin/secrétaire)
6. `POST /api/student-fees` ou `POST /api/student-fees/bulk-by-class` — assigner des frais
7. `POST /api/payments` — enregistrer un paiement (admin/caissier) → génère un reçu PDF
   téléchargeable via `GET /api/payments/:id/receipt`
8. `GET /api/students/:id/statement` — relevé complet d'un élève
9. `GET /api/schools/:id/dashboard` — vue d'ensemble (collecté / en attente / en retard)

## Module notes et bulletins

1. `POST /api/subjects` — créer une matière (admin/secrétaire), avec un coefficient
2. `POST /api/terms` — créer une période (ex: "Trimestre 1", admin/secrétaire)
3. `POST /api/grades` ou `POST /api/grades/bulk-by-class` — saisir les notes (enseignant/admin)
4. `POST /api/students/:id/bulletin` (body: `{ term_id }`) — génère le bulletin PDF
5. `GET /api/students/:id/bulletin/:termId` — télécharger le bulletin

## Module présences

1. `GET /api/schools/:id/attendance?date=...&class_name=...` — feuille d'appel préremplie
2. `POST /api/attendance/bulk-by-class` — enregistrer l'appel de toute une classe
3. `POST /api/attendance` — corriger la présence d'un seul élève
4. `GET /api/students/:id/attendance?from=...&to=...` — historique et taux d'assiduité

## Module Finances & Trésorerie

**Confidentialité stricte** : toutes les routes ci-dessous vérifient les permissions
non seulement pour écrire, mais aussi pour lire — une personne sans permission
financière reçoit un 403 sur chaque endpoint, jamais un aperçu partiel des montants.

- `GET /api/expense-categories` — plan comptable (19 catégories, style SYSCOHADA),
  créé automatiquement au démarrage (emettre_depenses ou voir_rapports_financiers)
- `POST /api/expenses` — enregistrer une dépense/sortie de caisse (emettre_depenses)
- `GET /api/expenses?from=...&to=...` — historique des dépenses (emettre_depenses ou
  voir_rapports_financiers)
- `GET /api/finance/journal?from=...&to=...` — journal de caisse : toutes les entrées
  (paiements) et sorties (dépenses) triées par date, avec solde courant recalculé à
  chaque ligne, et les totaux (voir_rapports_financiers uniquement — c'est la vue
  d'ensemble la plus sensible)
- `GET /api/schools/:id/dashboard` — désormais réservé à voir_rapports_financiers
  (auparavant accessible à tout utilisateur connecté)
- `GET /api/students/:id/statement` — accessible à encaisser_paiements (nécessaire
  pour le caissier) ou voir_rapports_financiers

## Pourquoi Supabase plutôt que SQLite

Sur le plan gratuit de Render, le système de fichiers n'est pas persistant : tout fichier
écrit sur disque (comme l'ancienne base SQLite) est effacé à chaque redémarrage ou
redéploiement du service. Supabase héberge la base de données ailleurs, indépendamment
de Render — les données restent donc intactes même si Render redémarre, sans avoir besoin
d'un plan payant.

Le plan gratuit de Supabase inclut 500 Mo de stockage, largement suffisant pour plusieurs
écoles pendant longtemps.

## Sécurité — à faire avant la mise en production

- Définir `JWT_SECRET` en variable d'environnement sur Render (jamais la valeur par défaut)
- `DATABASE_URL` ne doit jamais être partagée publiquement (elle contient le mot de passe
  de la base de données)

## Prochaines étapes suggérées

- Rappels automatiques (SMS/mobile money) pour les frais en retard
- Migration vers un pool de connexions optimisé si le nombre d'écoles augmente beaucoup

## Système de permissions (mise à jour)

Il n'y a plus de rôles fixes (admin/secrétaire/caissier/enseignant). Le directeur crée
chaque compte et coche exactement les permissions qu'il souhaite accorder :

- `gerer_eleves` — ajouter/modifier les élèves
- `gerer_presences` — faire l'appel
- `gerer_notes` — saisir notes, bulletins, matières et périodes
- `gerer_cahier_textes` — remplir le cahier de textes
- `gerer_rapports` — écrire le rapport journalier de classe
- `gerer_frais` — créer et assigner les frais scolaires
- `encaisser_paiements` — enregistrer un paiement
- `emettre_depenses` — déclencher une dépense (module Finances, à venir)
- `gerer_inventaire` — gérer les ressources matérielles (à venir)
- `voir_rapports_financiers` — consulter les rapports financiers
- `gerer_personnel` — créer des comptes et attribuer des permissions

Le tout premier compte créé pour une école (bootstrap, sans authentification requise)
reçoit automatiquement TOUTES les permissions — c'est le compte du directeur.

Nouvelles routes :
- `GET /api/auth/permissions` — liste des permissions possibles
- `GET /api/schools/:id/staff` — liste du personnel et ses permissions (permission `gerer_personnel`)
- `PUT /api/users/:id/permissions` — modifier les permissions d'un compte existant (permission `gerer_personnel`)
