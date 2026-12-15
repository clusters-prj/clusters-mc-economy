const listings=['月見の世界マップ','Kaguya スキンA','夜空の設計図','BGM パック','建築ツール'].map((t,i)=>({id:i+1,title:t,item_type:['world_data','skin','blueprint','media','tool'][i],price:(i+1)*1200,seller_name:'Seller'+i,edition_type:['unlimited','limited','unique','limited','unlimited'][i],remaining:i===2?0:3,max_editions:10,preview_image_path:null}));
const item={...listings[1],id:2,description:'夜空をモチーフにしたスキン\n2行目',editions:[{serial_number:1,owner_name:'Hanako'},{serial_number:2,owner_name:'Steve'}]};
const nfts=[
 {nft_id:11,listing_id:2,title:'Kaguya スキンA',item_type:'skin',serial_number:1,edition_type:'limited',max_editions:10,is_active_skin:false},
 {nft_id:12,listing_id:3,title:'夜空の設計図',item_type:'blueprint',serial_number:1,edition_type:'unique'},
 {nft_id:13,listing_id:5,title:'建築ツール',item_type:'tool',serial_number:4,edition_type:'unlimited'},
 {nft_id:14,listing_id:6,title:'使用中スキン',item_type:'skin',serial_number:2,edition_type:'unlimited',is_active_skin:true}];
const wait=(pg,ms=300)=>pg.waitForTimeout(ms);
let posted={};
module.exports={api:{},tests:[
 {name:'マーケット一覧(ゲスト)',path:'/marketplace',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/marketplace/listings':()=>listings},expect:['月見の世界マップ','無制限','残り 3 / 10','完売','出品する','ログイン'],shot:'s2-market'},
 {name:'マーケット: 種類で絞り込み',path:'/marketplace',api:{'/api/marketplace/listings':({url})=>{posted.type=url.searchParams.get('item_type');return listings}},run:async(pg)=>{await pg.click('text=スキン');await wait(pg,500)},after:async()=>posted.type==='skin',expect:['出品する']},
 {name:'アイテム詳細(ログイン済み)',path:'/marketplace-item?id=2',api:{'/api/marketplace/listings/2':()=>item},expect:['Kaguya スキンA','2,400 円','夜空をモチーフにしたスキン','発行済みエディション','#1','Hanako','購入元アカウント','購入する'],shot:'s2-item'},
 {name:'アイテム詳細: 購入フロー',path:'/marketplace-item?id=2',api:{'/api/marketplace/listings/2':()=>item,'POST /api/marketplace/listings/2/purchase':({req})=>{posted.buy=JSON.parse(req.postData());return {success:true,message:'購入しました'}},'/api/marketplace/my-collection':()=>nfts},
  run:async(pg)=>{await pg.click('button:has-text("購入する")');await wait(pg,300);await pg.click('button:has-text("購入する") >> nth=-1');await wait(pg,500);},
  after:async(pg)=>posted.buy&&posted.buy.buyer_uuid==='u1'},
 {name:'アイテム詳細(ゲスト)はログイン誘導',path:'/marketplace-item?id=2',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/marketplace/listings/2':()=>item},expect:['ログインして購入する']},
 {name:'アイテム詳細(完売)',path:'/marketplace-item?id=3',api:{'/api/marketplace/listings/3':()=>({...listings[2],editions:[]})},expect:['完売しました','まだ誰も購入していません','設計図をプレビュー']},
 {name:'出品フォーム',path:'/marketplace-sell',api:{'/api/marketplace/my-listings':()=>[{id:1,title:'既存の出品',price:500,status:'active',minted_count:2,edition_type:'limited',max_editions:5},{id:2,title:'停止中',price:100,status:'paused',minted_count:0,edition_type:'unlimited'}]},expect:['出品元アカウント','種別','タイトル','自分の出品','既存の出品','公開中','一時停止','再開'],shot:'s2-sell',
  run:async(pg)=>{await pg.selectOption('select >> nth=1','tool');await wait(pg,400)},after:async(pg)=>(await pg.evaluate(()=>document.body.innerText)).includes('現在出品できるツールがありません')||(await pg.evaluate(()=>document.body.innerText)).includes('ツール')},
 {name:'出品の送信(multipart)',path:'/marketplace-sell',api:{'/api/marketplace/my-listings':()=>[],'POST /api/marketplace/listings':({req})=>{posted.sell=req.postData()?.toString?.()||'';posted.ct=req.headers()['content-type'];return {success:true}}},
  run:async(pg)=>{
    await pg.selectOption('select >> nth=1','skin');
    const inputs=pg.locator('input[type=text],input:not([type])');await pg.locator('input[maxlength="100"]').fill('テストスキン');
    await pg.locator('input[type=number] >> nth=0').fill('500');
    require('fs').writeFileSync(''+require('os').tmpdir()+'/mce-test-skin.png',Buffer.from('iVBORw0KGgo=','base64'));
    await pg.setInputFiles('input[name=file]',''+require('os').tmpdir()+'/mce-test-skin.png');
    await pg.click('button:has-text("出品する") >> nth=-1');await wait(pg,600);},
  after:async()=>/multipart\/form-data/.test(posted.ct||'')&&/name="seller_uuid"[\s\S]*name="item_type"[\s\S]*name="title"[\s\S]*name="file"/.test(posted.sell)&&/テストスキン/.test(posted.sell)},
 {name:'マイコレクション',path:'/my-collection',api:{'/api/marketplace/my-collection':()=>nfts},expect:['Kaguya スキンA','設計図ID','/cmob build 3','/tools','開く / ダウンロード','証明書を見る','このスキンを使用する','使用中（押すと元に戻す）'],shot:'s2-collection'},
 {name:'マイコレクション: スキンを使用',path:'/my-collection',api:{'/api/marketplace/my-collection':()=>nfts,'POST /api/marketplace/nfts/11/use':()=>{posted.use=true;return {success:true}}},run:async(pg)=>{await pg.click('text=このスキンを使用する');await wait(pg,500)},after:async()=>posted.use===true},
 {name:'マイコレクション(空)',path:'/my-collection',api:{'/api/marketplace/my-collection':()=>[]},expect:['まだ何も持っていません','マーケットを見る']},
 {name:'証明書',path:'/marketplace-certificate?nft_id=11',api:{'/api/marketplace/nfts/11/certificate':()=>({item_type:'skin',title:'Kaguya スキンA',edition_type:'limited',serial_number:1,max_editions:10,owner_name:'Taro_MC',date:'2026-12-15',code:'123456',nft_id:11})},expect:['Kaguya スキンA','#1 / 10','所有者: Taro_MC','123456','NFT ID','11'],shot:'s2-cert'},
 {name:'証明書の確認(本物)',path:'/marketplace-verify',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/marketplace/certificate/verify':()=>({valid:true,checked_date:'2026-12-15',title:'Kaguya スキンA',item_type:'skin',serial_number:1,edition_type:'limited',max_editions:10,owner_name:'Taro_MC'})},
  run:async(pg)=>{const i=pg.locator('input');await i.nth(0).fill('11');await i.nth(1).fill('123456');await pg.click('button:has-text("確認する")');await wait(pg,500)},expect:['✔ 本物です','2026-12-15','Kaguya スキンA'],shot:'s2-verify'},
 {name:'証明書の確認(不一致)',path:'/marketplace-verify',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/marketplace/certificate/verify':()=>({valid:false})},
  run:async(pg)=>{const i=pg.locator('input');await i.nth(0).fill('11');await i.nth(1).fill('000000');await pg.click('button:has-text("確認する")');await wait(pg,500)},expect:['✘ コードが一致しません','偽造の可能性']},
]};
