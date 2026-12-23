#!/usr/bin/env node
/**
 * AlbumFlow Studio — Ed25519 License Key Generator CLI
 *
 * Usage:
 *   1. Rotate / initialize a new Ed25519 keypair:
 *      npm run keygen:init
 *
 *   2. Issue a signed activation key:
 *      npm run keygen -- --holder "Studio Minh Lan" --plan PRO --machine AF-1234-5678-ABCD --days 365
 *      npm run keygen -- --holder "VIP Client" --plan STUDIO --machine "*" --lifetime
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const keysDir = path.join(repoRoot, 'scripts', 'keys');
const privateKeyPath = path.join(keysDir, 'private.pem');
const publicKeyPath = path.join(keysDir, 'public.pem');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function writePublicKeyModules(publicKeyPem) {
  const clean = publicKeyPem.trim();
  const electronOut = `// Auto-managed by \`npm run keygen:init\` — safe to embed in client binaries (Ed25519 public key only).\nexport const LICENSE_PUBLIC_KEY_PEM = \`${clean}\`;\n`;
  const frontendOut = `// Auto-managed by \`npm run keygen:init\` — safe to embed in frontend (Ed25519 public key only).\nexport const LICENSE_PUBLIC_KEY_PEM = \`${clean}\`;\n`;
  fs.writeFileSync(path.join(repoRoot, 'electron', 'services', 'licensePublicKey.ts'), electronOut, 'utf-8');
  fs.writeFileSync(path.join(repoRoot, 'src', 'config', 'licensePublicKey.ts'), frontendOut, 'utf-8');
}

function initKeypair() {
  fs.mkdirSync(keysDir, { recursive: true });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  fs.writeFileSync(privateKeyPath, privateKey, { mode: 0o600 });
  fs.writeFileSync(publicKeyPath, publicKey, 'utf-8');
  writePublicKeyModules(publicKey);
  console.log('✅ Đã khởi tạo cặp khóa Ed25519 mới!');
  console.log(`   Private key (GIỮ BÍ MẬT, đã ignore git): ${privateKeyPath}`);
  console.log('   Public key đã tự động cập nhật vào electron/services/licensePublicKey.ts và src/config/licensePublicKey.ts');
}

function issueKey(args) {
  if (!fs.existsSync(privateKeyPath)) {
    console.error('❌ Không tìm thấy private key tại scripts/keys/private.pem.');
    console.error('   Hãy chạy `npm run keygen:init` trước để tạo cặp khóa Ed25519.');
    process.exit(1);
  }

  const privateKeyPem = fs.readFileSync(privateKeyPath, 'utf-8');
  const holder = String(args.holder || 'Khach Hang AlbumFlow').trim();
  const planRaw = String(args.plan || 'PRO').toUpperCase();
  const plan = ['PRO', 'STUDIO', 'TRIAL'].includes(planRaw) ? planRaw : 'PRO';
  const machineId = String(args.machine || '*').trim().toUpperCase();

  const now = new Date();
  const iat = now.toISOString().slice(0, 10);
  let exp = null;

  if (!args.lifetime) {
    if (args.exp) {
      exp = String(args.exp).trim();
    } else {
      const days = Number(args.days || 365);
      const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      exp = end.toISOString().slice(0, 10);
    }
  }

  const id = `LIC-${now.getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const payload = { v: 1, id, plan, holder, machineId, exp, iat };

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sigB64 = crypto.sign(null, Buffer.from(payloadB64, 'utf-8'), privateKeyPem).toString('base64url');
  const licenseKey = `AFLOW-${payloadB64}.${sigB64}`;

  console.log('\n🔑 ALBUMFLOW STUDIO — LICENSE KEY');
  console.log('────────────────────────────────────────────────────────');
  console.log(`Mã bản quyền : ${id}`);
  console.log(`Khách hàng   : ${holder}`);
  console.log(`Gói          : ${plan}`);
  console.log(`Mã máy       : ${machineId === '*' ? '* (Đa thiết bị)' : machineId}`);
  console.log(`Hạn sử dụng  : ${exp ? exp : 'Vĩnh viễn (Lifetime)'}`);
  console.log('────────────────────────────────────────────────────────');
  console.log(licenseKey);
  console.log('────────────────────────────────────────────────────────\n');
}

const args = parseArgs(process.argv.slice(2));
if (args.init) {
  initKeypair();
} else {
  issueKey(args);
}
