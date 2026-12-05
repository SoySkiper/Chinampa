// Comprueba que un archivo, comprimido con gzip, no supera un presupuesto en KB.
// Uso: node scripts/check-size.mjs <archivo> <máximo en KB>
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const [file, maxKb] = process.argv.slice(2);

if (!file || !maxKb) {
  console.error('Uso: node scripts/check-size.mjs <archivo> <máximo en KB>');
  process.exit(2);
}

const kb = gzipSync(readFileSync(file)).length / 1024;
const ok = kb <= Number(maxKb);

console.log(`${file}: ${kb.toFixed(2)} KB gzip (máximo ${maxKb} KB) ${ok ? 'OK' : 'EXCEDIDO'}`);
process.exit(ok ? 0 : 1);
