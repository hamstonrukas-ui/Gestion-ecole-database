// routes/payments.js
const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requirePermission, requireAnyPermission } = require('../middleware/auth');
const { generateReceipt } = require('../receipts/generateReceipt');

// Enregistrer un paiement (partiel ou total) — réservé à admin/caissier
router.post('/payments', requireAuth, requirePermission('encaisser_paiements'), async (req, res) => {
  const { student_fee_id, amount, method, reference } = req.body;
  if (!student_fee_id || amount == null) {
    return res.status(400).json({ error: 'student_fee_id et amount sont requis.' });
  }

  const feeResult = await db.query(
    `SELECT sf.*, ft.name AS fee_name
     FROM student_fees sf JOIN fee_types ft ON ft.id = sf.fee_type_id
     WHERE sf.id = $1`,
    [student_fee_id]
  );
  const fee = feeResult.rows[0];
  if (!fee) return res.status(404).json({ error: 'Frais introuvable.' });

  const studentResult = await db.query('SELECT * FROM students WHERE id = $1', [fee.student_id]);
  const student = studentResult.rows[0];
  const schoolResult = await db.query('SELECT * FROM schools WHERE id = $1', [student.school_id]);
  const school = schoolResult.rows[0];

  const received_by = req.user.full_name || req.user.username;

  const paymentResult = await db.query(
    `INSERT INTO payments (student_fee_id, amount, method, reference, received_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [student_fee_id, amount, method || null, reference || null, received_by]
  );
  const payment = paymentResult.rows[0];

  try {
    await generateReceipt({ school, student, feeName: fee.fee_name, payment });
  } catch (err) {
    console.error('Erreur génération reçu:', err.message);
  }

  res.status(201).json({ ...payment, receipt_url: `/api/payments/${payment.id}/receipt` });
});

router.get('/payments/:id/receipt', requireAuth, requireAnyPermission('encaisser_paiements', 'voir_rapports_financiers'), (req, res) => {
  const filePath = require('path').join(__dirname, '..', 'receipts', `recu-${req.params.id}.pdf`);
  if (!require('fs').existsSync(filePath)) {
    return res.status(404).json({ error: 'Reçu introuvable.' });
  }
  res.download(filePath, `recu-${req.params.id}.pdf`);
});

// Relevé complet d'un élève : tous ses frais, paiements, et solde restant.
// Accessible au caissier (pour savoir combien encaisser) et à qui voit les rapports financiers.
router.get('/students/:studentId/statement', requireAuth, requireAnyPermission('encaisser_paiements', 'voir_rapports_financiers'), async (req, res) => {
  const { studentId } = req.params;

  const studentResult = await db.query('SELECT * FROM students WHERE id = $1', [studentId]);
  const student = studentResult.rows[0];
  if (!student) return res.status(404).json({ error: 'Élève introuvable.' });

  const feesResult = await db.query(
    `SELECT sf.id, sf.amount_due, sf.due_date, sf.school_year, ft.name AS fee_name
     FROM student_fees sf JOIN fee_types ft ON ft.id = sf.fee_type_id
     WHERE sf.student_id = $1`,
    [studentId]
  );

  let totalDue = 0;
  let totalPaid = 0;
  const feesWithPayments = [];

  for (const fee of feesResult.rows) {
    const paymentsResult = await db.query('SELECT * FROM payments WHERE student_fee_id = $1', [fee.id]);
    const paid = paymentsResult.rows.reduce((sum, p) => sum + Number(p.amount), 0);
    totalDue += Number(fee.amount_due);
    totalPaid += paid;
    feesWithPayments.push({ ...fee, paid, balance: Number(fee.amount_due) - paid, payments: paymentsResult.rows });
  }

  res.json({
    student,
    fees: feesWithPayments,
    total_due: totalDue,
    total_paid: totalPaid,
    total_balance: totalDue - totalPaid,
  });
});

// Tableau de bord global d'une école — réservé à voir_rapports_financiers
router.get('/schools/:schoolId/dashboard', requireAuth, requirePermission('voir_rapports_financiers'), async (req, res) => {
  const { schoolId } = req.params;

  const feesResult = await db.query(
    `SELECT sf.id, sf.amount_due, sf.due_date
     FROM student_fees sf JOIN students s ON s.id = sf.student_id
     WHERE s.school_id = $1`,
    [schoolId]
  );

  let totalDue = 0;
  let totalPaid = 0;
  let totalOverdue = 0;
  const today = new Date().toISOString().slice(0, 10);

  for (const fee of feesResult.rows) {
    const paidResult = await db.query(
      'SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE student_fee_id = $1',
      [fee.id]
    );
    const paid = Number(paidResult.rows[0].paid);
    totalDue += Number(fee.amount_due);
    totalPaid += paid;
    const balance = Number(fee.amount_due) - paid;
    if (balance > 0 && fee.due_date && fee.due_date < today) {
      totalOverdue += balance;
    }
  }

  res.json({
    school_id: Number(schoolId),
    total_due: totalDue,
    total_paid: totalPaid,
    total_pending: totalDue - totalPaid,
    total_overdue: totalOverdue,
  });
});

module.exports = router;
