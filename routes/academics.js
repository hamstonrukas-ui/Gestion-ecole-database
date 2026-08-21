// routes/academics.js
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { generateBulletin } = require('../receipts/generateBulletin');
const fs = require('fs');
const path = require('path');

// --- MATIÈRES ---

router.post('/subjects', requireAuth, requirePermission('gerer_notes'), async (req, res) => {
  const { school_id, name, coefficient } = req.body;
  if (!school_id || !name) return res.status(400).json({ error: 'school_id et name sont requis.' });
  const result = await db.query(
    'INSERT INTO subjects (school_id, name, coefficient) VALUES ($1, $2, $3) RETURNING *',
    [school_id, name, coefficient || 1]
  );
  res.status(201).json(result.rows[0]);
});

router.get('/schools/:schoolId/subjects', requireAuth, async (req, res) => {
  const result = await db.query('SELECT * FROM subjects WHERE school_id = $1', [req.params.schoolId]);
  res.json(result.rows);
});

// --- PÉRIODES ---

router.post('/terms', requireAuth, requirePermission('gerer_notes'), async (req, res) => {
  const { school_id, name, school_year } = req.body;
  if (!school_id || !name || !school_year) {
    return res.status(400).json({ error: 'school_id, name et school_year sont requis.' });
  }
  const result = await db.query(
    'INSERT INTO terms (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING *',
    [school_id, name, school_year]
  );
  res.status(201).json(result.rows[0]);
});

router.get('/schools/:schoolId/terms', requireAuth, async (req, res) => {
  const result = await db.query('SELECT * FROM terms WHERE school_id = $1', [req.params.schoolId]);
  res.json(result.rows);
});

// --- NOTES ---

router.post('/grades', requireAuth, requirePermission('gerer_notes'), async (req, res) => {
  const { student_id, subject_id, term_id, score, max_score, comment } = req.body;
  if (!student_id || !subject_id || !term_id || score == null) {
    return res.status(400).json({ error: 'student_id, subject_id, term_id et score sont requis.' });
  }
  const entered_by = req.user.full_name || req.user.username;

  const result = await db.query(
    `INSERT INTO grades (student_id, subject_id, term_id, score, max_score, comment, entered_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (student_id, subject_id, term_id)
     DO UPDATE SET score = EXCLUDED.score, max_score = EXCLUDED.max_score,
                   comment = EXCLUDED.comment, entered_by = EXCLUDED.entered_by
     RETURNING *`,
    [student_id, subject_id, term_id, score, max_score || 20, comment || null, entered_by]
  );
  res.status(201).json(result.rows[0]);
});

// Saisie groupée : les notes de toute une classe pour une matière/période
router.post('/grades/bulk-by-class', requireAuth, requirePermission('gerer_notes'), async (req, res) => {
  const { subject_id, term_id, entries } = req.body;
  if (!subject_id || !term_id || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'subject_id, term_id et entries[] sont requis.' });
  }
  const entered_by = req.user.full_name || req.user.username;

  await db.transaction(async (client) => {
    for (const e of entries) {
      await client.query(
        `INSERT INTO grades (student_id, subject_id, term_id, score, max_score, comment, entered_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (student_id, subject_id, term_id)
         DO UPDATE SET score = EXCLUDED.score, max_score = EXCLUDED.max_score,
                       comment = EXCLUDED.comment, entered_by = EXCLUDED.entered_by`,
        [e.student_id, subject_id, term_id, e.score, e.max_score || 20, e.comment || null, entered_by]
      );
    }
  });

  res.status(201).json({ saved: entries.length, subject_id, term_id });
});

// --- BULLETIN ---

router.post('/students/:studentId/bulletin', requireAuth, async (req, res) => {
  const { studentId } = req.params;
  const { term_id } = req.body;
  if (!term_id) return res.status(400).json({ error: 'term_id est requis.' });

  const studentResult = await db.query('SELECT * FROM students WHERE id = $1', [studentId]);
  const student = studentResult.rows[0];
  if (!student) return res.status(404).json({ error: 'Élève introuvable.' });

  const termResult = await db.query('SELECT * FROM terms WHERE id = $1', [term_id]);
  const term = termResult.rows[0];
  if (!term) return res.status(404).json({ error: 'Période introuvable.' });

  const schoolResult = await db.query('SELECT * FROM schools WHERE id = $1', [student.school_id]);
  const school = schoolResult.rows[0];

  const gradesResult = await db.query(
    `SELECT g.score, g.max_score, g.comment, s.name AS subject_name, s.coefficient
     FROM grades g JOIN subjects s ON s.id = g.subject_id
     WHERE g.student_id = $1 AND g.term_id = $2`,
    [studentId, term_id]
  );

  if (gradesResult.rows.length === 0) {
    return res.status(400).json({ error: 'Aucune note trouvée pour cet élève sur cette période.' });
  }

  const { average } = await generateBulletin({ school, student, term, gradesWithSubjects: gradesResult.rows });

  res.status(201).json({
    student_id: Number(studentId),
    term_id: Number(term_id),
    average,
    bulletin_url: `/api/students/${studentId}/bulletin/${term_id}`,
  });
});

router.get('/students/:studentId/bulletin/:termId', requireAuth, (req, res) => {
  const { studentId, termId } = req.params;
  const filePath = path.join(__dirname, '..', 'receipts', 'bulletins', `bulletin-${studentId}-${termId}.pdf`);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Bulletin introuvable — génère-le d\'abord via POST.' });
  }
  res.download(filePath, `bulletin-${studentId}-${termId}.pdf`);
});

module.exports = router;
