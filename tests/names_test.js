// Finds names that are used but never declared anywhere (typos, a forgotten helper). Over-approximate on purpose:
// it ignores scope, so it can miss some mistakes but should never complain about correct code.
// Needs `node --expose-internals` for the parser that ships inside Node; it is skipped (and says so) if that is not available.
const fs=require('fs'),path=require('path');
let acorn,walk;
try{ acorn=require('internal/deps/acorn/acorn/dist/acorn'); walk=require('internal/deps/acorn/acorn-walk/dist/walk'); }catch{ console.log('SKIP names_test: this Node has no built-in parser (run with --expose-internals). 0 passed, 0 failed'); process.exit(0); }
const root=path.join(__dirname,'..');
const NODE_GLOBALS='require module exports __dirname __filename process Buffer console setTimeout clearTimeout setInterval clearInterval setImmediate fetch AbortController URL URLSearchParams TextDecoder TextEncoder Promise Error TypeError RangeError JSON Math Object Array String Number Boolean Date RegExp Map Set WeakMap WeakSet Symbol BigInt Intl Infinity NaN undefined globalThis isNaN isFinite parseInt parseFloat encodeURIComponent decodeURIComponent encodeURI decodeURI Uint8Array Uint32Array Int32Array Float32Array ArrayBuffer queueMicrotask structuredClone arguments eval'.split(' ');
const BROWSER_GLOBALS='window document location localStorage navigator Image Element Event KeyboardEvent MutationObserver requestAnimationFrame cancelAnimationFrame getComputedStyle alert confirm'.split(' ');
function analyse(file,extra){
  const src=fs.readFileSync(file,'utf8'); const ast=acorn.parse(src,{ecmaVersion:'latest',sourceType:'script',allowHashBang:true});
  const declared=new Set(); const used=new Map();
  const addPattern=(p)=>{ if(!p) return; if(p.type==='Identifier') declared.add(p.name); else if(p.type==='ObjectPattern') p.properties.forEach(q=>addPattern(q.value||q.argument)); else if(p.type==='ArrayPattern') p.elements.forEach(addPattern); else if(p.type==='AssignmentPattern') addPattern(p.left); else if(p.type==='RestElement') addPattern(p.argument); };
  walk.full(ast,(n)=>{
    if(n.type==='VariableDeclarator') addPattern(n.id);
    if(n.type==='FunctionDeclaration'||n.type==='FunctionExpression'||n.type==='ArrowFunctionExpression'){ if(n.id) declared.add(n.id.name); n.params.forEach(addPattern); }
    if(n.type==='ClassDeclaration'&&n.id) declared.add(n.id.name);
    if(n.type==='CatchClause') addPattern(n.param);
  });
  walk.ancestor(ast,{Identifier(n,_s,anc){ const p=anc[anc.length-2]; if(!p) return;
    if(p.type==='MemberExpression'&&p.property===n&&!p.computed) return;
    if((p.type==='Property'||p.type==='MethodDefinition'||p.type==='PropertyDefinition')&&p.key===n&&!p.computed&&!(p.shorthand&&p.value===n)) return;
    if((p.type==='LabeledStatement'||p.type==='BreakStatement'||p.type==='ContinueStatement')) return;
    if(!used.has(n.name)) used.set(n.name,n.start); }});
  const ok=new Set([...declared,...NODE_GLOBALS,...extra]);
  return [...used.keys()].filter(k=>!ok.has(k)).map(k=>`${k} (char ${used.get(k)})`);
}
let pass=0,fail=0; const t=(n,c,x='')=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n,c?'':x)};
// the page scripts share one global scope, so what one declares is visible to the others
const pageFiles=['player3d.js','mods.js','instances.js','crash.js','servers.js','perf.js','app.js'].map(f=>path.join(root,'renderer',f));
const shared=new Set(); for(const f of pageFiles){ const src=fs.readFileSync(f,'utf8'); for(const m of src.matchAll(/^(?:async\s+)?function\s+([A-Za-z0-9_$]+)|^(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=/gm)) shared.add(m[1]||m[2]); }
shared.add('Player3D'); shared.add('frost');
for(const f of pageFiles){ const bad=analyse(f,[...BROWSER_GLOBALS,...shared]); t(`page script ${path.basename(f)}: every name it uses is declared somewhere`,bad.length===0,bad.join(', ')); }
for(const f of fs.readdirSync(root).filter(n=>n.endsWith('.js'))){ const bad=analyse(path.join(root,f),['AbortSignal']); t(`main-process ${f}: every name it uses is declared somewhere`,bad.length===0,bad.join(', ')); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
