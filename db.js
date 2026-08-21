// db.js
// Connexion PostgreSQL (Supabase) via un pool de connexions.
// Le schéma est créé automatiquement au démarrage si les tables n'existent pas encore.
//
// Variable d'environnement requise : DATABASE_URL
// Sur Supabase : Project Settings > Database > Connection string (mode "Transaction" ou "Session").
// Sur Render : ajoute DATABASE_URL dans Environment > Environment Variables.

const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  console.warn('ATTENTION : la variable d\'environnement DATABASE_URL n\'est pas définie.');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }, // requis par Supabase
});

async function query(text, params) {
  return pool.query(text, params);
}

// Exécute plusieurs requêtes dans une transaction (utilisé pour les saisies groupées :
// appel de classe, notes de classe, assignation de frais à toute une classe).
async function transaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      currency TEXT DEFAULT 'USD',
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id),
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      title TEXT,
      full_name TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    );

    -- Permissions individuelles accordées à chaque utilisateur par le directeur.
    -- Remplace le système de rôles fixes : le directeur choisit exactement ce que
    -- chaque personne peut faire, plutôt que de piocher dans une liste de rôles figés.
    CREATE TABLE IF NOT EXISTS user_permissions (
      user_id INTEGER NOT NULL REFERENCES users(id),
      permission_key TEXT NOT NULL,
      PRIMARY KEY (user_id, permission_key)
    );

    CREATE TABLE IF NOT EXISTS students (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id),
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      class_name TEXT,
      status TEXT DEFAULT 'active',
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS fee_types (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id),
      name TEXT NOT NULL,
      default_amount NUMERIC NOT NULL,
      period TEXT
    );

    CREATE TABLE IF NOT EXISTS student_fees (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id),
      fee_type_id INTEGER NOT NULL REFERENCES fee_types(id),
      amount_due NUMERIC NOT NULL,
      due_date TEXT,
      school_year TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      student_fee_id INTEGER NOT NULL REFERENCES student_fees(id),
      amount NUMERIC NOT NULL,
      payment_date TIMESTAMPTZ DEFAULT now(),
      method TEXT,
      reference TEXT,
      received_by TEXT
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id),
      name TEXT NOT NULL,
      coefficient NUMERIC DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS terms (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id),
      name TEXT NOT NULL,
      school_year TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS grades (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id),
      subject_id INTEGER NOT NULL REFERENCES subjects(id),
      term_id INTEGER NOT NULL REFERENCES terms(id),
      score NUMERIC NOT NULL,
      max_score NUMERIC DEFAULT 20,
      comment TEXT,
      entered_by TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(student_id, subject_id, term_id)
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id),
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      recorded_by TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(student_id, date)
    );

    -- Plan comptable des dépenses (catalogue fixe, commun à toutes les écoles,
    -- inspiré du SYSCOHADA). Rempli automatiquement plus bas si vide.
    CREATE TABLE IF NOT EXISTS expense_categories (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );

    -- Sorties de caisse (dépenses). Toute personne sans la permission
    -- voir_rapports_financiers ou emettre_depenses n'a accès à aucune de ces
    -- lignes — voir routes/finance.js.
    CREATE TABLE IF NOT EXISTS expenses (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id),
      category_code TEXT NOT NULL REFERENCES expense_categories(code),
      amount NUMERIC NOT NULL,
      motif TEXT NOT NULL,
      expense_date TEXT NOT NULL,
      method TEXT,
      reference TEXT,
      authorized_by TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_expenses_school_date ON expenses(school_id, expense_date);
    CREATE INDEX IF NOT EXISTS idx_students_school ON students(school_id);
    CREATE INDEX IF NOT EXISTS idx_student_fees_student ON student_fees(student_id);
    CREATE INDEX IF NOT EXISTS idx_payments_student_fee ON payments(student_fee_id);
    CREATE INDEX IF NOT EXISTS idx_grades_student_term ON grades(student_id, term_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_student_date ON attendance(student_id, date);
    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);
  `);

  const categories = [
    ['601', 'Fournitures pédagogiques'],
    ['602', 'Fournitures de bureau et administration'],
    ['604', 'Alimentation / cantine'],
    ['605', 'Matériel et entretien général'],
    ['606', 'Frais médicaux / infirmerie'],
    ['611', 'Transport et déplacement'],
    ['613', 'Frais d\'examens officiels (TENAFEP, examens d\'État)'],
    ['622', 'Location (bâtiment, équipement)'],
    ['624', 'Entretien et réparations'],
    ['625', 'Assurances'],
    ['628', 'Télécommunications (internet, téléphone)'],
    ['631', 'Frais bancaires / mobile money'],
    ['641', 'Impôts et taxes'],
    ['646', 'Formation continue du personnel'],
    ['658', 'Charges diverses / imprévus'],
    ['661', 'Salaires et charges — personnel enseignant'],
    ['662', 'Salaires et charges — personnel administratif'],
    ['671', 'Charges exceptionnelles (sinistres, réparations imprévues)'],
    ['681', 'Investissements (mobilier, équipement informatique)'],
  ];
  for (const [code, name] of categories) {
    await pool.query(
      'INSERT INTO expense_categories (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING',
      [code, name]
    );
  }

  // Migrations pour les bases créées avec une version antérieure du schéma
  // (ex: colonne "role" obligatoire, remplacée par le système de permissions).
  // Chaque instruction est indépendante et sans effet si déjà appliquée.
  const migrations = [
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS title TEXT',
    'ALTER TABLE users ALTER COLUMN role DROP NOT NULL',
  ];
  for (const sql of migrations) {
    try {
      await pool.query(sql);
    } catch (err) {
      // Ignoré : la colonne "role" peut ne pas exister sur une base neuve,
      // ou la migration a déjà été appliquée précédemment.
    }
  }

  console.log('Schéma PostgreSQL vérifié/créé.');
}

module.exports = { query, transaction, pool, initSchema };
