// routes/auth.js
const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const db = require('../db');
const { signToken, requireAuth, requirePermission, ALL_PERMISSIONS } = require('../middleware/auth');

async function getPermissions(userId) {
  const result = await db.query('SELECT permission_key FROM user_permissions WHERE user_id = $1', [userId]);
  return result.rows.map((r) => r.permission_key);
}

// Créer un compte utilisateur avec des permissions individuelles.
// Le tout premier compte créé pour une école (aucun utilisateur existant) est
// automatiquement le "directeur" : il reçoit TOUTES les permissions, sans avoir
// besoin d'être déjà connecté (bootstrap initial). Après ça, il faut être
// connecté avec la permission `gerer_personnel` pour créer d'autres comptes.
router.post('/auth/register', async (req, res) => {
  const { school_id, username, password, title, full_name, permissions } = req.body;
  if (!school_id || !username || !password) {
    return res.status(400).json({ error: 'school_id, username et password sont requis.' });
  }

  const existingUsersResult = await db.query('SELECT id FROM users WHERE school_id = $1', [school_id]);
  const isFirstUser = existingUsersResult.rows.length === 0;

  async function createUser() {
    let grantedPermissions;
    if (isFirstUser) {
      grantedPermissions = ALL_PERMISSIONS; // le directeur reçoit tout, automatiquement
    } else {
      grantedPermissions = Array.isArray(permissions)
        ? permissions.filter((p) => ALL_PERMISSIONS.includes(p))
        : [];
    }

    const password_hash = bcrypt.hashSync(password, 10);
    try {
      const result = await db.query(
        `INSERT INTO users (school_id, username, password_hash, title, full_name)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, username, title, full_name`,
        [school_id, username, password_hash, title || (isFirstUser ? 'Directeur' : null), full_name || null]
      );
      const newUser = result.rows[0];

      for (const key of grantedPermissions) {
        await db.query(
          'INSERT INTO user_permissions (user_id, permission_key) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [newUser.id, key]
        );
      }

      res.status(201).json({ ...newUser, permissions: grantedPermissions });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Ce nom d\'utilisateur existe déjà.' });
      }
      res.status(500).json({ error: 'Erreur serveur.' });
    }
  }

  if (isFirstUser) {
    return createUser();
  }
  return requireAuth(req, res, () => {
    requirePermission('gerer_personnel')(req, res, createUser);
  });
});

router.post('/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'username et password sont requis.' });
  }

  const result = await db.query('SELECT * FROM users WHERE username = $1', [username]);
  const user = result.rows[0];
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Identifiants incorrects.' });
  }

  const permissions = await getPermissions(user.id);
  const token = signToken(user, permissions);
  res.json({
    token,
    user: {
      id: user.id, username: user.username, title: user.title,
      school_id: user.school_id, full_name: user.full_name, permissions,
    },
  });
});

// Liste du personnel d'une école, avec leurs permissions — pour l'écran "Personnel"
router.get('/schools/:schoolId/staff', requireAuth, requirePermission('gerer_personnel'), async (req, res) => {
  const usersResult = await db.query(
    'SELECT id, username, title, full_name FROM users WHERE school_id = $1 ORDER BY id',
    [req.params.schoolId]
  );
  const staff = [];
  for (const u of usersResult.rows) {
    staff.push({ ...u, permissions: await getPermissions(u.id) });
  }
  res.json(staff);
});

// Modifier les permissions d'un utilisateur existant
router.put('/users/:userId/permissions', requireAuth, requirePermission('gerer_personnel'), async (req, res) => {
  const { userId } = req.params;
  const { permissions } = req.body;
  if (!Array.isArray(permissions)) {
    return res.status(400).json({ error: 'permissions doit être un tableau.' });
  }
  const validKeys = permissions.filter((p) => ALL_PERMISSIONS.includes(p));

  await db.transaction(async (client) => {
    await client.query('DELETE FROM user_permissions WHERE user_id = $1', [userId]);
    for (const key of validKeys) {
      await client.query('INSERT INTO user_permissions (user_id, permission_key) VALUES ($1, $2)', [userId, key]);
    }
  });

  res.json({ user_id: Number(userId), permissions: validKeys });
});

router.get('/permissions', requireAuth, (req, res) => {
  res.json(ALL_PERMISSIONS);
});

module.exports = router;
