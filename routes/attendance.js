// routes/attendance.js
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requirePermission } = require('../middleware/auth');

const VALID_STATUSES = ['present', 'absent', 'late', 'excused'];

router.post('/attendance', requireAuth, requirePermission('gerer_presences'), async (req, res) => {
  const { student_id, date, status, note } = req.body;
  if (!student_id || !date || !status) {
    return res.status(400).json({ error: 'student_id, date et status sont requis.' });
  }
  if (!VALID_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status doit être l'un de : ${VALID_STATUSES.join(', ')}` });
  }
  const recorded_by = req.user.full_name || req.user.username;

  const result = await db.query(
    `INSERT INTO attendance (student_id, date, status, note, recorded_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (student_id, date)
     DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by
     RETURNING *`,
    [student_id, date, status, note || null, recorded_by]
  );
  res.status(201).json(result.rows[0]);
});

router.post('/attendance/bulk-by-class', requireAuth, requirePermission('gerer_presences'), async (req, res) => {
  const { date, entries } = req.body;
  if (!date || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'date et entries[] sont requis.' });
  }
  for (const e of entries) {
    if (!e.student_id || !VALID_STATUSES.includes(e.status)) {
      return res.status(400).json({
        error: `Chaque entrée doit avoir student_id et un status valide (${VALID_STATUSES.join(', ')}).`
      });
    }
  }
  const recorded_by = req.user.full_name || req.user.username;

  await db.transaction(async (client) => {
    for (const e of entries) {
      await client.query(
        `INSERT INTO attendance (student_id, date, status, note, recorded_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (student_id, date)
         DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by`,
        [e.student_id, date, e.status, e.note || null, recorded_by]
      );
    }
  });

  res.status(201).json({ saved: entries.length, date });
});

router.get('/schools/:schoolId/attendance', requireAuth, async (req, res) => {
  const { schoolId } = req.params;
  const { date, class_name } = req.query;
  if (!date) return res.status(400).json({ error: 'Le paramètre date est requis (YYYY-MM-DD).' });

  let sql = 'SELECT * FROM students WHERE school_id = $1';
  const params = [schoolId];
  if (class_name) {
    sql += ' AND class_name = $2';
    params.push(class_name);
  }
  const studentsResult = await db.query(sql, params);

  const roll = [];
  for (const s of studentsResult.rows) {
    const recordResult = await db.query(
      'SELECT status, note FROM attendance WHERE student_id = $1 AND date = $2',
      [s.id, date]
    );
    const record = recordResult.rows[0];
    roll.push({
      student_id: s.id,
      first_name: s.first_name,
      last_name: s.last_name,
      class_name: s.class_name,
      status: record ? record.status : null,
      note: record ? record.note : null,
    });
  }

  res.json({ date, class_name: class_name || 'toutes', roll });
});

router.get('/students/:studentId/attendance', requireAuth, async (req, res) => {
  const { studentId } = req.params;
  const { from, to } = req.query;

  let sql = 'SELECT * FROM attendance WHERE student_id = $1';
  const params = [studentId];
  if (from) { sql += ` AND date >= $${params.length + 1}`; params.push(from); }
  if (to) { sql += ` AND date <= $${params.length + 1}`; params.push(to); }
  sql += ' ORDER BY date ASC';

  const result = await db.query(sql, params);
  const records = result.rows;

  const summary = { present: 0, absent: 0, late: 0, excused: 0 };
  for (const r of records) summary[r.status] = (summary[r.status] || 0) + 1;

  const total = records.length;
  const attendanceRate = total > 0 ? (((summary.present + summary.late) / total) * 100).toFixed(1) : null;

  res.json({ student_id: Number(studentId), records, summary, total_days: total, attendance_rate_percent: attendanceRate });
});

module.exports = router;
