require('dotenv').config();
const enviarMensagem = require('./enviarMensagem');

(async () => {
  console.log(await enviarMensagem("11945795277", "Teste Manual"));
})();
