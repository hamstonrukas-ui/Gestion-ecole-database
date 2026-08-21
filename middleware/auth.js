// middleware/auth.js
const jwt = require('jsonwebtoken');

// IMPORTANT: en production, mets ce secret dans une variable d'environnement
// (ex: JWT_SECRET sur Render), jamais en dur dans le code.
const JWT_SECRET = process.env.JWT_SECRET || 'change-moi-en-production';

// Liste canonique de toutes les permissions possibles. Le directeur choisit
// librement lesquelles accorder à chaque personne qu'il crée — il n'y a plus
// de rôles fixes (admin/secrétaire/caissier/enseignant) imposés par le code.
const ALL_PERMISSIONS = [
  'gerer_eleves',           // ajouter/modifier les élèves
  'gerer_presences',        // faire l'appel
  'gerer_notes',            // saisir notes, bulletins, matières, périodes
  'gerer_cahier_textes',    // remplir le cahier de textes (matières par heure)
  'gerer_rapports',         // écrire le rapport journalier de classe
  'gerer_frais',            // créer les types de frais et les assigner aux élèves
  'encaisser_paiements',    // enregistrer un paiement reçu
  'emettre_depenses',       // déclencher une sortie de caisse (dépense)
  'gerer_inventaire',       // gérer les ressources matérielles de l'école
  'voir_rapports_financiers', // consulter tableaux de bord et journal de caisse
  'gerer_personnel',        // créer des comptes et attribuer des permissions
];

function signToken(user, permissions) {
  return jwt.sign(
    {
      id: user.id,
      school_id: user.school_id,
      username: user.username,
      title: user.title,
      full_name: user.full_name,
      permissions: permissions || [],
    },
    JWT_SECRET,
    { expiresIn: '12h' }
  );
}

// Vérifie que la requête contient un token valide (header: Authorization: Bearer <token>)
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const token = header.split(' ')[1];
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token invalide ou expiré.' });
  }
}

// Vérifie que l'utilisateur connecté a TOUTES les permissions listées.
// Usage: requirePermission('gerer_eleves')
function requirePermission(...requiredKeys) {
  return (req, res, next) => {
    const granted = (req.user && req.user.permissions) || [];
    const hasAll = requiredKeys.every((k) => granted.includes(k));
    if (!hasAll) {
      return res.status(403).json({ error: 'Permission refusée pour cette action.' });
    }
    next();
  };
}

// Vérifie que l'utilisateur connecté a AU MOINS UNE des permissions listées.
// Usage: requireAnyPermission('encaisser_paiements', 'voir_rapports_financiers')
function requireAnyPermission(...anyOfKeys) {
  return (req, res, next) => {
    const granted = (req.user && req.user.permissions) || [];
    const hasOne = anyOfKeys.some((k) => granted.includes(k));
    if (!hasOne) {
      return res.status(403).json({ error: 'Permission refusée pour cette action.' });
    }
    next();
  };
}

module.exports = {
  signToken, requireAuth, requirePermission, requireAnyPermission, ALL_PERMISSIONS, JWT_SECRET,
};
