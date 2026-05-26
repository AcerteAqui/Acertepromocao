require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const sharp = require('sharp');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json());

/* ─────────────────────────────────────────
   Supabase
───────────────────────────────────────── */
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

/* ─────────────────────────────────────────
   Multer – armazena na memória
───────────────────────────────────────── */
const upload = multer({ storage: multer.memoryStorage() });

/* ─────────────────────────────────────────
   ROTA 1 · GET /api/promocoes
   Lista todas as promoções (portal + admin)
───────────────────────────────────────── */
app.get('/api/promocoes', async (req, res) => {
  const { data, error } = await supabase
    .from('promocoes')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ erro: error.message });
  res.json(data);
});

/* ─────────────────────────────────────────
   ROTA 2 · POST /api/promocoes
   Cria nova promoção com imagem
───────────────────────────────────────── */
app.post('/api/promocoes', upload.single('imagem'), async (req, res) => {
  try {
    const { titulo, descricao, link_destino, ativa, categoria, destaque, prioridade } = req.body;
    const imagem = req.file;

    if (!imagem) {
      return res.status(400).json({ erro: 'Nenhuma imagem enviada.' });
    }

    // 1. Processar com Sharp → 1200×675 WEBP
    const imagemProcessada = await sharp(imagem.buffer)
      .resize(1200, 675, {
        fit: 'contain',
        background: { r: 11, g: 37, b: 69, alpha: 1 }
      })
      .webp({ quality: 82 })
      .toBuffer();

    // 2. Nome único
    const nomeArquivo = `${Date.now()}-${Math.round(Math.random() * 1e9)}.webp`;

    // 3. Upload para Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from('imagens-promocoes')
      .upload(nomeArquivo, imagemProcessada, {
        contentType: 'image/webp',
        upsert: false
      });

    if (uploadError) throw uploadError;

    // 4. URL pública
    const { data: publicUrlData } = supabase.storage
      .from('imagens-promocoes')
      .getPublicUrl(nomeArquivo);

    const urlImagemPublica = publicUrlData.publicUrl;

    // 5. Salvar no banco
    const { data: dbData, error: dbError } = await supabase
      .from('promocoes')
      .insert([{
        titulo,
        descricao,
        link_destino,
        url_imagem: urlImagemPublica,
        ativa: ativa === 'true' || ativa === true,
        categoria: categoria || 'Destaques',
        destaque: destaque === 'true' || destaque === true,
        prioridade: parseInt(prioridade) || 0
      }])
      .select();

    if (dbError) throw dbError;

    res.status(201).json({
      mensagem: 'Promoção cadastrada com sucesso!',
      dados: dbData
    });

  } catch (erro) {
    console.error('[POST /api/promocoes]', erro);
    res.status(500).json({ erro: 'Erro ao processar a promoção.', detalhe: erro.message });
  }
});

/* ─────────────────────────────────────────
   ROTA 3 · PATCH /api/promocoes/:id
   Atualiza campos de uma promoção (sem imagem)
───────────────────────────────────────── */
app.patch('/api/promocoes/:id', async (req, res) => {
  const { id } = req.params;
  const { ativa, destaque, prioridade, titulo, descricao, link_destino, categoria } = req.body;

  const campos = {};
  if (ativa !== undefined)       campos.ativa      = ativa === 'true' || ativa === true;
  if (destaque !== undefined)    campos.destaque   = destaque === 'true' || destaque === true;
  if (prioridade !== undefined)  campos.prioridade = parseInt(prioridade) || 0;
  if (titulo !== undefined)      campos.titulo     = titulo;
  if (descricao !== undefined)   campos.descricao  = descricao;
  if (link_destino !== undefined) campos.link_destino = link_destino;
  if (categoria !== undefined)   campos.categoria  = categoria;

  const { data, error } = await supabase
    .from('promocoes')
    .update(campos)
    .eq('id', id)
    .select();

  if (error) return res.status(500).json({ erro: error.message });
  res.json({ mensagem: 'Promoção atualizada!', dados: data });
});

/* ─────────────────────────────────────────
   ROTA 4 · DELETE /api/promocoes/:id
   Exclui promoção e imagem do Storage
───────────────────────────────────────── */
app.delete('/api/promocoes/:id', async (req, res) => {
  const { id } = req.params;

  try {
    // Busca URL da imagem para deletar do Storage
    const { data: promo } = await supabase
      .from('promocoes')
      .select('url_imagem')
      .eq('id', id)
      .single();

    if (promo?.url_imagem) {
      const nomeArquivo = promo.url_imagem.split('/').pop();
      await supabase.storage
        .from('imagens-promocoes')
        .remove([nomeArquivo]);
    }

    const { error } = await supabase
      .from('promocoes')
      .delete()
      .eq('id', id);

    if (error) throw error;
    res.json({ mensagem: 'Promoção excluída com sucesso!' });

  } catch (erro) {
    console.error('[DELETE /api/promocoes/:id]', erro);
    res.status(500).json({ erro: 'Erro ao excluir promoção.', detalhe: erro.message });
  }
});

/* ─────────────────────────────────────────
   Start
───────────────────────────────────────── */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✓ Servidor AcerteAqui rodando em http://localhost:${PORT}`);
});
