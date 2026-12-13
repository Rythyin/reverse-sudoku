"use strict";
// 复刻 index.html 中的纯逻辑，验证终局/胜负自洽/奖励回合。
const SIZES={4:{N:4,boxW:2,boxH:2},6:{N:6,boxW:3,boxH:2},9:{N:9,boxW:3,boxH:3}};
function makeGame(size,rule){
  const cfg=SIZES[size];
  const board=[]; for(let r=0;r<cfg.N;r++){board.push([]); for(let c=0;c<cfg.N;c++) board[r].push({v:0,o:0});}
  return {N:cfg.N,boxW:cfg.boxW,boxH:cfg.boxH,board,current:1,winRule:rule,history:[],over:false,winner:0,lastMove:null};
}
function isLegal(G,r,c,d){
  const {N,boxW,boxH,board}=G;
  if(board[r][c].v!==0) return false;
  for(let i=0;i<N;i++){ if(board[r][i].v===d) return false; if(board[i][c].v===d) return false; }
  const br=Math.floor(r/boxH),bc=Math.floor(c/boxW);
  for(let i=br*boxH;i<br*boxH+boxH;i++) for(let j=bc*boxW;j<bc*boxW+boxW;j++) if(board[i][j].v===d) return false;
  return true;
}
function anyLegalMove(G){
  const {N,boxW,boxH,board}=G;
  for(let r=0;r<N;r++) for(let c=0;c<N;c++){ if(board[r][c].v!==0) continue;
    for(let d=1;d<=N;d++) if(isLegal(G,r,c,d)) return true; }
  return false;
}
function unitCompleted(G,r,c){
  const {N,boxW,boxH,board}=G;
  let a=true; for(let i=0;i<N;i++) if(board[r][i].v===0){a=false;break;} if(a) return true;
  a=true; for(let i=0;i<N;i++) if(board[i][c].v===0){a=false;break;} if(a) return true;
  const br=Math.floor(r/boxH),bc=Math.floor(c/boxW); let full=true;
  for(let i=br*boxH;i<br*boxH+boxH;i++) for(let j=bc*boxW;j<bc*boxW+boxW;j++) if(board[i][j].v===0) full=false;
  return full;
}
function placeMove(G,r,c,d){
  if(!isLegal(G,r,c,d)) return null;
  const mover=G.current;
  G.board[r][c]={v:d,o:mover}; G.history.push({r,c,d,p:mover}); G.lastMove={r,c};
  const completed=unitCompleted(G,r,c);
  const reward=(G.winRule==='reward'&&completed);
  if(!reward) G.current=3-mover;
  if(!anyLegalMove(G)){ G.over=true; G.winner=mover; }
  return {completed,reward,mover};
}
function allLegalMoves(G){ const {N,boxW,boxH,board}=G,out=[];
  for(let r=0;r<N;r++) for(let c=0;c<N;c++){ if(board[r][c].v!==0) continue;
    for(let d=1;d<=N;d++) if(isLegal(G,r,c,d)) out.push({r,c,d}); } return out; }

// 随机玩家
function randomGame(size,rule){
  const G=makeGame(size,rule); let guard=0;
  while(!G.over){
    const moves=allLegalMoves(G); if(!moves.length) break;
    const mv=moves[Math.floor(Math.random()*moves.length)];
    placeMove(G,mv.r,mv.c,mv.d);
    if(++guard>100000){ throw new Error('NO TERMINATION'); }
  }
  // 验证：终局时确实无合法着法
  if(anyLegalMove(G)) throw new Error('over but still has move');
  // 验证：winner == 最后一步的玩家
  const last=G.history[G.history.length-1];
  if(G.winner!==last.p) throw new Error('winner != last mover');
  return G;
}
// 贪心玩家（模拟 AI medium）
function greedyGame(size,rule){
  const G=makeGame(size,rule); let guard=0;
  while(!G.over){
    const moves=allLegalMoves(G); if(!moves.length) break;
    let best=moves[0],bestScore=-1e9;
    for(const mv of moves){
      const {r,c,d}=mv; G.board[r][c]={v:d,o:G.current};
      const comp=unitCompleted(G,r,c); let s=0;
      if(rule==='reward'&&comp) s+=1000;
      // 对手合法着法数（粗糙）
      let opp=0; for(let rr=0;rr<G.N;rr++)for(let cc=0;cc<G.N;cc++){if(G.board[rr][cc].v)continue;for(let dd=1;dd<=G.N;dd++)if(isLegal(G,rr,cc,dd))opp++;}
      s-=opp*5; s+=Math.random()*0.5;
      G.board[r][c]={v:0,o:0};
      if(s>bestScore){bestScore=s;best=mv;}
    }
    placeMove(G,best.r,best.c,best.d);
    if(++guard>100000) throw new Error('NO TERMINATION');
  }
  if(anyLegalMove(G)) throw new Error('over but still has move');
  const last=G.history[G.history.length-1];
  if(G.winner!==last.p) throw new Error('winner != last mover');
  return G;
}

let fails=0;
for(const size of [4,6,9]){
  for(const rule of ['standard','reward']){
    for(let i=0;i<300;i++){
      try{
        const G = i%2? greedyGame(size,rule) : randomGame(size,rule);
        // 额外检查：终局空格要么已满，要么每个空格都无合法数字
        const {N,boxW,boxH,board}=G;
        let deadOK=true;
        for(let r=0;r<N;r++)for(let c=0;c<N;c++){ if(board[r][c].v===0){ let any=false; for(let d=1;d<=N;d++) if(isLegal(G,r,c,d)) any=true; if(any) deadOK=false; } }
        if(!deadOK) throw new Error('dead cell still has legal move');
      }catch(e){ fails++; if(fails<=5) console.log('FAIL',size,rule,e.message); }
    }
  }
}
console.log(fails===0? 'ALL PASS ✅ (6 configs × 300 games = 1800 games terminated & consistent)' : ('FAILS: '+fails));
