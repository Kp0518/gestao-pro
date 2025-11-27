  // Arquivo: app.js (corrigido)
const express = require('express');
const path = require('path');
const bodyParser = require('body-parser');
const { pool } = require('./db');

require('./reminderJob');

// imports adicionais (cole aqui)
const enviarMensagemWhatsApp = require('./enviarMensagem'); // ajuste caminho se estiver em utils/
const cron = require('node-cron');
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// === ROTAS DE CLIENTES
app.post('/login', async (req, res) => {
  const { email, senha } = req.body;
  try {
    const result = await pool.query('SELECT * FROM usuarios WHERE email = $1 AND senha = $2', [email, senha]);
    res.json({ sucesso: result.rows.length > 0 });
  } catch (error) {
    console.error('Erro ao fazer login:', error);
    res.status(500).json({ sucesso: false, erro: 'Erro no servidor' });
  }
});

// GET - retorna lista de clientes inativos (sem enviar mensagens)
app.get('/clientes-inativos', async (req, res) => {
  try {
    const query = `
      SELECT c.id, c.nome, c.cpf, c.email, c.telefone, MAX(v.data_venda) AS ultima_compra
      FROM clientes c
      LEFT JOIN vendas v ON c.cpf = v.cpf
      GROUP BY c.id
      HAVING (CURRENT_DATE - COALESCE(MAX(v.data_venda), c.data_cadastro)) > 30
      ORDER BY ultima_compra;
    `;
    const { rows } = await pool.query(query);
    res.json({ sucesso: true, clientes: rows });
  } catch (err) {
    console.error('Erro ao buscar clientes inativos:', err);
    res.status(500).json({ sucesso: false, erro: 'Erro ao buscar clientes inativos' });
  }
});

// POST - aciona envio imediato (útil para botão no front ou testes)
app.post('/clientes-inativos/enviar', async (req, res) => {
  try {
    // Reutilizamos a mesma query que a GET
    const query = `
      SELECT c.id, c.nome, c.cpf, c.email, c.telefone, MAX(v.data_venda) AS ultima_compra
      FROM clientes c
      LEFT JOIN vendas v ON c.cpf = v.cpf
      GROUP BY c.id
      HAVING (CURRENT_DATE - COALESCE(MAX(v.data_venda), c.data_cadastro)) > 30
      ORDER BY ultima_compra;
    `;
    const { rows } = await pool.query(query);

    if (!rows || rows.length === 0) {
      return res.json({ sucesso: true, mensagem: 'Nenhum cliente inativo encontrado.' });
    }

    // Envia mensagem para cada cliente (aguarda para evitar excesso)
    for (const cliente of rows) {
      if (cliente.telefone) {
        try {
          await enviarMensagemWhatsApp(cliente.telefone, cliente.nome);
        } catch (errInner) {
          console.error(`Erro ao enviar para ${cliente.nome}:`, errInner);
        }
      } else {
        console.log(`Cliente ${cliente.nome} sem telefone cadastrado.`);
      }
    }

    res.json({ sucesso: true, mensagem: 'Envio acionado.', total: rows.length });
  } catch (err) {
    console.error('Erro ao enviar lembretes:', err);
    res.status(500).json({ sucesso: false, erro: 'Erro ao enviar lembretes' });
  }
});



app.post('/cadastro_cliente', async (req, res) => {
  const { nome, cpf, email, telefone } = req.body;
  try {
    const existe = await pool.query('SELECT * FROM clientes WHERE cpf = $1', [cpf]);
    if (existe.rows.length > 0) return res.json({ sucesso: false, erro: 'CPF já cadastrado.' });
    await pool.query('INSERT INTO clientes (nome, cpf, email, telefone, data_cadastro) VALUES ($1, $2, $3, $4, NOW())', [nome, cpf, email, telefone]);
    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao cadastrar cliente:', error);
    res.status(500).json({ sucesso: false });
  }
});

app.get('/clientes', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const offset = (page - 1) * limit;
  try {
    const result = await pool.query('SELECT * FROM clientes ORDER BY data_cadastro DESC LIMIT $1 OFFSET $2', [limit, offset]);
    const total = await pool.query('SELECT COUNT(*) FROM clientes');
    const totalPages = Math.ceil(total.rows[0].count / limit);
    res.json({ sucesso: true, clientes: result.rows, page, totalPages });
  } catch (error) {
    console.error('Erro ao buscar clientes:', error);
    res.status(500).json({ sucesso: false });
  }
});

app.get('/clientes/cpf/:cpf', async (req, res) => {
  const { cpf } = req.params;
  try {
    const result = await pool.query('SELECT nome FROM clientes WHERE cpf = $1', [cpf]);
    if (result.rows.length > 0) {
      res.json({ sucesso: true, nome: result.rows[0].nome });
    } else {
      res.json({ sucesso: false });
    }
  } catch (error) {
    console.error('Erro ao buscar cliente por CPF:', error);
    res.status(500).json({ sucesso: false });
  }
});

app.put('/clientes/:id', async (req, res) => {
  const { id } = req.params;
  const { nome, cpf, email, telefone } = req.body;
  try {
    await pool.query('UPDATE clientes SET nome = $1, cpf = $2, email = $3, telefone = $4 WHERE id = $5', [nome, cpf, email, telefone, id]);
    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao editar cliente:', error);
    res.status(500).json({ sucesso: false });
  }
});

app.delete('/clientes/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM clientes WHERE id = $1', [id]);
    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao excluir cliente:', error);
    res.status(500).json({ sucesso: false });
  }
});

app.get('/exportar-clientes/pdf', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM clientes ORDER BY data_cadastro DESC');
    const doc = new PDFDocument({ margin: 30 });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=clientes.pdf');
    doc.pipe(res);

    doc.fontSize(18).text('Lista de Clientes - Gestão Pro', { align: 'center' });
    doc.moveDown();

    result.rows.forEach((cliente, index) => {
      doc.fontSize(12)
        .text(`${index + 1}. Nome: ${cliente.nome}`)
        .text(`   CPF: ${cliente.cpf}`)
        .text(`   E-mail: ${cliente.email}`)
        .text(`   Telefone: ${cliente.telefone}`)
        .text(`   Data de Cadastro: ${new Date(cliente.data_cadastro).toLocaleDateString('pt-BR')}`)
        .moveDown();
    });

    doc.end();
  } catch (error) {
    console.error('Erro ao exportar PDF:', error);
    res.status(500).send('Erro ao gerar PDF');
  }
});

app.get('/exportar-clientes/excel', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM clientes ORDER BY data_cadastro DESC');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Clientes');

    worksheet.columns = [
      { header: 'Nome', key: 'nome' },
      { header: 'CPF', key: 'cpf' },
      { header: 'E-mail', key: 'email' },
      { header: 'Telefone', key: 'telefone' },
      { header: 'Data de Cadastro', key: 'data_cadastro' },
    ];

    result.rows.forEach(cliente => worksheet.addRow(cliente));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=clientes.xlsx');
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Erro ao exportar Excel:', error);
    res.status(500).send('Erro ao exportar Excel');
  }
});

// Registrar venda
app.post('/vendas', async (req, res) => {
  const { cpf, nome_cliente, produto, valor, quantidade } = req.body;

  try {
    const estoqueResult = await pool.query('SELECT quantidade FROM estoque WHERE produto = $1', [produto]);

    if (estoqueResult.rows.length === 0) {
      return res.status(400).json({ sucesso: false, erro: 'Produto não encontrado no estoque.' });
    }

    const estoqueAtual = estoqueResult.rows[0].quantidade;

    if (estoqueAtual < quantidade) {
      return res.status(400).json({ sucesso: false, erro: 'Estoque insuficiente.' });
    }

    await pool.query(
      'INSERT INTO vendas (cpf, nome_cliente, produto, valor, quantidade) VALUES ($1, $2, $3, $4, $5)',
      [cpf, nome_cliente, produto, valor, quantidade]
    );

    await pool.query(
      'UPDATE estoque SET quantidade = quantidade - $1 WHERE produto = $2',
      [quantidade, produto]
    );
// PASSO 3 — resetar flag de reenvio
await pool.query(`
  UPDATE clientes
  SET ultimo_contato_enviado = FALSE
  WHERE regexp_replace(cpf, '\\D', '', 'g') = $1
`, [cpf]);

    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao registrar venda:', error);
    res.status(500).json({ sucesso: false });
  }
});

// Listar vendas
app.get('/vendas', async (req, res) => {
  try {
    const resultado = await pool.query('SELECT * FROM vendas ORDER BY data_venda DESC');
    res.json({ sucesso: true, vendas: resultado.rows });
  } catch (error) {
    console.error('Erro ao listar vendas:', error);
    res.status(500).json({ sucesso: false });
  }
});

// Atualizar venda
app.put('/vendas/:id', async (req, res) => {
  const { id } = req.params;
  const { cpf, nome_cliente, produto, valor, quantidade } = req.body;

  try {
    await pool.query(
      'UPDATE vendas SET cpf = $1, nome_cliente = $2, produto = $3, valor = $4, quantidade = $5 WHERE id = $6',
      [cpf, nome_cliente, produto, valor, quantidade, id]
    );

    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao atualizar venda:', error);
    res.status(500).json({ sucesso: false, erro: 'Erro ao atualizar venda' });
  }
});

// Excluir venda
app.delete('/vendas/:id', async (req, res) => {
  const { id } = req.params;

  try {
    await pool.query('DELETE FROM vendas WHERE id = $1', [id]);
    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao excluir venda:', error);
    res.status(500).json({ sucesso: false, erro: 'Erro ao excluir venda' });
  }
});

// Buscar cliente pelo CPF com máscara (para uso na venda)
app.get('/clientes/cpf/:cpf', async (req, res) => {
  const cpf = req.params.cpf; // CPF com máscara (ex: 123.456.789-00)
  try {
    const resultado = await pool.query('SELECT nome FROM clientes WHERE cpf = $1', [cpf]);
    if (resultado.rows.length > 0) {
      res.json({ sucesso: true, nome: resultado.rows[0].nome });
    } else {
      res.json({ sucesso: false, erro: 'Cliente não encontrado' });
    }
  } catch (error) {
    console.error('Erro ao buscar cliente por CPF:', error);
    res.status(500).json({ sucesso: false, erro: 'Erro no servidor' });
  }
});

// Exportar vendas para PDF

app.get('/exportar-vendas/pdf', async (req, res) => {
  try {
    const resultado = await pool.query('SELECT * FROM vendas ORDER BY data_venda DESC');
    const doc = new PDFDocument({ margin: 30 });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=vendas.pdf');
    doc.pipe(res);

    doc.fontSize(18).text('Relatório de Vendas - Gestão Pro', { align: 'center' });
    doc.moveDown();

    resultado.rows.forEach((venda, i) => {
      doc
        .fontSize(12)
        .text(`${i + 1}. CPF: ${venda.cpf}`)
        .text(`   Cliente: ${venda.nome_cliente}`)
        .text(`   Produto: ${venda.produto}`)
        .text(`   Valor: R$ ${Number(venda.valor).toFixed(2).replace('.', ',')}`)
        .text(`   Quantidade: ${venda.quantidade}`)
        .text(`   Data: ${new Date(venda.data_venda).toLocaleDateString('pt-BR')}`)
        .moveDown();
    });

    doc.end();
  } catch (error) {
    console.error('Erro ao exportar PDF de vendas:', error);
    res.status(500).send('Erro ao gerar PDF');
  }
});

// Exportar vendas para Excel

app.get('/exportar-vendas/excel', async (req, res) => {
  try {
    const resultado = await pool.query('SELECT * FROM vendas ORDER BY data_venda DESC');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Vendas');

    worksheet.columns = [
      { header: 'CPF', key: 'cpf' },
      { header: 'Cliente', key: 'nome_cliente' },
      { header: 'Produto', key: 'produto' },
      { header: 'Valor', key: 'valor' },
      { header: 'Quantidade', key: 'quantidade' },
      { header: 'Data', key: 'data_venda' },
    ];

    resultado.rows.forEach(venda => {
      worksheet.addRow({
        ...venda,
        data_venda: new Date(venda.data_venda).toLocaleDateString('pt-BR')
      });
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=vendas.xlsx');
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Erro ao exportar vendas em Excel:', error);
    res.status(500).send('Erro ao gerar Excel');
  }
});

// GET - Listar lançamentos
app.get('/financeiro', async (req, res) => {
  try {
    const resultado = await pool.query(
      'SELECT * FROM financeiro ORDER BY data_lancamento DESC'
    );
    res.json({ sucesso: true, lancamentos: resultado.rows });
  } catch (erro) {
    console.error('Erro ao buscar lançamentos:', erro);
    res.status(500).json({ sucesso: false });
  }
});

// PUT - Atualizar lançamento
app.put('/financeiro/:id', async (req, res) => {
  const { id } = req.params;
  const { tipo, descricao, valor, data_lancamento } = req.body;

  try {
    await pool.query(
      'UPDATE financeiro SET tipo = $1, descricao = $2, valor = $3, data_lancamento = $4 WHERE id = $5',
      [tipo, descricao, valor, data_lancamento, id]
    );
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao atualizar lançamento:', erro);
    res.status(500).json({ sucesso: false, erro: 'Erro ao atualizar lançamento' });
  }
});

// DELETE - Excluir lançamento
app.delete('/financeiro/:id', async (req, res) => {
  const { id } = req.params;

  try {
    await pool.query('DELETE FROM financeiro WHERE id = $1', [id]);
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao excluir lançamento:', erro);
    res.status(500).json({ sucesso: false, erro: 'Erro ao excluir lançamento' });
  }
}); 
app.get('/exportar-financeiro/pdf', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM financeiro ORDER BY data_lancamento DESC');
    const doc = new PDFDocument({ margin: 30 });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=financeiro.pdf');
    doc.pipe(res);

    doc.fontSize(18).text('Relatório Financeiro - Gestão Pro', { align: 'center' });
    doc.moveDown();

    result.rows.forEach((item, index) => {
      doc
        .fontSize(12)
        .text(`${index + 1}. Tipo: ${item.tipo.toUpperCase()}`)
        .text(`   Descrição: ${item.descricao}`)
        .text(`   Valor: R$ ${Number(item.valor).toFixed(2).replace('.', ',')}`)
        .text(`   Data: ${new Date(item.data_lancamento).toLocaleDateString('pt-BR')}`)
        .moveDown();
    });

    doc.end();
  } catch (erro) {
    console.error('Erro ao exportar financeiro em PDF:', erro);
    res.status(500).send('Erro ao gerar PDF');
  }
});

app.get('/exportar-financeiro/excel', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM financeiro ORDER BY data_lancamento DESC');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Financeiro');

    worksheet.columns = [
      { header: 'Tipo', key: 'tipo', width: 10 },
      { header: 'Descrição', key: 'descricao', width: 40 },
      { header: 'Valor', key: 'valor', width: 15 },
      { header: 'Data', key: 'data_lancamento', width: 15 }
    ];

    result.rows.forEach(item => worksheet.addRow(item));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=financeiro.xlsx');
    await workbook.xlsx.write(res);
    res.end();
  } catch (erro) {
    console.error('Erro ao exportar financeiro em Excel:', erro);
    res.status(500).send('Erro ao gerar Excel');
  }
});

// POST - Cadastrar novo lançamento
app.post('/financeiro', async (req, res) => {
  const { tipo, descricao, valor, data_lancamento } = req.body;

  try {
    await pool.query(
      'INSERT INTO financeiro (tipo, descricao, valor, data_lancamento) VALUES ($1, $2, $3, $4)',
      [tipo, descricao, valor, data_lancamento]
    );
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao cadastrar lançamento:', erro);
    res.status(500).json({ sucesso: false, erro: 'Erro ao cadastrar lançamento' });
  }
});

// POST - Cadastrar produto
app.post('/estoque', async (req, res) => {
  const { produto, quantidade, preco, categoria } = req.body;
  try {
    await pool.query(
      'INSERT INTO estoque (produto, quantidade, preco, categoria) VALUES ($1, $2, $3, $4)',
      [produto, quantidade, preco, categoria]
    );
    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao cadastrar produto:', error);
    res.status(500).json({ sucesso: false });
  }
});

// GET - Listar produtos
app.get('/estoque', async (req, res) => {
  try {
    const resultado = await pool.query('SELECT * FROM estoque ORDER BY data_cadastro DESC');
    res.json({ sucesso: true, produtos: resultado.rows });
  } catch (error) {
    console.error('Erro ao listar produtos:', error);
    res.status(500).json({ sucesso: false });
  }
});

// PUT - Editar produto
app.put('/estoque/:id', async (req, res) => {
  const { id } = req.params;
  const { produto, quantidade, preco, categoria } = req.body;
  try {
    await pool.query(
      'UPDATE estoque SET produto = $1, quantidade = $2, preco = $3, categoria = $4 WHERE id = $5',
      [produto, quantidade, preco, categoria, id]
    );
    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao editar produto:', error);
    res.status(500).json({ sucesso: false });
  }
});

// DELETE - Excluir produto
app.delete('/estoque/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM estoque WHERE id = $1', [id]);
    res.json({ sucesso: true });
  } catch (error) {
    console.error('Erro ao excluir produto:', error);
    res.status(500).json({ sucesso: false });
  }
});

// EXPORTAR - PDF
app.get('/exportar-estoque/pdf', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM estoque ORDER BY data_cadastro DESC');
    const doc = new PDFDocument({ margin: 30 });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=estoque.pdf');
    doc.pipe(res);

    doc.fontSize(18).text('Relatório de Estoque - Gestão Pro', { align: 'center' });
    doc.moveDown();

    result.rows.forEach((item, index) => {
      doc
        .fontSize(12)
        .text(`${index + 1}. Produto: ${item.produto}`)
        .text(`   Quantidade: ${item.quantidade}`)
        .text(`   Preço: R$ ${Number(item.preco).toFixed(2).replace('.', ',')}`)
        .text(`   Categoria: ${item.categoria}`)
        .text(`   Data: ${new Date(item.data_cadastro).toLocaleDateString('pt-BR')}`)
        .moveDown();
    });

    doc.end();
  } catch (error) {
    console.error('Erro ao exportar estoque em PDF:', error);
    res.status(500).send('Erro ao gerar PDF');
  }
});

// EXPORTAR - Excel
app.get('/exportar-estoque/excel', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM estoque ORDER BY data_cadastro DESC');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Estoque');

    worksheet.columns = [
      { header: 'Produto', key: 'produto' },
      { header: 'Quantidade', key: 'quantidade' },
      { header: 'Preço', key: 'preco' },
      { header: 'Categoria', key: 'categoria' },
      { header: 'Data de Cadastro', key: 'data_cadastro' },
    ];

    result.rows.forEach(item => worksheet.addRow(item));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=estoque.xlsx');
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Erro ao exportar estoque em Excel:', error);
    res.status(500).send('Erro ao gerar Excel');
  }
});


// ----------------- ROTAS DASHBOARD -------------------

// TOTAL DE CLIENTES
app.get('/dashboard/clientes', async (req, res) => {
  try {
    const result = await pool.query('SELECT COUNT(*) FROM clientes');
    res.json({ total: parseInt(result.rows[0].count) });
  } catch (error) {
    console.error('Erro ao buscar total de clientes:', error);
    res.status(500).json({ erro: 'Erro no servidor' });
  }
});

// TOTAL DE PRODUTOS COM ESTOQUE DISPONÍVEL (> 0)
app.get('/dashboard/dados', async (req, res) => {
  try {
    const clientes = await pool.query('SELECT COUNT(*) FROM clientes');
    const produtos = await pool.query('SELECT SUM(quantidade) AS total FROM estoque WHERE quantidade > 0');

    const vendas = await pool.query(`
      SELECT valor, quantidade, data_venda 
      FROM vendas
      WHERE EXTRACT(YEAR FROM data_venda) = EXTRACT(YEAR FROM CURRENT_DATE)
    `);

    const vendasPorMes = new Array(12).fill(0);
    vendas.rows.forEach(v => {
      const data = new Date(v.data_venda);
      const mesIndex = data.getMonth();
      const valorTotal = parseFloat(v.valor) * parseInt(v.quantidade);
      vendasPorMes[mesIndex] += valorTotal;
    });

    res.json({
      sucesso: true,
      totalClientes: parseInt(clientes.rows[0].count),
      totalProdutos: parseInt(produtos.rows[0].total) || 0,
      vendasPorMes
    });
  } catch (erro) {
    console.error('Erro ao buscar dados do dashboard:', erro);
    res.status(500).json({ sucesso: false });
  }
});

// FATURAMENTO DO MÊS ATUAL
app.get('/dashboard/faturamento', async (req, res) => {
  try {
    const agora = new Date();
    const mes = agora.getMonth() + 1;
    const ano = agora.getFullYear();

    const result = await pool.query(`
      SELECT SUM(valor * quantidade) AS total 
      FROM vendas 
      WHERE EXTRACT(MONTH FROM data_venda) = $1 AND EXTRACT(YEAR FROM data_venda) = $2
    `, [mes, ano]);

    const total = result.rows[0].total || 0;
    res.json({ total: parseFloat(total) });
  } catch (error) {
    console.error('Erro ao buscar faturamento:', error);
    res.status(500).json({ erro: 'Erro no servidor' });
  }
});

// DADOS GERAIS PARA O DASHBOARD (clientes, produtos em estoque, faturamento por mês)
app.get('/dashboard/dados', async (req, res) => {
  try {
    const clientes = await pool.query('SELECT COUNT(*) FROM clientes');
    const produtos = await pool.query('SELECT COUNT(*) FROM estoque WHERE quantidade > 0');

    const vendas = await pool.query(`
      SELECT valor, quantidade, data_venda 
      FROM vendas
      WHERE EXTRACT(YEAR FROM data_venda) = EXTRACT(YEAR FROM CURRENT_DATE)
    `);

    // Agrupar por mês
    const vendasPorMes = new Array(12).fill(0);
    vendas.rows.forEach(v => {
      const data = new Date(v.data_venda);
      const mesIndex = data.getMonth(); // 0 a 11
      const valorTotal = parseFloat(v.valor) * parseInt(v.quantidade);
      vendasPorMes[mesIndex] += valorTotal;
    });

    res.json({
      sucesso: true,
      totalClientes: parseInt(clientes.rows[0].count),
      totalProdutos: parseInt(produtos.rows[0].count),
      vendasPorMes
    });
  } catch (erro) {
    console.error('Erro ao buscar dados do dashboard:', erro);
    res.status(500).json({ sucesso: false });
  }
});

// DADOS DO GRÁFICO FINANCEIRO (entradas e saídas por mês)

app.get('/dashboard/financeiro', async (req, res) => {
  try {
    const entradas = new Array(12).fill(0);
    const saidas = new Array(12).fill(0);

    const result = await pool.query(`
      SELECT 
        tipo, 
        EXTRACT(MONTH FROM data_lancamento) AS mes,
        SUM(valor) AS total
      FROM financeiro
      WHERE EXTRACT(YEAR FROM data_lancamento) = EXTRACT(YEAR FROM CURRENT_DATE)
      GROUP BY tipo, mes
    `);

    result.rows.forEach(row => {
      const mesIndex = parseInt(row.mes) - 1;
      const valor = parseFloat(row.total);

      if (row.tipo === 'entrada') {
        entradas[mesIndex] += valor;
      } else if (row.tipo === 'saida') {
        saidas[mesIndex] += valor;
      }
    });

    res.json({
      sucesso: true,
      entradas,
      saidas
    });
  } catch (error) {
    console.error('Erro ao buscar dados financeiros:', error);
    res.status(500).json({ sucesso: false, erro: 'Erro ao obter dados do gráfico financeiro' });
  }
});

// DADOS DO GRÁFICO DE VENDAS
app.get('/graficos/vendas', async (req, res) => {
  try {
    const resultado = await pool.query(`
      SELECT EXTRACT(MONTH FROM data_venda) AS mes, SUM(valor * quantidade) AS total
      FROM vendas
      WHERE EXTRACT(YEAR FROM data_venda) = EXTRACT(YEAR FROM CURRENT_DATE)
      GROUP BY mes
      ORDER BY mes
    `);

    const vendasPorMes = new Array(12).fill(0);
    resultado.rows.forEach(row => {
      vendasPorMes[parseInt(row.mes) - 1] = parseFloat(row.total);
    });

    res.json({ sucesso: true, dados: vendasPorMes });
  } catch (erro) {
    console.error('Erro ao buscar gráfico de vendas:', erro);
    res.status(500).json({ sucesso: false });
  }
});

// DADOS DO GRÁFICO FINANCEIRO
app.get('/graficos/financeiro', async (req, res) => {
  try {
    const entradas = new Array(12).fill(0);
    const saidas = new Array(12).fill(0);

    const resultado = await pool.query(`
      SELECT tipo, EXTRACT(MONTH FROM data_lancamento) AS mes, SUM(valor) AS total
      FROM financeiro
      WHERE EXTRACT(YEAR FROM data_lancamento) = EXTRACT(YEAR FROM CURRENT_DATE)
      GROUP BY tipo, mes
    `);

    resultado.rows.forEach(row => {
      const mes = parseInt(row.mes) - 1;
      if (row.tipo === 'entrada') entradas[mes] += parseFloat(row.total);
      else if (row.tipo === 'saida') saidas[mes] += parseFloat(row.total);
    });

    res.json({ sucesso: true, entradas, saidas });
  } catch (erro) {
    console.error('Erro ao buscar gráfico financeiro:', erro);
    res.status(500).json({ sucesso: false });
  }
});

// DADOS DO GRÁFICO DE ESTOQUE (entradas e saídas de produtos)
app.get('/graficos/estoque', async (req, res) => {
  try {
    const entradas = new Array(12).fill(0);
    const saidas = new Array(12).fill(0);

    const entradaRes = await pool.query(`
      SELECT EXTRACT(MONTH FROM data_cadastro) AS mes, SUM(quantidade) AS total
      FROM estoque
      WHERE EXTRACT(YEAR FROM data_cadastro) = EXTRACT(YEAR FROM CURRENT_DATE)
      GROUP BY mes
    `);

    entradaRes.rows.forEach(row => {
      entradas[parseInt(row.mes) - 1] = parseInt(row.total);
    });

    const saidaRes = await pool.query(`
      SELECT EXTRACT(MONTH FROM data_venda) AS mes, SUM(quantidade) AS total
      FROM vendas
      WHERE EXTRACT(YEAR FROM data_venda) = EXTRACT(YEAR FROM CURRENT_DATE)
      GROUP BY mes
    `);

    saidaRes.rows.forEach(row => {
      saidas[parseInt(row.mes) - 1] = parseInt(row.total);
    });

    res.json({ sucesso: true, entradas, saidas });
  } catch (erro) {
    console.error('Erro ao buscar gráfico de estoque:', erro);
    res.status(500).json({ sucesso: false });
  }
});


  // Tabela: mensagens (id, remetente, mensagem, data_envio)

// GET - Listar mensagens
app.get('/chat', async (req, res) => {
  try {
    const resultado = await pool.query('SELECT * FROM mensagens ORDER BY data_envio ASC');
    res.json({ sucesso: true, mensagens: resultado.rows });
  } catch (erro) {
    console.error('Erro ao buscar mensagens:', erro);
    res.status(500).json({ sucesso: false });
  }
});

// POST - Enviar mensagem
app.post('/chat', async (req, res) => {
  const { remetente, mensagem } = req.body;
  try {
    await pool.query(
      'INSERT INTO mensagens (remetente, mensagem, data_envio) VALUES ($1, $2, NOW())',
      [remetente, mensagem]
    );
    res.json({ sucesso: true });
  } catch (erro) {
    console.error('Erro ao salvar mensagem:', erro);
    res.status(500).json({ sucesso: false });
  }
}); 
// Função que retorna a lista de clientes inativos (reutilizável)
async function buscarClientesInativos() {
  const query = `
    SELECT c.id, c.nome, c.cpf, c.email, c.telefone, MAX(v.data_venda) AS ultima_compra
    FROM clientes c
    LEFT JOIN vendas v ON c.cpf = v.cpf
    GROUP BY c.id
    HAVING (CURRENT_DATE - COALESCE(MAX(v.data_venda), c.data_cadastro)) > 30
    ORDER BY ultima_compra;
  `;
  const { rows } = await pool.query(query);
  return rows;
}

// Função que envia mensagens para inativos (usada no cron)
async function enviarLembretesAutomaticos() {
  try {
    const rows = await buscarClientesInativos();
    if (!rows || rows.length === 0) {
      console.log('📭 Nenhum cliente inativo encontrado no momento.');
      return;
    }
    console.log(`🔔 ${rows.length} clientes inativos encontrados. Enviando mensagens...`);
    for (const cliente of rows) {
      if (cliente.telefone) {
        try {
          await enviarMensagemWhatsApp(cliente.telefone, cliente.nome);
          // opcional: pequena pausa para reduzir taxa (descomente se quiser)
          // await new Promise(r => setTimeout(r, 500));
        } catch (errInner) {
          console.error(`Erro ao enviar para ${cliente.nome}:`, errInner);
        }
      } else {
        console.log(`⚠️ ${cliente.nome} sem telefone.`);
      }
    }
    console.log('✅ Envio automático finalizado.');
  } catch (err) {
    console.error('Erro no envio automático:', err);
  }
}



// durante testes: '* * * * *'
// produção: rodar no minuto 0 a cada hora:
cron.schedule('0 * * * *', async () => {
  await runAutoReminderPass();
});


// iniciar servidor 
app.listen(3000, () => {
  console.log('🚀 Servidor rodando em http://localhost:3000');
});
