// Collects step results and publishes them as one GitHub annotation.
const lines = [];
let failed = 0;
export async function step(name, fn) {
  try { const info = await fn(); lines.push('PASS ' + name + (typeof info === 'string' ? ' [' + info + ']' : '')); }
  catch (e) { failed++; lines.push('FAIL ' + name + ': ' + String(e && e.message || e).split('\n')[0].slice(0, 250)); }
  console.log(lines[lines.length - 1]);
}
export function finish(title) {
  console.log(`::${failed ? 'error' : 'notice'} title=${title}::` + lines.join('%0A'));
  process.exit(failed ? 1 : 0);
}
