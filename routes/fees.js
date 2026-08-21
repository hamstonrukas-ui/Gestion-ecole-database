// routes/fees.js
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requirePermission, requireAnyPermission } = require('../middleware/auth');

// --- TYPES DE FRAIS ---

router.post('/fee-types', requireAuth, requirePermission('gerer_frais'), async (req, res) => {
  const { school_id, name, default_amount, period } = req.body;
  if (!school_id || !name || default_amount == null) {
    return res.status(400).json({ error: 'school_id, name et default_amount sont requis.' });
  }
  const result = await db.query(
    `INSERT INTO fee_types (school_id, name, default_amount, period)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [school_id, name, default_amount, period || null]
  );
  res.status(201).json(result.rows[0]);
});

router.get('/schools/:schoolId/fee-types', requireAuth, requireAnyPermission('gerer_frais', 'encaisser_paiements', 'voir_rapports_financiers'), async (req, res) => {
  const result = await db.query('SELECT * FROM fee_types WHERE school_id = $1', [req.params.schoolId]);
  res.json(result.rows);
});

// --- ASSIGNATION D'UN FRAIS À UN ÉLÈVE ---

router.post('/student-fees', requireAuth, requirePermission('gerer_frais'), async (req, res) => {
  const { student_id, fee_type_id, amount_due, due_date, school_year } = req.body;
  if (!student_id || !fee_type_id || amount_due == null || !school_year) {
    return res.status(400).json({
      error: 'student_id, fee_type_id, amount_due et school_year sont requis.'
    });
  }
  const result = await db.query(
    `INSERT INTO student_fees (student_id, fee_type_id, amount_due, due_date, school_year)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [student_id, fee_type_id, amount_due, due_date || null, school_year]
  );
  res.status(201).json(result.rows[0]);
});

// Assigner un frais à TOUTE une classe en une fois
router.post('/student-fees/bulk-by-class', requireAuth, requirePermission('gerer_frais'), async (req, res) => {
  const { school_id, class_name, fee_type_id, amount_due, due_date, school_year } = req.body;
  if (!school_id || !class_name || !fee_type_id || amount_due == null || !school_year) {
    return res.status(400).json({
      error: 'school_id, class_name, fee_type_id, amount_due et school_year sont requis.'
    });
  }

  const students = await db.query(
    'SELECT id FROM students WHERE school_id = $1 AND class_name = $2',
    [school_id, class_name]
  );

  await db.transaction(async (client) => {
    for (const s of students.rows) {
      await client.query(
        `INSERT INTO student_fees (student_id, fee_type_id, amount_due, due_date, school_year)
         VALUES ($1, $2, $3, $4, $5)`,
        [s.id, fee_type_id, amount_due, due_date || null, school_year]
      );
    }
  });

  res.status(201).json({ assigned_to: students.rows.length, class_name, fee_type_id, amount_due, school_year });
});

module.exports = router;
