import test from 'node:test';
import assert from 'node:assert/strict';
import {responseAt,matchesMove,privateLog,practiceLog} from '../js/review.js';
import {settlement,JANTAMA,normalizeRules} from '../js/rules.js';
import {emptyState,migrateV1,visibleTiles,estimateRemaining} from '../js/state.js';
import {discardOptions} from '../js/analysis.js';
import {parseLegacy} from '../js/tiles.js';
test('スルーと後の打牌は別の判断',()=>{
 const log=[{type:'dahai',actor:2,pai:'P'},{type:'reach_accepted',actor:2},{type:'tsumo',actor:0,pai:'S'},{type:'dahai',actor:0,pai:'S'}];
 assert.equal(responseAt(log,0,0).type,'none');
 assert.equal(responseAt(log,2,0).pai,'S');
 assert.equal(responseAt(log,3,0),null);
});
test('リーチの打牌も比較',()=>{
 const log=[{type:'tsumo',actor:0},{type:'reach',actor:0},{type:'dahai',actor:0,pai:'1m'}];
 assert(!matchesMove({type:'reach_dahai',pai:'9m'},responseAt(log,0,0)));
});
test('他家の手牌をマスクして不正な自家牌を拒否',()=>{
 const log=practiceLog();log[1].tehais[1][0]='C';
 assert.equal(privateLog(log,0)[1].tehais[1][0],'?');
 assert.throws(()=>privateLog(log,1));
 log[2].pai='3m';assert.throws(()=>privateLog(log,0));
});
test('ウマ・オカの自動精算と手動指定',()=>{
 const r={...JANTAMA,returnPoints:40000};
 const a=settlement([40000,35000,30000],[1,2,3],r);
 assert.equal(a.net,0);assert.equal(a.oka,15);
 assert.equal(settlement([40000,35000,30000],[1,2,3],{...r,autoOka:false,oka:9}).oka,9);
 assert.throws(()=>normalizeRules({...r,redPin:3,goldPin:2}));
});
test('リーチ中はツモ切り・全待ちフリテン',()=>{
 const s=emptyState();s.hand=practiceLog()[1].tehais[0];s.tsumo='N';
 s.players[0].riichi=true;s.players[0].river=[{t:'9p'}];
 const rows=discardOptions(s,JANTAMA).rows;
 assert.equal(rows.length,1);
 assert(rows[0].values.dama.every(x=>x.furiten && x.ron.yaku.some(y=>y.name==='立直')));
});
test('通常・赤・金五の未見数と和了点を分ける',()=>{
 const s=emptyState();s.hand=parseLegacy('12346p 123789s EE');s.tsumo='N';
 const vals=discardOptions(s,{...JANTAMA,goldPin:1}).rows.find(x=>x.tile==='N').values.riichi;
 assert.deepEqual(vals.map(x=>x.left),[2,1,1]);
 assert.equal(vals[2].ron.han-vals[0].ron.han,2);
});
test('加槓と河を二重計上しない',()=>{
 const s=emptyState();s.players[0].river=[{t:'P',calledBy:1}];s.players[1].melds=[{type:'kakan',tiles:Array(4).fill('P'),from:0}];
 assert.equal(visibleTiles(s).length,4);assert.equal(estimateRemaining(s),54);
});
test('v0.1の0点と末尾のツモ牌を保持',()=>{
 const s=migrateV1({hand:'12345678p23477sN',score0:'0'});
 assert.equal(s.players[0].score,0);assert.equal(s.tsumo,'N');
});

import {callVariants,appendCall,appendKan,appendDiscard,undoAction} from '../js/recorder.js';
test('他家の暗槓と赤五1枚を記録・操作ごとに取り消し',()=>{
 const log=practiceLog().slice(0,2);
 log[1].oya=1;
 const kan=appendKan(log,1,'5s');
 assert.deepEqual(kan.at(-1).consumed,['5s','5s','5s','5sr']);
 assert.deepEqual(undoAction(kan),log);
 assert.equal(privateLog(kan,0).at(-1).actor,1);
});
test('ポンに含めた赤五を加槓で保持',()=>{
 const log=practiceLog().slice(0,2);
 log[1].oya=1;
 const discard=appendDiscard(log,1,'5s');
 const options=callVariants(discard,2,'pon');
 assert.equal(options.length,2);
 const pon=appendCall(discard,'pon',2,options.find(a=>a.includes('5sr')));
 assert.throws(()=>appendKan(pon,2,'5s',true));
 const turn=[...pon,{type:'dahai',actor:2,pai:'P',tsumogiri:false},{type:'tsumo',actor:2,pai:'?'}];
 const added=appendKan(turn,2,'5s',true).at(-1);
 assert.equal(added.pai,'5s');assert(added.consumed.includes('5sr'));
});
test('リーチ宣言と打牌をまとめて戻す',()=>{
 const log=practiceLog();
 assert.deepEqual(undoAction(appendDiscard(log,0,'N',{reach:true,tsumogiri:true})),log);
});
