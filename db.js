const { Pool } = require('pg');

const pool = new Pool({
  user: 'postgres',
  host: 'localhost',
  database: 'gestao_pro',
  password: '351854',
  port: 5433,
});

pool.connect()
  .then(() => {
    console.log('✅ Conexão com PostgreSQL bem-sucedida!');
  })
  .catch((err) => {
    console.error('❌ Erro ao conectar com o banco de dados:', err.stack);
  });

module.exports = { pool };