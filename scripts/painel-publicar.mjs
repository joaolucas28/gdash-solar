// Gera a versão do painel para abrir fora deste computador, trancada com senha.
// Uso: node scripts/painel-publicar.mjs <pasta de saída>
//   Lê painel/painel-gdash.html (gerado por scripts/painel.mjs), compacta, tranca com AES-256-GCM
//   (chave derivada da senha por PBKDF2-SHA256) e grava <pasta>/index.html.
//   Sem a senha, a página publicada mostra só a tela de senha: os números não ficam legíveis no arquivo.
//   A senha fica no .env como PAINEL_SENHA. Se não existir, é criada uma nova e gravada lá.
import 'dotenv/config';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'fs';
import { randomBytes, pbkdf2Sync, createCipheriv } from 'crypto';
import { gzipSync } from 'zlib';
import { join } from 'path';

const [SAIDA] = process.argv.slice(2);
if (!SAIDA) { console.error('Uso: node scripts/painel-publicar.mjs <pasta de saída>'); process.exit(1); }

let SENHA = process.env.PAINEL_SENHA;
if (!SENHA) {
  const ab = 'abcdefghjkmnpqrstuvwxyz23456789';
  SENHA = [...randomBytes(16)].map(b => ab[b % ab.length]).join('').replace(/(.{4})(?!$)/g, '$1-');
  appendFileSync('.env', `\n# Senha da versão publicada do painel (scripts/painel-publicar.mjs)\nPAINEL_SENHA=${SENHA}\n`);
  console.log('Senha nova criada e gravada no .env (PAINEL_SENHA).');
}

const ITER = 600000;
const html = readFileSync('painel/painel-gdash.html', 'utf8');
const sal = randomBytes(16), iv = randomBytes(12);
const chave = pbkdf2Sync(SENHA, sal, ITER, 32, 'sha256');
const c = createCipheriv('aes-256-gcm', chave, iv);
const cifrado = Buffer.concat([c.update(gzipSync(html, { level: 9 })), c.final(), c.getAuthTag()]);
const pacote = { s: sal.toString('base64'), i: iv.toString('base64'), n: ITER, d: cifrado.toString('base64') };

const pagina = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Painel de Mídia Paga</title>
<meta name="description" content="Painel de mídia paga. Acesso com senha.">
<meta property="og:type" content="website">
<meta property="og:title" content="Painel de Mídia Paga">
<meta property="og:description" content="Acesso com senha.">
<meta name="twitter:card" content="summary">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1218;color:#e9ebf0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
form{width:min(360px,92vw);background:#161a22;border:1px solid #262b36;border-radius:14px;padding:28px}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 18px;color:#8b93a3;font-size:13.5px}
input{width:100%;padding:11px 12px;border-radius:9px;border:1px solid #303644;background:#0f1218;color:#e9ebf0;font-size:15px}
button{width:100%;margin-top:12px;padding:11px;border:0;border-radius:9px;background:#f08a4b;color:#14110d;font-weight:650;font-size:15px;cursor:pointer}
button:disabled{opacity:.6;cursor:wait}#erro{color:#ff8f8f;font-size:13px;min-height:20px;margin-top:10px}
</style>
</head>
<body>
<form id="f">
<h1>Painel de Mídia Paga</h1>
<p>Digite a senha para ver os números.</p>
<input id="s" type="password" autocomplete="current-password" placeholder="Senha" autofocus required>
<button id="b">Entrar</button>
<div id="erro"></div>
</form>
<script id="p" type="application/json">${JSON.stringify(pacote)}</script>
<script>
const b64 = (t) => Uint8Array.from(atob(t), c => c.charCodeAt(0));
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const bt = document.getElementById('b'), er = document.getElementById('erro');
  bt.disabled = true; bt.textContent = 'Abrindo...'; er.textContent = '';
  try {
    const P = JSON.parse(document.getElementById('p').textContent);
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(document.getElementById('s').value.trim()), 'PBKDF2', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(P.s), iterations: P.n, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(P.i) }, k, b64(P.d));
    const html = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    document.open(); document.write(html); document.close();
  } catch (x) {
    er.textContent = 'Senha incorreta. Confira e tente de novo.'; bt.disabled = false; bt.textContent = 'Entrar';
  }
};
</script>
</body>
</html>
`;
if (pagina.includes(SENHA)) throw new Error('A senha apareceu na página. Nada foi gravado.');
mkdirSync(SAIDA, { recursive: true });
writeFileSync(join(SAIDA, 'index.html'), pagina);
console.log(`gravado ${join(SAIDA, 'index.html')} (${Math.round(pagina.length / 1024)} KB)`);
