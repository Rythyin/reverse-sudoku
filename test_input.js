const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const html = fs.readFileSync('index.html', 'utf8');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.stack || e.message)));

function makeDom(url, opts){
  opts = opts || {};
  return new JSDOM(html, {
    runScripts: 'dangerously', url, virtualConsole: vc,
    beforeParse(w){
      // 终局到结算默认停留 3 秒；同步用例里置 0 以便立即断言，延迟行为见 Phase 16
      w.__END_DELAY_MS = opts.endDelay != null ? opts.endDelay : 0;
      w.localStorage=(()=>{let s={};return{getItem:k=>(k in s?s[k]:null),setItem:(k,v)=>{s[k]=String(v);},removeItem:k=>{delete s[k];}};})();
      try{ Object.defineProperty(w.navigator,'clipboard',{value:{writeText:t=>{w.__copied=t; return Promise.resolve();}}, configurable:true}); }catch(e){}
      w.addEventListener('error', e=>errors.push('window error: '+(e.error&&e.error.stack||e.message)));
    }
  });
}

function click(el){ el.dispatchEvent(new window.MouseEvent('click', {bubbles:true})); }
function firstLegalDigit(doc){
  const bs=[...doc.getElementById('pad').children];
  return bs.find(b=>!b.classList.contains('dis'));
}
// 死格（无任何合法数字）不可选中，挑选目标时跳过
function firstEmptyPlayable(doc){
  for(const c of doc.getElementById('board').children){
    if(c.textContent.trim()==='' && !c.classList.contains('dead')) return c;
  }
  return null;
}
function digitCount(doc){ // number of cells showing an actual digit (not dead ×)
  let n=0; for(const c of doc.getElementById('board').children){ if(c.textContent.trim()!=='') n++; }
  return n;
}

// ===== Phase 1: 玩一局 4x4 到结束，验证结算+棋谱 =====
const dom = makeDom('http://localhost/');
const { window } = dom; const document = window.document;
click([...document.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
click(document.getElementById('startBtn'));
const board = document.getElementById('board');
if (board.children.length !== 16){ console.log('FAIL: 4x4 应有16格, got', board.children.length); process.exit(1); }
console.log('4x4 棋盘构建: 16 格 OK');

let guard=0;
while(document.getElementById('overlay').classList.contains('hidden') && guard<300){
  let target=firstEmptyPlayable(document);
  if(!target) break;
  click(target);
  const d=firstLegalDigit(document);
  if(!d){ click(target); guard++; continue; }
  click(d); guard++;
}
const over = !document.getElementById('overlay').classList.contains('hidden');
const kfCount = document.getElementById('kifuList').querySelectorAll('.kf').length;
const max = +document.getElementById('repRange').max;
const share = document.getElementById('resShare').textContent;
const hasViewBtn = !!document.getElementById('viewKifuBtn');
console.log('对局结束(弹窗):', over, '| 着法数:', kfCount, '| 总步:', max, '| 有查看棋谱按钮:', hasViewBtn);
// 玩家由规则回推：标准模式应 玩家1、玩家2、玩家1… 交替
const meSeq=[...document.querySelectorAll('#kifuList .kf')].map(r=>r.classList.contains('me'));
const altOK = meSeq.length===max && meSeq.every((m,i)=>m===(i%2===0));
console.log('着法玩家交替(1,2,1,2…):', altOK);
const ok1 = over && kfCount>0 && kfCount===max && share.includes('棋谱码') && share.includes('棋谱链接') && hasViewBtn && altOK;
console.log(ok1 ? 'PASS: 结算+棋谱码+着法列表(玩家交替) OK' : 'FAIL: 结算/棋谱异常');

// 滑块逐步复盘
if(max>0){
  const r=document.getElementById('repRange'); r.value=Math.min(3,max);
  r.dispatchEvent(new window.Event('input',{bubbles:true}));
  console.log('滑块到第3步 repInfo:', JSON.stringify(document.getElementById('repInfo').textContent));
}

// ===== Phase 2: 分享链接 ?code= 打开 → 棋盘级浏览 =====
const code = document.getElementById('resShare').dataset.code;
// 紧凑明文格式：2 位36进制/手 + 短表头；无 base64 填充、无 JSON
const compact = code.length <= max*2 + 14 && code.indexOf('{')<0 && code.indexOf('=')<0 && code.indexOf('"')<0;
console.log('棋谱码:', code, '| 长度:', code.length, '(步数', max, ') | 紧凑合规:', compact);
console.log('\n--- Phase 2: 分享链接打开（棋盘级浏览）---');
const dom2 = makeDom('http://localhost/?code=' + encodeURIComponent(code));
const d2 = dom2.window.document;
const gameVisible = !d2.getElementById('game').classList.contains('hidden');
const bannerShown = !d2.getElementById('banner').classList.contains('hidden');
const viewerShown = !d2.getElementById('viewerPanel').classList.contains('hidden');
const overlayHidden = d2.getElementById('overlay').classList.contains('hidden');
const finalCount = digitCount(d2);
const d2Kifu = d2.getElementById('vKifuList').querySelectorAll('.kf').length;
console.log('对局盘可见:', gameVisible, '| banner:', bannerShown, '| 浏览面板:', viewerShown, '| 弹窗隐藏:', overlayHidden);
console.log('终局盘面数字格:', finalCount, '| 浏览着法列表:', d2Kifu, '| 总步:', max);
const ok2 = gameVisible && bannerShown && viewerShown && overlayHidden && finalCount===max && d2Kifu===max && compact;
console.log(ok2 ? 'PASS: 分享链接直接进入棋盘浏览(紧凑码) OK' : 'FAIL: 棋盘浏览异常');

// 浏览滑块：回到起点应无数字，到终局应有 max 个数字
const vr = d2.getElementById('vRepRange');
vr.value=0; vr.dispatchEvent(new dom2.window.Event('input',{bubbles:true}));
const startCount = digitCount(d2);
vr.value=max; vr.dispatchEvent(new dom2.window.Event('input',{bubbles:true}));
const endCount = digitCount(d2);
console.log('滑块起点数字格:', startCount, '| 终局数字格:', endCount);
const ok2b = startCount===0 && endCount===max;
console.log(ok2b ? 'PASS: 浏览滑块 起点/终局 局面正确' : 'FAIL: 滑块局面异常');

// ===== Phase 3: 试下功能 =====
console.log('\n--- Phase 3: 试下演练 ---');
// 先回到一个中段局面（有空格可供试下）
const tk = Math.max(1, Math.floor(max/2));
const vr3 = d2.getElementById('vRepRange');
vr3.value=tk; vr3.dispatchEvent(new dom2.window.Event('input',{bubbles:true}));
const baseCount = digitCount(d2);
console.log('中段局面数字格:', baseCount, '(应=', tk, ')');
click(d2.getElementById('vTrialToggle'));
const trialOn = d2.getElementById('vTrialToggle').textContent.includes('开');
const padVisible = d2.getElementById('pad').style.display !== 'none';
console.log('试下开启:', trialOn, '| 数字盘可见:', padVisible);
// 找一个空格下合法子
let tcell=null;
for(const c of d2.getElementById('board').children){ if(c.textContent.trim()===''){ tcell=c; break; } }
click(tcell);
const td = firstLegalDigit(d2);
let trialOk=false;
if(td){
  click(td);
  const afterTrial = digitCount(d2);
  console.log('试下后数字格:', afterTrial, '(应为', baseCount+1, ')');
  trialOk = afterTrial===baseCount+1;
} else {
  console.log('该步无合法试下点(正常可能)，跳过落子断言');
  trialOk = true;
}
// 重置试下
click(d2.getElementById('vTrialReset'));
const afterReset = digitCount(d2);
console.log('重置后数字格:', afterReset, '(应为', baseCount, ')');
const ok3 = trialOn && padVisible && trialOk && afterReset===baseCount;
console.log(ok3 ? 'PASS: 试下落子+重置 OK' : 'FAIL: 试下异常');

// ===== Phase 4: 菜单「载入棋谱」粘贴码 =====
console.log('\n--- Phase 4: 菜单载入棋谱码 ---');
const dom3 = makeDom('http://localhost/'); const d3 = dom3.window.document;
click(d3.getElementById('loadKifuBtn'));
d3.getElementById('loadInput').value = code;
click(d3.getElementById('loadConfirm'));
const g3 = !d3.getElementById('game').classList.contains('hidden');
const v3 = !d3.getElementById('viewerPanel').classList.contains('hidden');
const c3 = digitCount(d3);
console.log('载入后 对局盘可见:', g3, '| 浏览面板:', v3, '| 终局数字格:', c3, '| 总步:', max);
const ok4 = g3 && v3 && c3===max;
console.log(ok4 ? 'PASS: 菜单粘贴棋谱码载入并浏览 OK' : 'FAIL: 菜单載入异常');

// ===== Phase 5: 复盘红/蓝框 + 试下金色框 =====
console.log('\n--- Phase 5: 复盘红蓝框 / 试下金色框 ---');
const d5 = d2;
// 确保试下关闭，回到中段某步，应出现 last-p1 / last-p2（按落子方）
if(d5.getElementById('vTrialToggle').textContent.includes('开')) click(d5.getElementById('vTrialToggle'));
const vr5 = d5.getElementById('vRepRange');
const k5 = Math.max(1, Math.floor(max/2));
vr5.value = k5; vr5.dispatchEvent(new dom2.window.Event('input',{bubbles:true}));
let reviewCls=[];
for(const c of d5.getElementById('board').children){ if(c.classList.contains('last-p1')) reviewCls.push('p1'); if(c.classList.contains('last-p2')) reviewCls.push('p2'); }
console.log('复盘第', k5, '步 红/蓝框:', reviewCls.join(',')||'(无)');
const ok5a = reviewCls.length===1 && (reviewCls[0]==='p1'||reviewCls[0]==='p2');
// 开启试下并落子 -> 应为金色 last，且无红/蓝框
click(d5.getElementById('vTrialToggle'));
let tcell5=null; for(const c of d5.getElementById('board').children){ if(c.textContent.trim()===''){ tcell5=c; break; } }
click(tcell5);
const td5 = firstLegalDigit(d5);
let ok5b=true;
if(td5){
  click(td5);
  let gold=0, rb=0;
  for(const c of d5.getElementById('board').children){ if(c.classList.contains('last')) gold++; if(c.classList.contains('last-p1')||c.classList.contains('last-p2')) rb++; }
  console.log('试下后 金色框:', gold, '| 红蓝框:', rb);
  ok5b = gold>=1 && rb===0;
} else { console.log('中段无空格可试下(正常)，跳过落子断言'); }
const ok5 = ok5a && ok5b;
console.log(ok5 ? 'PASS: 复盘红蓝框 / 试下金色框 OK' : 'FAIL: 框色异常');

// ===== Phase 6: 棋谱收起/展开 + 侧边布局标志 =====
console.log('\n--- Phase 6: 棋谱收起展开 / 侧边布局 ---');
const d6 = d2;
const viewerOn = d6.getElementById('game').classList.contains('viewer-on');
const head = d6.querySelector('#vKifuList .kf-head');
const body = d6.querySelector('#vKifuList .kf-body');
const hasHead = !!head && !!body;
const defCollapsed = body.classList.contains('collapsed');
console.log('viewer-on(侧边布局标志):', viewerOn, '| 棋谱表头:', hasHead, '| 默认收起(4x4应否):', defCollapsed);
// 点击表头应切换收起
click(head);
const afterClickCollapsed = body.classList.contains('collapsed');
const caret = head.querySelector('.kf-caret').textContent;
console.log('点击表头后 收起:', afterClickCollapsed, '| 箭头:', caret);
click(head);
const afterClick2 = body.classList.contains('collapsed');
const ok6 = viewerOn && hasHead && afterClickCollapsed===!defCollapsed && afterClick2===defCollapsed && (caret==='▸'||caret==='▾');
console.log(ok6 ? 'PASS: 棋谱收起展开 / 侧边布局标志 OK' : 'FAIL: 收起展开异常');

// ===== Phase 7: 点击棋谱步骤跳转 + 当前步高亮 =====
console.log('\n--- Phase 7: 点击棋谱跳转 + 高亮 ---');
const d7 = d3;
const row3 = d7.querySelector('#vKifuList .kf[data-b="-1"][data-step="3"]');
const hasRow3 = !!row3;
if(row3) click(row3);
const cnt3 = digitCount(d7);
const curRows = d7.querySelectorAll('#vKifuList .cur').length;
const curIsStep3 = row3 && row3.classList.contains('cur');
console.log('点击第3步 → 盘面数字格:', cnt3, '(应=3) | 高亮行数:', curRows, '| 第3步高亮:', curIsStep3);
const ok7 = hasRow3 && cnt3===3 && curRows===1 && curIsStep3;
console.log(ok7 ? 'PASS: 点击棋谱跳转+高亮 OK' : 'FAIL: 跳转/高亮异常');

// ===== Phase 8: 试下分支（生成/延展/切换/多分支/点击分支跳转）=====
console.log('\n--- Phase 8: 试下分支 ---');
const d8 = d3;
function playOneTrial(doc){
  for(const c of doc.getElementById('board').children){
    if(c.textContent.trim()!=='' || c.classList.contains('dead')) continue;
    click(c);
    const dg=firstLegalDigit(doc);
    if(dg){ click(dg); return true; }
  }
  return false;
}
// 主线第6步起，开试下并落一手 → 生成分支1
click(d8.querySelector('#vKifuList .kf[data-b="-1"][data-step="6"]'));
click(d8.getElementById('vTrialToggle'));
const ok8a = playOneTrial(d8);
const chips1 = d8.querySelectorAll('#vBranchBar .chip').length;
const hasBranchBlock1 = !!d8.querySelector('#vKifuList .kf-branch-head');
const ok8b = playOneTrial(d8);                        // 延展同一分支
const subRows1 = d8.querySelectorAll('#vKifuList .kf-sub').length;
console.log('分支1 生成:', ok8a, '| chips:', chips1, '(应=2) | 分支块:', hasBranchBlock1, '| 延展后子着:', subRows1, '(应=2)');
// 回主线，自第4步再开一条分支2
click(d8.querySelector('#vBranchBar .chip[data-b="-1"]'));
click(d8.querySelector('#vKifuList .kf[data-b="-1"][data-step="4"]'));
const ok8c = playOneTrial(d8);
const chips2 = d8.querySelectorAll('#vBranchBar .chip').length;
console.log('分支2 生成:', ok8c, '| chips:', chips2, '(应=3)');
// 切换到分支1 → 盘面 = 主线6 + 分支2手 = 8；再点分支1第1手 → 7
click(d8.querySelector('#vBranchBar .chip[data-b="0"]'));
const branch1Count = digitCount(d8);
click(d8.querySelector('#vKifuList .kf-sub[data-b="0"][data-step="1"]'));
const branch1Step1 = digitCount(d8);
const curBranch = d8.querySelectorAll('#vKifuList .cur').length;
console.log('切到分支1 盘面:', branch1Count, '(应=8) | 分支1第1手 盘面:', branch1Step1, '(应=7) | 高亮行数:', curBranch);
const ok8d = ok8a && ok8b && chips1===2 && hasBranchBlock1 && subRows1===2 && ok8c && chips2===3 && branch1Count===8 && branch1Step1===7 && curBranch===1;
console.log(ok8d ? 'PASS: 试下分支(生成/延展/切换/多分支/跳转) OK' : 'FAIL: 分支异常');

// ===== Phase 9: 带分支棋谱码 编码 → 载入 往返 =====
console.log('\n--- Phase 9: 分支棋谱码往返 ---');
click(d8.getElementById('vCopyCode'));
const codeB = dom3.window.__copied;
console.log('分支码:', codeB, '| 长度:', codeB ? codeB.length : 0);
const dom9 = makeDom('http://localhost/?code=' + encodeURIComponent(codeB||''));
const d9 = dom9.window.document;
const mainRows9 = d9.querySelectorAll('#vKifuList .kf[data-b="-1"]').length;
const subRows9 = d9.querySelectorAll('#vKifuList .kf-sub').length;
const chips9 = d9.querySelectorAll('#vBranchBar .chip').length;
console.log('载入分支码 → 主线手:', mainRows9, '(应=16) | 分支子着:', subRows9, '(应=3) | 切换项:', chips9, '(应=3)');
const ok9 = !!codeB && mainRows9===16 && subRows9===3 && chips9===3;
console.log(ok9 ? 'PASS: 分支棋谱码编码/载入往返 OK' : 'FAIL: 分支码往返异常');

// ===== Phase 10: 棋盘外围坐标标注（列A– / 行1–）=====
console.log('\n--- Phase 10: 棋盘坐标标注 ---');
const d10 = d2;
const colL = [...d10.querySelectorAll('#colLabels span')].map(s=>s.textContent).join('');
const rowL = [...d10.querySelectorAll('#rowLabels span')].map(s=>s.textContent).join('');
console.log('列标注:', colL, '(应=ABCD) | 行标注:', rowL, '(应=1234)');
const ok10 = colL==='ABCD' && rowL==='1234';
console.log(ok10 ? 'PASS: 棋盘外围坐标标注 OK' : 'FAIL: 坐标标注异常');

// ===== Phase 11: 奖励回合 —— 试下“该谁走”正确性 =====
console.log('\n--- Phase 11: 奖励回合试下方正确性 ---');
function playToEnd(doc){
  const bd=doc.getElementById('board'); let g=0;
  while(doc.getElementById('overlay').classList.contains('hidden') && g<500){
    let t=firstEmptyPlayable(doc);
    if(!t) break; click(t);
    const dg=[...doc.getElementById('pad').children].find(x=>!x.classList.contains('dis'));
    if(!dg){ g++; continue; } click(dg); g++;
  }
}
const dr = makeDom('http://localhost/'); const drd = dr.window.document;
click([...drd.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
click([...drd.querySelectorAll('#optRule .opt')].find(o=>o.dataset.v==='reward'));
click(drd.getElementById('startBtn'));
playToEnd(drd);
click(drd.getElementById('viewKifuBtn'));
const rowsR=[...drd.querySelectorAll('#vKifuList .kf[data-b="-1"]')];
const psR=rowsR.map(r=>r.classList.contains('me')?1:2);
const hasReward = psR.some((p,i)=>i>0 && p===psR[i-1]);   // 存在“同方连走”即发生了奖励回合
click(drd.getElementById('vTrialToggle'));
let mism=0;
for(let k=1;k<psR.length;k++){
  const row=drd.querySelector(`#vKifuList [data-b="-1"][data-step="${k}"]`); if(row) click(row);
  const m=drd.getElementById('turnName').textContent.match(/玩家(\d)/);
  const shown=m?+m[1]:0;
  if(shown!==psR[k]) mism++;
}
console.log('奖励回合 p 序列:', psR.join(','), '| 含奖励:', hasReward, '| 错配:', mism);
const ok11 = hasReward && mism===0;
console.log(ok11 ? 'PASS: 奖励回合试下“该谁走”正确 OK' : 'FAIL: 奖励回合换方异常');

const allOk1to11 = ok1 && ok2 && ok2b && ok3 && ok4 && ok5 && ok6 && ok7 && ok8d && ok9 && ok10 && ok11;

// ===== Phase 12: 人机先后手 / 重复提示精细化 / 死格不可选中 =====
console.log('\n--- Phase 12: 先后手 / 冲突定位 / 死格 ---');
const sleep = ms => new Promise(r=>setTimeout(r,ms));

// 12a 人机模式显示「先后手」组，共 3 个选项
const dm = makeDom('http://localhost/'); const M = dm.window.document;
click([...M.querySelectorAll('#optMode .opt')].find(o=>o.dataset.v==='pve'));
const firstShown = M.getElementById('grpFirst').style.display === 'block';
const firstOpts = M.querySelectorAll('#optFirst .opt').length;
console.log('先后手组显示:', firstShown, '| 选项数:', firstOpts, '(应=3)');
const ok12a = firstShown && firstOpts===3;

// 12b 人机「后手」：AI 先落 1 子，轮到「你」
click([...M.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
click([...M.querySelectorAll('#optFirst .opt')].find(o=>o.dataset.v==='2'));
click(M.getElementById('startBtn'));

// 12c 重复提示：人人 4x4，A1 落 1 后在同列 B1 再落 1
const dc12 = makeDom('http://localhost/'); const C = dc12.window.document;
click([...C.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
click(C.getElementById('startBtn'));
const ccells = [...C.getElementById('board').children];
click(ccells[0]); click(C.getElementById('pad').children[0]);       // A1 = 1
const afterFirst = digitCount(C);
click(ccells[4]); click(C.getElementById('pad').children[0]);       // A2 = 1 → 同列重复
const conflictMsg = C.getElementById('msg').textContent;
const nSelf = C.querySelectorAll('#board .cell.conflict-self').length;
const nConf = C.querySelectorAll('#board .cell.conflict').length;
const afterSecond = digitCount(C);
console.log('落子后数字格:', afterFirst, '| 冲突后数字格:', afterSecond, '(应仍为1)');
console.log('冲突提示:', JSON.stringify(conflictMsg));
console.log('高亮冲突格:', nConf, '| 目标格虚线:', nSelf);
const ok12c = afterFirst===1 && afterSecond===1 && nConf>=1 && nSelf===1
  && /重复/.test(conflictMsg) && /第 1 列/.test(conflictMsg) && /A1/.test(conflictMsg);

// 12d 死格不可选中（4x4 人人；A1 行有1,2 / 列有3,4 → A1 成死格）
const dd12 = makeDom('http://localhost/'); const Dd = dd12.window.document;
click([...Dd.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
click(Dd.getElementById('startBtn'));
const dcells = [...Dd.getElementById('board').children];
[[1,1],[2,2],[4,3],[8,4]].forEach(([idx,d])=>{
  click(dcells[idx]);
  click(Dd.getElementById('pad').children[d-1]);
});
const target = dcells[0];                                   // A1
const isDeadRendered = target.classList.contains('dead');
click(target);
const deadMsg = Dd.getElementById('msg').textContent;
const deadSelected = target.classList.contains('sel');
console.log('A1 渲染为死格:', isDeadRendered, '| 点击后提示:', JSON.stringify(deadMsg), '| 被选中:', deadSelected);
const ok12d = isDeadRendered && deadSelected===false && /死格/.test(deadMsg);

// ===== Phase 13: 宫线改为浮层（不挤占格子空间）=====
console.log('\n--- Phase 13: 宫线浮层 ---');
function boxLineCheck(size, wantV, wantH){
  const dq = makeDom('http://localhost/'); const Q = dq.window.document;
  click([...Q.querySelectorAll('#optSize .opt')].find(o=>String(o.dataset.v)===String(size)));
  click(Q.getElementById('startBtn'));
  const nb = Q.getElementById('board').children.length;
  const nv = Q.querySelectorAll('#boxLines i.v').length;
  const nh = Q.querySelectorAll('#boxLines i.h').length;
  const noBorders = [...Q.getElementById('board').children].every(c=>!c.classList.contains('bt') && !c.classList.contains('bl'));
  const firstLeft = (Q.querySelector('#boxLines i.v')||{}).style ? Q.querySelector('#boxLines i.v').style.left : '';
  const inOverlay = Q.getElementById('boxLines').parentElement.id === 'boardBox'
    && !Q.getElementById('board').contains(Q.getElementById('boxLines'));
  console.log(`${size}×${size} 格子:${nb} 竖宫线:${nv}(应${wantV}) 横宫线:${nh}(应${wantH}) | 格子无边框类:${noBorders} | 浮层独立:${inOverlay} | left=${firstLeft}`);
  return nb===size*size && nv===wantV && nh===wantH && noBorders && inOverlay && /^calc\(/.test(firstLeft);
}
const ok13 = boxLineCheck(4,1,1) && boxLineCheck(6,1,2) && boxLineCheck(9,2,2);
// 4×4 边界应落在 50%：50% - 1.5px（3px 线中心对齐 1px 细缝）
const q4 = makeDom('http://localhost/'); const Q4 = q4.window.document;
click([...Q4.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
click(Q4.getElementById('startBtn'));
const left4 = Q4.querySelector('#boxLines i.v').style.left;
const ok13b = /^calc\(50% - 1\.5px\)$/.test(left4);   // jsdom 会把 50.0000% 归一化为 50%
console.log('4×4 竖宫线 left:', left4, '| 命中 50%-1.5px:', ok13b);
console.log((ok13 && ok13b) ? 'PASS: 宫线浮层 OK' : 'FAIL: 宫线浮层异常');

// ===== Phase 14: 新手教程（6 步 + 3 步实操）=====
console.log('\n--- Phase 14: 新手教程 ---');
const dtut = makeDom('http://localhost/'); const T = dtut.window.document;
click(T.getElementById('tutBtn'));
const tutOpen = !T.getElementById('tutModal').classList.contains('hidden');
const tutDots = T.querySelectorAll('#tutDots i').length;
const tutTitle0 = T.getElementById('tutTitle').textContent;
const tutPanelHidden0 = T.getElementById('tutPanel').classList.contains('hidden');
const tutNext = T.getElementById('tutNext');
click(tutNext);
// 第 2 步：实操落子（A1 = 1）
const tutCells1 = [...T.getElementById('tutBoard').children];
const tutNextDisabled1 = tutNext.disabled;
click(tutCells1[0]);
click(T.getElementById('tutPad').children[0]);
const tutPlaced1 = tutCells1[0].textContent.trim();
const tutNextEnabled1 = !tutNext.disabled;
click(tutNext);
// 第 3 步：冲突提示 → 合法落子
const tutCells2 = [...T.getElementById('tutBoard').children];
click(tutCells2[4]);
click(T.getElementById('tutPad').children[0]);              // A2 = 1 → 同列/同宫重复
const tutConflictMsg = T.getElementById('tutMsg').textContent;
const tutConflictMarks = T.querySelectorAll('#tutBoard .cell.conflict').length;
const tutSelfMarks = T.querySelectorAll('#tutBoard .cell.conflict-self').length;
const tutStillEmpty2 = tutCells2[4].textContent.trim()==='';
const tutNextDisabled2 = tutNext.disabled;
click(T.getElementById('tutPad').children[1]);              // A2 = 2 → 合法
const tutPlaced2 = tutCells2[4].textContent.trim();
const tutNextEnabled2 = !tutNext.disabled;
click(tutNext);
// 第 4 步：死格不可选中
const tutCells3 = [...T.getElementById('tutBoard').children];
const tutDeadRendered = tutCells3[0].classList.contains('dead');
click(tutCells3[0]);
const tutDeadMsg = T.getElementById('tutMsg').textContent;
const tutDeadSelected = tutCells3[0].classList.contains('sel');
const tutNextEnabled3 = !tutNext.disabled;
click(tutNext);                                             // 第 5 步（静态）
click(tutNext);                                             // 第 6 步（静态）
const tutLastLabel = tutNext.textContent;
click(tutNext);                                             // 结束教程
const tutClosed = T.getElementById('tutModal').classList.contains('hidden');
const tutMenuVisible = !T.getElementById('menu').classList.contains('hidden');
const tutGameHidden = T.getElementById('game').classList.contains('hidden');
const tutCloseBtnHidden = T.getElementById('tutClose').style.display === 'none';
console.log('打开:', tutOpen, '| 步数:', tutDots, '(应=6) | 首步标题:', JSON.stringify(tutTitle0), '| 首步无实操面板:', tutPanelHidden0);
console.log('落子步骤: 实操前下一步禁用:', tutNextDisabled1, '| 落子后格:', tutPlaced1, '| 下一步可用:', tutNextEnabled1);
console.log('冲突步骤: 提示:', JSON.stringify(tutConflictMsg), '| 冲突格:', tutConflictMarks, '| 虚线目标:', tutSelfMarks, '| 未落子:', tutStillEmpty2, '| 下一步禁用:', tutNextDisabled2);
console.log('死格步骤: ×标记:', tutDeadRendered, '| 提示:', JSON.stringify(tutDeadMsg), '| 被选中:', tutDeadSelected, '| 下一步可用:', tutNextEnabled3);
console.log('末步按钮:', JSON.stringify(tutLastLabel), '| 跳过按钮隐藏:', tutCloseBtnHidden, '| 弹窗关闭:', tutClosed, '| 回到菜单:', tutMenuVisible, '| 未开局:', tutGameHidden);
const ok14 = tutOpen && tutDots===6 && /目标/.test(tutTitle0) && tutPanelHidden0
  && tutNextDisabled1 && tutPlaced1==='1' && tutNextEnabled1
  && tutConflictMarks>=1 && tutSelfMarks===1 && /重复/.test(tutConflictMsg) && tutStillEmpty2 && tutNextDisabled2
  && tutPlaced2==='2' && tutNextEnabled2
  && tutDeadRendered && /死格/.test(tutDeadMsg) && tutDeadSelected===false && tutNextEnabled3
  && /结束教程/.test(tutLastLabel) && tutCloseBtnHidden && tutClosed && tutMenuVisible && tutGameHidden;
console.log(ok14 ? 'PASS: 新手教程(6步/落子/冲突/死格/结束教程) OK' : 'FAIL: 新手教程异常');

// ===== Phase 15: 新手教程 宫线浮层 + 键盘操作 =====
console.log('\n--- Phase 15: 新手教程宫线与键盘 ---');
const dk = makeDom('http://localhost/'); const K = dk.window.document;
click(K.getElementById('tutBtn'));
const tutLineV = K.querySelectorAll('#tutBoxLines i.v').length;
const tutLineH = K.querySelectorAll('#tutBoxLines i.h').length;
const tutLineLeft = (K.querySelector('#tutBoxLines i.v')||{style:{}}).style.left;
const tutBoxOverlay = K.getElementById('tutBoxLines').parentElement.id === 'tutBoardWrap'
  && !K.getElementById('tutBoard').contains(K.getElementById('tutBoxLines'));
click(K.getElementById('tutNext'));                       // 第 2 步：实操落子
const keyEv = k => K.dispatchEvent(new dk.window.KeyboardEvent('keydown',{key:k,bubbles:true}));
keyEv('ArrowRight');                                       // 方向键：不选中、不移动
const kSelNone = K.querySelectorAll('#tutBoard .cell.sel').length;
const kCells = [...K.getElementById('tutBoard').children];
click(kCells[0]);                                          // 鼠标选中 A1
const kSelClick = K.querySelectorAll('#tutBoard .cell.sel').length;
keyEv('ArrowRight');                                       // 方向键不移动选中格
const kSelAfterArrow = K.querySelectorAll('#tutBoard .cell.sel').length;
const kSelStayA1 = kCells[0].classList.contains('sel');
keyEv('Backspace');                                        // Backspace 不清除选中
const kSelAfterBack = K.querySelectorAll('#tutBoard .cell.sel').length;
keyEv('2');                                                // 键盘输入数字落子 A1 = 2
const kPlaced = kCells[0].textContent.trim();
const kNextOk = !K.getElementById('tutNext').disabled;
click(K.getElementById('tutNext'));                       // 进入第 3 步（冲突实操）
const step3Title = K.getElementById('tutTitle').textContent;
click(K.getElementById('tutPrev'));                       // 返回第 2 步：局面重置且可重新操作
const backTitle = K.getElementById('tutTitle').textContent;
const kBackCells = [...K.getElementById('tutBoard').children];
const kBackNextDisabled = K.getElementById('tutNext').disabled;
click(kBackCells[0]);
const kBackSel = K.querySelectorAll('#tutBoard .cell.sel').length;
click(K.getElementById('tutPad').children[0]);            // 重新落子 A1 = 1
const kBackPlaced = kBackCells[0].textContent.trim();
const kBackNextOk = !K.getElementById('tutNext').disabled;
console.log('教程宫线 竖:', tutLineV, '(应1) 横:', tutLineH, '(应1) | left=', tutLineLeft, '| 浮层独立:', tutBoxOverlay);
console.log('键盘: 未选中时方向键选中数:', kSelNone, '(应0) | 点击选中:', kSelClick, '(应1) | 方向键后仍在A1:', kSelStayA1, '| Backspace后选中数:', kSelAfterBack, '(应1) | 键盘落子:', kPlaced, '| 下一步可用:', kNextOk);
console.log('返回上一步: 第3步标题:', JSON.stringify(step3Title), '| 返回后标题:', JSON.stringify(backTitle), '| 返回后下一步禁用:', kBackNextDisabled, '| 重新选中:', kBackSel, '(应1) | 重新落子:', kBackPlaced, '| 完成可用:', kBackNextOk);
const ok15 = tutLineV===1 && tutLineH===1 && /^calc\(50% - 1\.5px\)$/.test(tutLineLeft) && tutBoxOverlay
  && kSelNone===0 && kSelClick===1 && kSelStayA1 && kSelAfterArrow===1 && kSelAfterBack===1 && kPlaced==='2' && kNextOk
  && /冲突/.test(step3Title) && /动手/.test(backTitle) && kBackNextDisabled
  && kBackSel===1 && kBackPlaced==='1' && kBackNextOk;
console.log(ok15 ? 'PASS: 新手教程宫线浮层+仅数字键输入+返回上一步可重做 OK' : 'FAIL: 教程宫线/键盘/返回上一步异常');

// ===== Phase 16: 终局先停留约 3 秒并弹 toast，再弹结算 =====
let ok16 = false;
const d16 = makeDom('http://localhost/', {endDelay: 3000});
const D16 = d16.window.document;
click([...D16.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
click(D16.getElementById('startBtn'));
let stuck16 = 0;
for(let i=0;i<60 && stuck16<2;i++){
  const before = digitCount(D16);
  const t = firstEmptyPlayable(D16);
  if(!t){ stuck16++; continue; }
  click(t);
  const dg = firstLegalDigit(D16);
  if(dg) click(dg);
  if(digitCount(D16)===before) stuck16++; else stuck16=0;
}
const overNow = digitCount(D16);
const hiddenAtEnd = D16.getElementById('overlay').classList.contains('hidden');
const toastEl16 = D16.getElementById('toast');
const toastShown = toastEl16.classList.contains('show');
const toastText = toastEl16.textContent;

(async ()=>{
  await sleep(900);
  const stat = M.getElementById('statTxt').textContent;
  const turn = M.getElementById('turnName').textContent;
  const cnt = digitCount(M);
  const m = stat.match(/玩家\s*(\d+)\s*:\s*(\d+)\s*AI/);
  const aiFirst = !!m && +m[1]===0 && +m[2]===1;
  console.log('AI先手 → 盘面数字格:', cnt, '| 轮到:', turn, '| 比分:', stat.replace(/\s+/g,' '));
  const ok12b = cnt===1 && aiFirst && turn==='玩家';

  // 12e 随机先后手：能正常开局（不报错，最多 1 子）
  const drnd = makeDom('http://localhost/'); const R = drnd.window.document;
  click([...R.querySelectorAll('#optMode .opt')].find(o=>o.dataset.v==='pve'));
  click([...R.querySelectorAll('#optFirst .opt')].find(o=>o.dataset.v==='random'));
  click(R.getElementById('startBtn'));
  await sleep(900);
  const ok12e = digitCount(R)<=1;
  console.log('随机先后手 → 开局正常:', ok12e, '| 盘面数字格:', digitCount(R));

  console.log('\n--- Phase 16: 终局延迟结算 + toast ---');
  console.log('终局数字格:', overNow, '| 立即弹结算:', hiddenAtEnd===false, '(应false) | toast:', toastShown, JSON.stringify(toastText));
  await sleep(900);
  const hiddenAt1s = D16.getElementById('overlay').classList.contains('hidden');
  await sleep(2500);
  const shownAt3s = !D16.getElementById('overlay').classList.contains('hidden');
  const kifu16 = D16.getElementById('kifuList').querySelectorAll('.kf').length;
  console.log('1秒时仍停留:', hiddenAt1s, '(应true) | 约3秒后弹结算:', shownAt3s, '| 棋谱手数:', kifu16);
  ok16 = hiddenAtEnd && toastShown && /获胜/.test(toastText) && hiddenAt1s && shownAt3s && kifu16===overNow;
  console.log(ok16 ? 'PASS: 终局延迟结算+toast OK' : 'FAIL: 终局延迟结算异常');

  // ===== Phase 17: AI 获胜文案带难度 + 棋谱码 v3 携带 AI 档位 =====
  console.log('\n--- Phase 17: AI 难度文案 + 棋谱码 v3 ---');
  const dp = makeDom('http://localhost/');
  const P = dp.window.document;
  click([...P.querySelectorAll('#optMode .opt')].find(o=>o.dataset.v==='pve'));
  click([...P.querySelectorAll('#optDiff .opt')].find(o=>o.dataset.v==='master'));
  click([...P.querySelectorAll('#optSize .opt')].find(o=>o.dataset.v==='4'));
  click(P.getElementById('startBtn'));
  // 直接置终局状态，验证 AI 获胜文案与棋谱码（AI 档位=大师、玩家先手）
  dp.window.eval('G.winner=2; G.over=true; showResult();');
  const aiWinTxt = P.getElementById('resWin').textContent;
  const aiToastTxt = dp.window.eval('endToastText()');
  const codeAi = dp.window.eval('encodeKifu()');
  const headOk = /^34[0-9a-z][0-9a-z]\.$/.test(codeAi.split('.')[0]+'.') && codeAi.split('.')[0].length===4;
  let oldRejected = false;
  try{ dp.window.eval("decodeKifu('2401200.0a1b')"); }catch(e){ oldRejected = true; }
  // AI 先手 + 奖励回合 的标记位往返
  const codeAiFirst = dp.window.eval("G.firstPlayer=2; G.winRule='reward'; encodeKifu()");
  const headAiFirst = codeAiFirst.split('.')[0];
  const decAiFirst = dp.window.eval(`JSON.stringify(decodeKifu('${codeAiFirst}'))`);
  const aiFirstOk = (headAiFirst[2]==='7') && /"f":2/.test(decAiFirst) && /"w":1/.test(decAiFirst) && /"a":"master"/.test(decAiFirst);
  dp.window.eval("G.firstPlayer=1; G.winRule='standard';");
  console.log('AI获胜文案:', JSON.stringify(aiWinTxt), '| toast:', JSON.stringify(aiToastTxt), '| 棋谱头:', codeAi.split('.')[0], '| v3定长头:', headOk, '| 拒绝v2旧码:', oldRejected, '| 人机+奖励+AI先手头:', headAiFirst, '往返:', aiFirstOk);
  const dp2 = makeDom('http://localhost/?code=' + encodeURIComponent(codeAi));
  const P2 = dp2.window.document;
  const bannerAi = P2.getElementById('banner').textContent;
  const aiState = dp2.window.eval('JSON.stringify({a:G.aiLevel,m:G.mode,f:G.firstPlayer,r:G.winner,w:G.winRule})');
  console.log('分享载入 banner:', JSON.stringify(bannerAi));
  console.log('载入状态:', aiState);
  const ok17 = /AI（大师）\s*获胜/.test(aiWinTxt) && /AI（大师）\s*获胜/.test(aiToastTxt)
    && headOk && oldRejected && aiFirstOk
    && /AI 难度：大师/.test(bannerAi) && /AI（大师）\s*获胜/.test(bannerAi)
    && /"a":"master"/.test(aiState) && /"m":"pve"/.test(aiState) && /"f":1/.test(aiState) && /"r":2/.test(aiState);
  console.log(ok17 ? 'PASS: AI 难度文案 + 棋谱码 v3 OK' : 'FAIL: AI 难度/棋谱码 v3 异常');

  const ok12 = ok12a && ok12b && ok12c && ok12d && ok12e;
  console.log(ok12 ? 'PASS: 先后手 / 冲突定位 / 死格 OK' : 'FAIL: 新功能异常');

  const allOk = allOk1to11 && ok12 && ok13 && ok13b && ok14 && ok15 && ok16 && ok17;
  console.log('\n==== ' + (allOk ? 'ALL PASS' : 'SOME FAIL') + ' ====');

  if(errors.length){ console.log('\nRUNTIME ERRORS:\n'+errors.join('\n---')); process.exit(2); }
  else console.log('NO runtime errors captured.');
})();
