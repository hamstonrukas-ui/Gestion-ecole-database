// receipts/generateReceipt.js
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const RECEIPTS_DIR = path.join(__dirname, '..', 'receipts');
if (!fs.existsSync(RECEIPTS_DIR)) fs.mkdirSync(RECEIPTS_DIR, { recursive: true });

/**
 * Génère un reçu PDF pour un paiement et retourne le chemin du fichier.
 * @param {object} data - { school, student, feeName, payment }
 */
function generateReceipt({ school, student, feeName, payment }) {
  const filePath = path.join(RECEIPTS_DIR, `recu-${payment.id}.pdf`);
  const doc = new PDFDocument({ size: 'A5', margin: 40 });
  const stream = fs.createWriteStream(filePath);
  doc.pipe(stream);

  doc.fontSize(16).text(school.name, { align: 'center' });
  doc.moveDown(0.3);
  doc.fontSize(12).text('Reçu de paiement', { align: 'center' });
  doc.moveDown(1);

  doc.fontSize(10);
  doc.text(`Reçu N° : ${payment.id}`);
  doc.text(`Date : ${new Date(payment.payment_date || Date.now()).toLocaleString('fr-FR')}`);
  doc.moveDown(0.5);

  doc.text(`Élève : ${student.first_name} ${student.last_name}`);
  if (student.class_name) doc.text(`Classe : ${student.class_name}`);
  doc.moveDown(0.5);

  doc.text(`Frais concerné : ${feeName}`);
  doc.font('Helvetica-Bold').text(`Montant payé : ${payment.amount} ${school.currency || 'USD'}`);
  doc.font('Helvetica');
  if (payment.method) doc.text(`Mode de paiement : ${payment.method}`);
  if (payment.reference) doc.text(`Référence : ${payment.reference}`);
  if (payment.received_by) doc.text(`Reçu par : ${payment.received_by}`);

  doc.moveDown(2);
  doc.fontSize(8).fillColor('gray').text(
    "Ce reçu fait foi de paiement. Conservez-le.",
    { align: 'center' }
  );

  doc.end();

  return new Promise((resolve, reject) => {
    stream.on('finish', () => resolve(filePath));
    stream.on('error', reject);
  });
}

module.exports = { generateReceipt, RECEIPTS_DIR };
