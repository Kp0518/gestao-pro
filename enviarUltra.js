// enviarUltra.js
require('dotenv').config();
const axios = require('axios');
const { pool } = require('./db'); // ajusta caso seu export em db.js seja diferente

const ULTRA_INSTANCE = process.env.ULTRA_INSTANCE;
const ULTRA_TOKEN = process.env.ULTRA_TOKEN;

if (!ULTRA_INSTANCE || !ULTRA_TOKEN) {
  console.warn('[enviarUltra] variável ULTRA_INSTANCE/ULTRA_TOKEN não configurada no .env');
}

async function logEnvio({ cpf, telefone, nome_cliente, status, sid, error_text }) {
  try {
    const query = `
      INSERT INTO envio_whatsapp_log (cpf, telefone, nome_cliente, status, sid, error_text)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, created_at
    `;
    const values = [cpf, telefone, nome_cliente, status, sid, error_text];
    if (!pool) return null;
    const res = await pool.query(query, values);
    return res.rows[0];
  } catch (err) {
    console.error('[enviarUltra][log] erro ao gravar log:', err.message || err);
    return null;
  }
}

/**
 * enviarMensagemUltra
 * @param {string} telefone no formato sem "+" e com código do país (ex: 5511999999999)
 * @param {string} texto mensagem
 * @param {object} meta { cpf, nome_cliente }
 */
async function enviarMensagemUltra(telefone, texto, meta = {}) {
  const url = `https://api.ultramsg.com/${ULTRA_INSTANCE}/messages/chat`;
  const body = {
    token: ULTRA_TOKEN,
    to: telefone,
    body: texto
  };

  try {
    const res = await axios.post(url, body);
    // resposta típica: { "sent":"true","message":"ok","id":1 }
    const data = res.data;
    await logEnvio({
      cpf: meta.cpf || null,
      telefone,
      nome_cliente: meta.nome_cliente || null,
      status: data.sent === 'true' || data.sent === true ? 'sent' : 'error',
      sid: String(data.id || ''),
      error_text: data.message ? String(data.message) : null
    });
    console.log(`[enviarUltra] Mensagem enviada para ${meta.nome_cliente || telefone}`, data);
    return data;
  } catch (err) {
    const errBody = err.response?.data || err.message || String(err);
    console.error('[enviarUltra] Erro ao enviar mensagem via UltraMsg:', errBody);
    await logEnvio({
      cpf: meta.cpf || null,
      telefone,
      nome_cliente: meta.nome_cliente || null,
      status: 'error',
      sid: null,
      error_text: typeof errBody === 'string' ? errBody : JSON.stringify(errBody)
    });
    throw err;
  }
}

module.exports = { enviarMensagemUltra, logEnvio };
