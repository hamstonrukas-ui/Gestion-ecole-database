// routes/finance.js
// Module Finances & Trésorerie. Toutes les routes ici sont strictement fermées
// aux personnes sans permission adéquate : pas seulement les actions d'écriture,
// mais aussi la LECTURE (ces données sont confidentielles par nature). Une
// personne sans permission financière reçoit un 403 sur chaque endpoint —
// jamais un aperçu partiel des montants.
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requirePermission, requireAnyPermission } = require('../middleware/auth');

// --- CATÉGORIES DE DÉPENSES (plan comptable, lecture seule côté API) ---

router.get('/expense-categories', requireAuth, requireAnyPermission('emettre_depenses', 'voir_rapports_financiers'), async (req, res) => {
  const result = await db.query('SELECT * FROM expense_categories ORDER BY code');
  res.json(result.rows);
});

// --- DÉPENSES (sorties de caisse) ---

router.post('/expenses', requireAuth, requirePermission('emettre_depenses'), async (req, res) => {
  const { category_code, amount, motif, expense_date, method, reference } = req.body;
  if (!category_code || amount == null || !motif || !expense_date) {
    return res.status(400).json({ error: 'category_code, amount, motif et expense_date sont requis.' });
  }

  const catResult = await db.query('SELECT code FROM expense_categories WHERE code = $1', [category_code]);
  if (catResult.rows.length === 0) {
    return res.status(400).json({ error: 'category_code invalide.' });
  }

  const authorized_by = req.user.full_name || req.user.username;
  const result = await db.query(
    `INSERT INTO expenses (school_id, category_code, amount, motif, expense_date, method, reference, authorized_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [req.user.school_id, category_code, amount, motif, expense_date, method || null, reference || null, authorized_by]
  );
  res.status(201).json(result.rows[0]);
});

router.get('/expenses', requireAuth, requireAnyPermission('emettre_depenses', 'voir_rapports_financiers'), async (req, res) => {
  const { from, to } = req.query;
  let sql = `
    SELECT e.*, ec.name AS category_name
    FROM expenses e JOIN expense_categories ec ON ec.code = e.category_code
    WHERE e.school_id = $1`;
  const params = [req.user.school_id];
  if (from) { sql += ` AND e.expense_date >= $${params.length + 1}`; params.push(from); }
  if (to) { sql += ` AND e.expense_date <= $${params.length + 1}`; params.push(to); }
  sql += ' ORDER BY e.expense_date DESC, e.id DESC';

  const result = await db.query(sql, params);
  res.json(result.rows);
});

// --- JOURNAL DE CAISSE (entrées + sorties, solde courant) ---
// Réservé à voir_rapports_financiers : c'est la vue d'ensemble complète des
// finances de l'école, la plus sensible.

router.get('/finance/journal', requireAuth, requirePermission('voir_rapports_financiers'), async (req, res) => {
  const { from, to } = req.query;
  const schoolId = req.user.school_id;

  let incomeSql = `
    SELECT p.id, p.payment_date AS date, p.amount, p.method, p.reference,
           p.received_by AS actor, s.first_name || ' ' || s.last_name AS label
    FROM payments p
    JOIN student_fees sf ON sf.id = p.student_fee_id
    JOIN students s ON s.id = sf.student_id
    WHERE s.school_id = $1`;
  const incomeParams = [schoolId];
  if (from) { incomeSql += ` AND p.payment_date >= $${incomeParams.length + 1}`; incomeParams.push(from); }
  if (to) { incomeSql += ` AND p.payment_date <= $${incomeParams.length + 1}::date + interval '1 day'`; incomeParams.push(to); }

  let expenseSql = `
    SELECT e.id, e.expense_date AS date, e.amount, e.method, e.reference,
           e.authorized_by AS actor, ec.name AS label
    FROM expenses e JOIN expense_categories ec ON ec.code = e.category_code
    WHERE e.school_id = $1`;
  const expenseParams = [schoolId];
  if (from) { expenseSql += ` AND e.expense_date >= $${expenseParams.length + 1}`; expenseParams.push(from); }
  if (to) { expenseSql += ` AND e.expense_date <= $${expenseParams.length + 1}`; expenseParams.push(to); }

  const [incomeResult, expenseResult] = await Promise.all([
    db.query(incomeSql, incomeParams),
    db.query(expenseSql, expenseParams),
  ]);

  const entries = [
    ...incomeResult.rows.map((r) => ({ ...r, type: 'entree', amount: Number(r.amount) })),
    ...expenseResult.rows.map((r) => ({ ...r, type: 'sortie', amount: Number(r.amount) })),
  ].sort((a, b) => new Date(a.date) - new Date(b.date) || a.id - b.id);

  let balance = 0;
  let totalIn = 0;
  let totalOut = 0;
  for (const e of entries) {
    if (e.type === 'entree') { balance += e.amount; totalIn += e.amount; }
    else { balance -= e.amount; totalOut += e.amount; }
    e.balance_after = Math.round(balance * 100) / 100;
  }

  res.json({
    entries,
    total_entrees: totalIn,
    total_sorties: totalOut,
    solde_actuel: Math.round(balance * 100) / 100,
  });
});

module.exports = router;
