const posted={};
const events=[{id:5,name:'第1回闘技場大会',participants:[{uuid:'p1',player_name:'Alice'},{uuid:'p2',player_name:'Bob'}],prize_amount:50000,bet_pool:12000}];
const bets=[{id:1,status:'WON',event_name:'前回大会',predicted_player_name:'Alice',created_at:'2026-12-14T10:00:00Z',amount:1000,payout_amount:2400},{id:2,status:'LOST',event_name:'前々回',predicted_player_name:'Bob',created_at:'2026-12-10T10:00:00Z',amount:500},{id:3,status:'ACTIVE',event_name:'今回',predicted_player_name:'Alice',created_at:'2026-12-15T10:00:00Z',amount:800}];
const pets=[{mob_type:'WOLF',display_name:'オオカミ',tame_cost:5000},{mob_type:'CAT',display_name:'ネコ',tame_cost:3000}];
module.exports={api:{},tests:[
 {name:'ペットショップ',path:'/pet-shop',api:{'/api/pets/catalog':()=>pets},expect:['購入するアカウント','オオカミ','5,000 円','ネコ','/cmob claim'],shot:'s3-pet'},
 {name:'ペット購入',path:'/pet-shop',api:{'/api/pets/catalog':()=>pets,'POST /api/pets/purchase':({req})=>{posted.pet=JSON.parse(req.postData());return {message:'購入しました'}}},
  run:async(pg)=>{await pg.click('button:has-text("購入する") >> nth=0');await pg.waitForTimeout(300);await pg.click('button:has-text("購入する") >> nth=-1');await pg.waitForTimeout(500)},after:async()=>posted.pet&&posted.pet.mob_type==='WOLF'&&posted.pet.buyer_uuid==='u1'},
 {name:'ペット: 空',path:'/pet-shop',api:{'/api/pets/catalog':()=>[]},expect:['現在販売中のペットはありません']},
 {name:'アリーナ',path:'/arena',api:{'/api/arena/events':()=>events,'/api/arena/my-bets':()=>bets},expect:['第1回闘技場大会','Alice vs Bob','50,000 円','12,000 円','この対戦に賭ける','的中','不的中','受付中','2,400 円','500 円'],shot:'s3-arena'},
 {name:'アリーナ: 賭ける',path:'/arena',api:{'/api/arena/events':()=>events,'/api/arena/my-bets':()=>bets,'POST /api/arena/events/5/bet':({req})=>{posted.bet=JSON.parse(req.postData());return {message:'賭けました'}}},
  run:async(pg)=>{await pg.click('text=この対戦に賭ける');await pg.waitForTimeout(300);await pg.click('button:has-text("Bob")');await pg.locator('[role=dialog] input').first().fill('1500');await pg.click('[role=dialog] button:has-text("賭ける")');await pg.waitForTimeout(600)},after:async()=>posted.bet&&posted.bet.predicted_uuid==='p2'&&String(posted.bet.amount)==='1500'},
 {name:'アリーナ: 選択なしはエラー',path:'/arena',api:{'/api/arena/events':()=>events,'/api/arena/my-bets':()=>[]},expect:['賭け履歴がありません'],run:async(pg)=>{await pg.click('text=この対戦に賭ける');await pg.waitForTimeout(300);await pg.click('[role=dialog] button:has-text("賭ける")');await pg.waitForTimeout(300)},after:async(pg)=>(await pg.evaluate(()=>document.body.innerText)).includes('予想するプレイヤーを選択してください')},
]};
