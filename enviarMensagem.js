require('dotenv').config();
const axios = require('axios');

module.exports = async function enviarMensagemWhatsApp(numero, nomeCliente) {
  try {
    const url = `https://api.ultramsg.com/${process.env.ULTRA_INSTANCE}/messages/chat`;

    const body = {
      token: process.env.ULTRA_TOKEN,
      to: `55${numero.replace(/\D/g, '')}`,
      body: `Olá ${nomeCliente}, estamos com novidades especiais aqui na loja!`
    };

    const res = await axios.post(url, body);

    return {
      ok: true,
      response: res.data
    };

  } catch (err) {
    console.error("Erro ULTRA:", err.response?.data || err.message);
    throw err;
  }
};
