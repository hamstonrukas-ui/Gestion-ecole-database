// app.js
const express = require('express');
const cors = require('cors');
const { initSchema } = require('./db');

const authRoutes = require('./routes/auth');
const schoolsStudentsRoutes = require('./routes/schoolsStudents');
const feesRoutes = require('./routes/fees');
const paymentsRoutes = require('./routes/payments');
const academicsRoutes = require('./routes/academics');
const attendanceRoutes = require('./routes/attendance');
const financeRoutes = require('./routes/finance');

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api', authRoutes);
app.use('/api', schoolsStudentsRoutes);
app.use('/api', feesRoutes);
app.use('/api', paymentsRoutes);
app.use('/api', academicsRoutes);
app.use('/api', attendanceRoutes);
app.use('/api', financeRoutes);

app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'API de gestion scolaire — PostgreSQL/Supabase' });
});

const PORT = process.env.PORT || 3000;

initSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Serveur démarré sur le port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Erreur lors de l\'initialisation du schéma :', err.message);
    process.exit(1);
  });
