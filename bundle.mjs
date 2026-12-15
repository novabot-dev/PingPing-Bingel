import fs from 'fs';
import path from 'path';
const base = path.resolve('client');
const order = [
  'storage.js',
  'keybinds.js',
  'ui.js',
  'modules/auto-nasta.js',
  'modules/auto-done.js',
  'modules/auto-omforsok.js',
  'modules/hud.js',
  'modules/discord-theme.js',
  'modules/companion.js',
  'modules/clip-buffer.js',
  'client.js'
];
let out = '// PingPing Client bundle (single file, no imports)\n(() => {\n"use strict";\n';
for (const rel of order) {
  let src = fs.readFileSync(path.join(base, rel), 'utf8');
  // remove import lines (single and multi-line simple cases)
  src = src.replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, '');
  // convert exports
  src = src.replace(/\bexport\s+function\s+/g, 'function ');
  src = src.replace(/\bexport\s+const\s+/g, 'const ');
  src = src.replace(/\bexport\s+let\s+/g, 'let ');
  src = src.replace(/\bexport\s+default\s+/g, 'const __default_export__ = ');
  out += '\n// ---- ' + rel + ' ----\n' + src + '\n';
}
out += '\n})();\n';
// Deduplicate common consts
let count = 0;
out = out.replace(/const NO_TRANSITION\s*=\s*"[^"]+";/g, (m) => {
  count++; return count === 1 ? m.replace('const NO_TRANSITION', 'let NO_TRANSITION') : m.replace('const NO_TRANSITION', 'NO_TRANSITION');
});
// Deduplicate function isEditableTarget (declared in keybinds and maybe others)
let c2 = 0;
out = out.replace(/function isEditableTarget\(target\) \{/g, (m) => { c2++; return c2 === 1 ? m : 'function isEditableTarget_dup(target) {'; });
// Deduplicate clampInt (declared twice in ui.js)
let c3 = 0;
out = out.replace(/function clampInt\(v, min, max, fallback\) \{/g, (m) => { c3++; return c3 === 1 ? m : 'function clampInt_ui2(v, min, max, fallback) {'; });
fs.writeFileSync(path.join(base, 'pingping.bundle.js'), out);
console.log('bundle ok', out.length, 'NO_TRANSITION dups fixed:', Math.max(0,count-1), 'isEditableTarget dups:', Math.max(0,c2-1), 'clampInt dups:', Math.max(0,c3-1));
