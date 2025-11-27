document.getElementById('loginForm').addEventListener('submit', function(e) {
    e.preventDefault();
    const usuario = document.getElementById('usuario').value;
    const senha = document.getElementById('senha').value;

    // Simulação: usuário fixo
    if (usuario === 'admin' && senha === '1234') {
        window.location.href = 'dashboard.html';
    } else {
        document.getElementById('mensagem-erro').style.display = 'block';
    }
});
