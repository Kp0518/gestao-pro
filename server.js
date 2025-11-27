const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const path = require('path');
const appGestao = require('./app'); // importa seu app.js

const app = express();
const PORT = 3000;

// Configuração do middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: 'gestaopro_secret',
  resave: false,
  saveUninitialized: true
}));

// Página de login
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});

// Lógica de autenticação
app.post('/login', (req, res) => {
  const { username, password } = req.body;

  // Aqui você pode integrar com banco depois
  if (username === 'admin' && password === '1234') {
    req.session.authenticated = true;
    res.redirect('/dashboard');
  } else {
    res.send('Usuário ou senha inválidos. <a href="/login">Tentar novamente</a>');
  }
});

// Protege rotas que exigem login
function authMiddleware(req, res, next) {
  if (req.session.authenticated) {
    next();
  } else {
    res.redirect('/login');
  }
}

// Página principal (dashboard)
app.get('/dashboard', authMiddleware, (req, res) => {
  res.send('<h1>Bem-vindo ao Dashboard!</h1><a href="/logout">Sair</a>');
});

// Logout
app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

appGestao.listen(PORT, () => {
  console.log(`🚀 Gestão Pro rodando em http://localhost:${PORT}`);
});
