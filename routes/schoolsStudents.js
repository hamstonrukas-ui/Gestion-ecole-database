// routes/schoolsStudents.js
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');

// --- ÉCOLES ---

router.post('/schools', async (req, res) => {
  const { name, currency } = req.body;
  if (!name) return res.status(400).json({ error: 'Le nom de l\'école est requis.' });

  try {
    const result = await db.query(
      'INSERT INTO schools (name, currency) VALUES ($1, $2) RETURNING id, name, currency',
      [name, currency || 'USD']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

router.get('/schools', async (req, res) => {
  const result = await db.query('SELECT * FROM schools');
  res.json(result.rows);
});

// --- ÉLÈVES ---

router.post('/students', requireAuth, requirePermission('gerer_eleves'), async (req, res) => {
  const { school_id, first_name, last_name, class_name } = req.body;
  if (!school_id || !first_name || !last_name) {
    return res.status(400).json({ error: 'school_id, first_name et last_name sont requis.' });
  }
  const result = await db.query(
    `INSERT INTO students (school_id, first_name, last_name, class_name)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [school_id, first_name, last_name, class_name || null]
  );
  res.status(201).json(result.rows[0]);
});

router.get('/schools/:schoolId/students', requireAuth, async (req, res) => {
  const { schoolId } = req.params;
  const { class_name } = req.query;

  let sql = 'SELECT * FROM students WHERE school_id = $1';
  const params = [schoolId];
  if (class_name) {
    sql += ' AND class_name = $2';
    params.push(class_name);
  }
  const result = await db.query(sql, params);
  res.json(result.rows);
});

module.exports = router;
