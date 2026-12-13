'use strict';
/* 用暴力精确解校验 AI 搜索引擎：4×4 残局，深度=剩余空格 时引擎应给出与精确解一致的胜负 */
const fs=require('fs'), vm=require('vm');
function fakeEl(){ const e={classList:{_s:new Set(),add(...a){a.forEach(x=>e.classList._s.add(x))},remove(...a){a.forEach(x=>e.classList._s.delete(x))},toggle(x,v){const on=(v===undefined)?!e.classList._s.has(x):v;on?e.classList._s.add(x):e.classList._s.delete(x);return on},contains(x){return e.classList._s.has(x)}},style:{},dataset:{},children:[],innerHTML:'',textContent:'',value:0,max:0,querySelectorAll(){return[]},querySelector(){return null},addEventListener(){},appendChild(){},focus(){},removeChild(){}}; return e; }
const els={};
const sandbox={console,Math,Date,JSON,performance,setTimeout,clearTimeout,setInterval,clearInterval,
  document:{getElementById(id){return els[id]||(els[id]=fakeEl())},createElement(){return fakeEl()},querySelectorAll(){return[]},addEventListener(){},body:fakeEl(),execCommand(){}},
  location:{search:'',origin:'http://x',pathname:'/'},navigator:{},URLSearchParams};
sandbox.window=sandbox;
const html=fs.readFileSync('index.html','utf8');
const s0=html.indexOf('<script>')+'<script>'.length, s1=html.indexOf('</script>',s0);
const ctx=vm.createContext(sandbox);
vm.runInContext(html.slice(s0,s1), ctx, {filename:'index.html'});

/* ---------- 独立实现：4×4 精确解（暴力 + 记忆化） ---------- */
const N4=4, BW4=2, BH4=2;
function keyOf(b){ let k=''; for(let i=0;i<16;i++) k+=b[i]; return k; }
const memo=new Map();
let bruteNodes=0;
function exact(b, side){          // 返回：该走一方是否必胜
  const k=keyOf(b);
  const hit=memo.get(k); if(hit!==undefined) return hit;
  bruteNodes++;
  let any=false, win=false;
  for(let r=0;r<4;r++) for(let c=0;c<4;c++){
    const idx=r*4+c; if(b[idx]) continue;
    for(let d=1;d<=4;d++){
      // 合法性
      let ok=true;
      for(let i=0;i<4;i++){ if(b[r*4+i]===d||b[i*4+c]===d){ ok=false; break; } }
      if(ok){ const br=(r/BH4|0)*BH4, bc=(c/BW4|0)*BW4;
        for(let i=br;i<br+BH4&&ok;i++) for(let j=bc;j<bc+BW4;j++) if(b[i*4+j]===d){ ok=false; break; } }
      if(!ok) continue;
      any=true;
      b[idx]=d;
      const oppWin=exact(b, 3-side);
      b[idx]=0;
      if(!oppWin){ win=true; break; }
    }
    if(win) break;
  }
  const res = any ? win : false;   // 无子可落 → 该走一方输
  memo.set(k,res);
  return res;
}

/* ---------- 对比 ---------- */
const A=vm.runInContext('(function(){return {SIZES, emptyBoard, placeMove, aiSetup, aiRoot, aiApply, aiEval, isLegal, getG:()=>G, setG:(g)=>{G=g}}}())', ctx);
function buildG(){
  const cfg=A.SIZES[4];
  return { size:4, N:4, boxW:2, boxH:2, board:A.emptyBoard(4), current:1, firstPlayer:1,
           mode:'pvp', aiLevel:'hard', winRule:'standard', history:[], over:false, winner:0,
           shared:false, gen:1, startTime:0, endTime:0, lastMove:null, branches:[], nav:{b:-1,step:0}, reviewP:0 };
}
const randomMoves=(k)=>{
  const g=buildG(); A.setG(g);
  for(let i=0;i<k;i++){
    const ms=vm.runInContext('allLegalMoves()', ctx);
    if(!ms.length) break;
    const m=ms[(Math.random()*ms.length)|0];
    vm.runInContext(`placeMove(${m.r},${m.c},${m.d})`, ctx);
  }
  return g;
};

let mism=0, total=0, solved=0;
const t0=Date.now();
for(let trial=0; trial<40; trial++){
  const fill = 7 + (trial % 5);              // 填 7..11 子，剩 5..9 空
  const g = randomMoves(fill);
  const empties = 16 - g.history.length;
  if(empties<3) continue;
  // 精确解
  const b=new Array(16).fill(0);
  for(let r=0;r<4;r++) for(let c=0;c<4;c++) b[r*4+c]=g.board[r][c].v;
  const side=g.current;
  const exactWinForSide = exact(b.slice(), side);
  // 引擎：深度=空数 → 所有叶子都是终局，等价于精确搜索
  A.setG(g);
  vm.runInContext('aiSetup(); AI.deadline = performance.now() + 8000;', ctx);
  const r = vm.runInContext(`aiRoot(${empties}, ${side})`, ctx);
  total++;
  if(!r){ console.log('  引擎返回 null'); mism++; continue; }
  const engineSaysWin = (side===2) ? (r.score>0) : (r.score>0);
  // aiRoot 返回的是"AI 视角"分数；side=1 时 AI 视角为负表示 1 号赢，故统一用符号判断
  const engineWinForSide = side===2 ? (r.score>0) : (r.score<0);
  if(r.score>=1e6-1000 || r.score<=-(1e6-1000)) solved++;
  const agree = exactWinForSide===engineWinForSide;
  if(!agree){
    mism++;
    console.log(`MISMATCH empties=${empties} side=${side} 精确=${exactWinForSide} 引擎=${engineWinForSide} score=${r.score}`);
  }
}
console.log(`\n对比 ${total} 个残局：不一致 ${mism}，引擎判定为"已解出"的 ${solved} 个，耗时 ${Date.now()-t0}ms，暴力节点 ${bruteNodes}`);
console.log(mism===0 ? 'EXACT MATCH ✅ 搜索引擎逻辑正确' : 'SEARCH BUG ❌');
