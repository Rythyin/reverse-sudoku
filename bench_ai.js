'use strict';
/* ============================================================================
 * AI 强弱对照实验：把 index.html 的脚本跑在 Node 里，让不同 AI 互相对弈。
 * 用法： node bench_ai.js [局数]
 *   - legacy-medium / legacy-hard : 复刻 v1.2 之前的启发式（只比"对手合法着法数"）
 *   - new2  : 新引擎 2 层 α-β
 *   - newH  : 新引擎迭代加深（受限时间预算）
 *   - random: 随机合法着（基线）
 * ========================================================================== */
const fs = require('fs');
const vm = require('vm');

/* ---------- 最小 DOM 桩（游戏脚本启动会绑事件/读 DOM） ---------- */
function fakeEl(){
  const e = {
    classList:{ _s:new Set(),
      add(...a){ a.forEach(x=>e.classList._s.add(x)); },
      remove(...a){ a.forEach(x=>e.classList._s.delete(x)); },
      toggle(x,v){ const on=(v===undefined)?!e.classList._s.has(x):v; on?e.classList._s.add(x):e.classList._s.delete(x); return on; },
      contains(x){ return e.classList._s.has(x); } },
    style:{}, dataset:{}, children:[], innerHTML:'', textContent:'', value:0, max:0,
    querySelectorAll(){ return []; }, querySelector(){ return null; },
    addEventListener(){}, appendChild(){}, focus(){}, removeChild(){}
  };
  return e;
}
const els = {};
const sandbox = {
  console, Math, Date, JSON, performance,
  setTimeout, clearTimeout, setInterval, clearInterval,
  document:{
    getElementById(id){ return els[id] || (els[id]=fakeEl()); },
    createElement(){ return fakeEl(); },
    querySelectorAll(){ return []; },
    addEventListener(){}, body:fakeEl(), execCommand(){}
  },
  location:{ search:'', origin:'http://x', pathname:'/' },
  navigator:{}, URLSearchParams
};
sandbox.window = sandbox;

const html = fs.readFileSync('index.html','utf8');
const s = html.indexOf('<script>') + '<script>'.length;
const e2 = html.indexOf('</script>', s);
const appCode = html.slice(s, e2);

const ctx = vm.createContext(sandbox);
vm.runInContext(appCode, ctx, { filename:'index.html' });

/* ---------- 旧版启发式（v1.2 之前） ---------- */
vm.runInContext(`
function legacyCountLegalMoves(){
  const {N,boxW,boxH,board}=G; let n=0;
  for(let r=0;r<N;r++) for(let c=0;c<N;c++){
    if(board[r][c].v!==0) continue;
    for(let d=1;d<=N;d++) if(isLegal(board,N,boxW,boxH,r,c,d)){ n++; if(n>1) return n; }
  }
  return n;
}
function legacyChoose(hard){
  const moves=allLegalMoves();
  if(!moves.length) return null;
  let best=null, bestScore=-1e9;
  const doLookahead = hard && moves.length<=220;
  for(const mv of moves){
    const {r,c,d}=mv;
    G.board[r][c]={v:d,o:G.current};
    const completed=unitCompleted(r,c);
    let score=0;
    if(G.winRule==='reward' && completed) score+=1000;
    score-=legacyCountLegalMoves()*5;
    if(doLookahead){
      let aiMin=1e9;
      if(completed){ aiMin=legacyCountLegalMoves(); }
      else{
        const oppMoves=allLegalMoves();
        for(const om of oppMoves){
          G.board[om.r][om.c]={v:om.d,o:3-G.current};
          const aiC=legacyCountLegalMoves();
          if(aiC<aiMin) aiMin=aiC;
          G.board[om.r][om.c]={v:0,o:0};
        }
      }
      score+=aiMin*2;
    }
    score+=Math.random()*0.6;
    G.board[r][c]={v:0,o:0};
    if(score>bestScore){ bestScore=score; best=mv; }
  }
  return best;
}
function newChoose(ms, maxDepth){
  const side=G.current;
  const moves=allLegalMoves();
  if(!moves.length) return null;
  const N=G.N;
  aiSetup();
  AI.deadline=performance.now()+ms;
  let best=null;
  for(let d=1; d<=maxDepth; d++){
    const r=aiRoot(d, side);
    if(!r) break;
    best=r.move;
    if(Math.abs(r.score)>=AI.WIN-1000) break;
  }
  if(best===null) best=aiGen()[0];
  const i=(best/10)|0;
  return {r:(i/N)|0, c:i%N, d:best%10};
}
function pick(kind, ms){
  if(kind==='random'){ const m=allLegalMoves(); return m[(Math.random()*m.length)|0]; }
  if(kind==='legacy-medium') return legacyChoose(false);
  if(kind==='legacy-hard')   return legacyChoose(true);
  if(kind==='new2')          return newChoose(ms, 2);
  if(kind==='newH')          return newChoose(ms, 12);
  if(kind.charAt(0)==='d' && !isNaN(+kind.slice(1))) return newChoose(ms, +kind.slice(1));
  if(kind==='mc')            return mcChoose(ms);
  throw new Error('unknown kind '+kind);
}

/* ---------- 蒙特卡洛原型：平坦 UCB（随机推演到终局，用真实胜负做评估） ---------- */
function rollout(turn, me){
  const A=AI, played=[]; let res=false, guard=0;
  while(guard++<400){
    const ms=aiGen();
    if(!ms.length){ res=(turn!==me); break; }
    const m=ms[(Math.random()*ms.length)|0], i=(m/10)|0;
    aiApply(i, m%10); played.push(i);
    if(!(A.reward && aiUnitsDone(i)>0)) turn=3-turn;
  }
  for(let k=played.length-1;k>=0;k--) aiUndo(played[k]);
  return res;
}
function mcChoose(ms){
  const side=G.current, A=AI;
  aiSetup();
  const moves=aiGen();
  if(!moves.length) return null;
  A.deadline=performance.now()+ms;
  const wins=new Array(moves.length).fill(0), cnt=new Array(moves.length).fill(0);
  let total=0, it=0;
  while(true){
    let idx=-1, bestU=-1e9;
    for(let i=0;i<moves.length;i++){
      if(cnt[i]===0){ idx=i; break; }
      const u=wins[i]/cnt[i] + 1.1*Math.sqrt(Math.log(total+1)/cnt[i]);
      if(u>bestU){ bestU=u; idx=i; }
    }
    if(idx<0) idx=0;
    const m=moves[idx], i0=(m/10)|0;
    aiApply(i0, m%10);
    const again=A.reward && aiUnitsDone(i0)>0;
    const win=rollout(again?side:3-side, side);
    aiUndo(i0);
    wins[idx]+=win?1:0; cnt[idx]++; total++;
    if((it++ & 15)===0 && performance.now()>A.deadline) break;
  }
  let bi=0, br=-1;
  for(let i=0;i<moves.length;i++){
    const r=cnt[i]? wins[i]/cnt[i] : -1;
    if(r>br){ br=r; bi=i; }
  }
  const m=moves[bi], i2=(m/10)|0;
  return {r:(i2/G.N)|0, c:i2%G.N, d:m%10};
}
function playGame(o){
  const cfg=SIZES[o.size];
  G={ size:o.size, N:cfg.N, boxW:cfg.boxW, boxH:cfg.boxH, board:emptyBoard(cfg.N),
      current:o.aFirst?1:2, firstPlayer:o.aFirst?1:2, mode:'pvp', aiLevel:'hard',
      winRule:o.rule, history:[], over:false, winner:0, shared:false, gen:1,
      startTime:0, endTime:0, lastMove:null, branches:[], nav:{b:-1,step:0}, reviewP:0 };
  let guard=0;
  const t0=performance.now();
  while(!G.over && guard++<500){
    const side=G.current;
    const aTurn = (side===1)===!!o.aFirst;
    const mv = aTurn ? pick(o.a, o.msA) : pick(o.b, o.msB);
    if(!mv) return { error:'no-move' };
    if(G.board[mv.r][mv.c].v!==0) return { error:'occupied' };
    if(!isLegal(G.board,G.N,G.boxW,G.boxH,mv.r,mv.c,mv.d)) return { error:'illegal' };
    placeMove(mv.r,mv.c,mv.d);
  }
  const ms=performance.now()-t0;
  // winner 由 placeMove 置位；A 是 1 号还是 2 号决定归属
  const aSide = o.aFirst?1:2;
  return { winner:G.winner, aWon:G.winner===aSide, moves:G.history.length, ms };
}
`, ctx);

function playMatch(a, b, size, rule, games, msA, msB){
  let aWin=0, bWin=0, bad=0, moves=0, ms=0;
  for(let i=0;i<games;i++){
    const aFirst = (i%2===0);
    const r = vm.runInContext('playGame', ctx)({ a, b, size, rule, aFirst, msA, msB });
    if(r.error){ bad++; continue; }
    moves+=r.moves; ms+=r.ms;
    if(r.aWon) aWin++; else bWin++;
  }
  return { aWin, bWin, bad, avgMoves:(moves/Math.max(1,aWin+bWin)).toFixed(1),
           msPerGame:(ms/Math.max(1,aWin+bWin)).toFixed(0) };
}

const GAMES = Number(process.argv[2] || 24);
const configs = [
  { size:4, rule:'standard', a:'legacy-hard', b:'newH', msA:0, msB:40 },
  { size:6, rule:'standard', a:'legacy-hard', b:'newH', msA:0, msB:50 },
  { size:9, rule:'standard', a:'legacy-hard', b:'newH', msA:0, msB:60 },
  { size:9, rule:'reward',   a:'legacy-hard', b:'newH', msA:0, msB:60 },
  { size:9, rule:'standard', a:'new2', b:'newH', msA:40, msB:60 },
  { size:9, rule:'standard', a:'random', b:'newH', msA:0, msB:60 }
];

console.log(`每项 ${GAMES} 局（先手交替）\n`);
console.log('尺寸  规则      A                  B          A胜  B胜  异常  平均手数  每秒局');
console.log('-'.repeat(84));
for(const c of configs){
  const r = playMatch(c.a, c.b, c.size, c.rule, GAMES, c.msA, c.msB);
  const rate = (r.bWin/(r.aWin+r.bWin)*100).toFixed(0);
  console.log(
    String(c.size).padEnd(5),
    c.rule.padEnd(9),
    c.a.padEnd(18),
    c.b.padEnd(10),
    String(r.aWin).padStart(3),
    String(r.bWin).padStart(3),
    String(r.bad).padStart(5),
    String(r.avgMoves).padStart(8),
    String(r.msPerGame).padStart(9),
    `  B胜率 ${rate}%`
  );
}
