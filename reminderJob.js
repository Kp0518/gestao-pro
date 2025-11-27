// reminderJob.js
require('dotenv').config();
const cron = require('node-cron');
const { pool } = require('./db'); // ajuste se seu db exporta diferente
const enviarMensagemWhatsApp = require('./enviarMensagem'); // agora usa UltraMSG


// CONFIG
const THRESHOLD_DAYS = parseInt(process.env.REMINDER_DAYS ||'30' , 10);// dias desde a última venda
const CRON_EXPRESSION_TEST = process.env.REMINDER_CRON || '* * * * *'; // a cada minuto (teste)
const CRON_EXPRESSION_PROD = '0 * * * *'; // produção: minuto 0 de cada hora

(async () => {
  await ensureLogTable();

  // cron em produção (roda todo início de hora)
  cron.schedule(CRON_EXPRESSION_PROD, async () => {
    console.log('[cron] rodando reminder pass em', new Date().toISOString());
    await runAutoReminderPass();
  });

  console.log('[reminderJob] agendado com expressão:', CRON_EXPRESSION_PROD);
})();

// cria tabela de log se não existir (executa uma vez)
async function ensureLogTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS envio_whatsapp_log (
        id SERIAL PRIMARY KEY,
        cpf VARCHAR(30),
        telefone VARCHAR(50),
        nome_cliente TEXT,
        status TEXT,
        sid TEXT,
        error_text TEXT,
        created_at TIMESTAMP DEFAULT now()
      );
    `);
  } catch(e) {
    console.error('não conseguiu criar envio_whatsapp_log', e);
  }
}

async function runAutoReminderPass() {
  try {
    // busca clientes cuja última venda foi antes do threshold e ainda não contatados
    const sql = `
      WITH last_sale AS (
        SELECT cpf, MAX(data_venda) AS last_sale_at
        FROM vendas
        GROUP BY cpf
      )
      SELECT ls.cpf, ls.last_sale_at, c.nome AS nome_cliente, c.telefone
      FROM last_sale ls
      JOIN clientes c ON regexp_replace(c.cpf, '\\D', '', 'g') = ls.cpf
      WHERE ls.last_sale_at < now() - ($1::interval)
        AND (c.ultimo_contato_enviado IS DISTINCT FROM TRUE)
      LIMIT 200;
    `;
    const { rows } = await pool.query(sql, [`${THRESHOLD_DAYS} days`]);

    if (!rows.length) {
      console.log('[reminder] nada a enviar nesta passada');
      return;
    }

    for (const r of rows) {
      const cpf = r.cpf;
      const nome = r.nome_cliente || 'Cliente';
      const telefone = r.telefone;
      if (!telefone) {
        console.warn(`[reminder] pular ${cpf} sem telefone`);
        continue;
      }
      try {
        console.log(`[reminder] enviando para ${nome} (${telefone}) — última venda ${r.last_sale_at}`);
        const msg = await enviarMensagemWhatsApp(telefone, nome); // seu módulo já formata o "to"
        // marcar como enviado
        await pool.query(`UPDATE clientes SET ultimo_contato_enviado = TRUE WHERE regexp_replace(cpf, '\\D', '', 'g') = $1`, [cpf]);
        // log sucesso
        await pool.query(
          `INSERT INTO envio_whatsapp_log (cpf, telefone, nome_cliente, status,) VALUES ($1,$2,$3,$4,$5)`,
          [cpf, telefone, nome, 'sent']);
        ;
        console.log(`[reminder] enviado OK para ${cpf}`);
      } catch (err) {
        console.error(`[reminder] falha ao enviar para ${cpf}`, err && err.message ? err.message : err);
        // log erro
        try {
          await pool.query(
            `INSERT INTO envio_whatsapp_log (cpf, telefone, nome_cliente, status, error_text) VALUES ($1,$2,$3,$4,$5)`,
            [cpf, telefone, nome, 'failed', err && err.message ? err.message : JSON.stringify(err)]
          );
        } catch(e2){
          console.error('erro ao gravar log de falha', e2);
        }
      }
    }
  } catch (e) {
    console.error('[reminder] erro na passada principal', e);
  }
}

// inicialização
(async () => {
  await ensureLogTable();
  // use CRON_EXPRESSION_TEST enquanto estiver testando
  cron.schedule(CRON_EXPRESSION_TEST, async () => {
    console.log('[cron] rodando reminder pass em', new Date().toISOString());
    await runAutoReminderPass();
  });
  console.log('[reminderJob] agendado com expressão:', CRON_EXPRESSION_TEST);
})();

module.exports = { runAutoReminderPass };
 