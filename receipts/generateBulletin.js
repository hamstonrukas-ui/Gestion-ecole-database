// receipts/generateBulletin.js
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const BULLETINS_DIR = path.join(__dirname, '..', 'receipts', 'bulletins');
if (!fs.existsSync(BULLETINS_DIR)) fs.mkdirSync(BULLETINS_DIR, { recursive: true });

/**
 * Génère un bulletin PDF pour un élève sur une période, avec moyenne pondérée par coefficient.
 * @param {object} data - { school, student, term, gradesWithSubjects }
 *   gradesWithSubjects: [{ subject_name, coefficient, score, max_score, comment }]
 */
function generateBulletin({ school, student, term, gradesWithSubjects }) {
  const filePath = path.join(BULLETINS_DIR, `bulletin-${student.id}-${term.id}.pdf`);
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const stream = fs.createWriteStream(filePath);
  doc.pipe(stream);

  doc.fontSize(18).text(school.name, { align: 'center' });
  doc.fontSize(13).text('Bulletin scolaire', { align: 'center' });
  doc.moveDown(0.5);
  doc.fontSize(10).text(`${term.name} — Année scolaire ${term.school_year}`, { align: 'center' });
  doc.moveDown(1.5);

  doc.fontSize(11);
  doc.text(`Élève : ${student.first_name} ${student.last_name}`);
  if (student.class_name) doc.text(`Classe : ${student.class_name}`);
  doc.moveDown(1);

  // En-tête du tableau
  const colX = { subject: 50, coef: 260, score: 330, max: 400, comment: 460 };
  const rowStart = doc.y;
  doc.font('Helvetica-Bold').fontSize(10);
  doc.text('Matière', colX.subject, rowStart);
  doc.text('Coef.', colX.coef, rowStart);
  doc.text('Note', colX.score, rowStart);
  doc.text('/ Max', colX.max, rowStart);
  doc.text('Commentaire', colX.comment, rowStart);
  doc.moveDown(0.5);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
  doc.moveDown(0.3);

  doc.font('Helvetica').fontSize(10);
  let totalWeighted = 0;
  let totalCoef = 0;

  for (const g of gradesWithSubjects) {
    const y = doc.y;
    doc.text(g.subject_name, colX.subject, y, { width: 200 });
    doc.text(String(g.coefficient), colX.coef, y);
    doc.text(String(g.score), colX.score, y);
    doc.text(String(g.max_score), colX.max, y);
    doc.text(g.comment || '-', colX.comment, y, { width: 85 });
    doc.moveDown(0.7);

    // Moyenne pondérée ramenée sur 20
    const normalized = (g.score / g.max_score) * 20;
    totalWeighted += normalized * g.coefficient;
    totalCoef += g.coefficient;
  }

  const average = totalCoef > 0 ? (totalWeighted / totalCoef).toFixed(2) : 'N/A';

  doc.moveDown(1);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(12).text(`Moyenne générale : ${average} / 20`);

  doc.moveDown(2);
  doc.fontSize(8).fillColor('gray').font('Helvetica').text(
    'Document généré automatiquement.',
    { align: 'center' }
  );

  doc.end();

  return new Promise((resolve, reject) => {
    stream.on('finish', () => resolve({ filePath, average }));
    stream.on('error', reject);
  });
}

module.exports = { generateBulletin, BULLETINS_DIR };
