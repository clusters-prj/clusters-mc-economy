let bad; // ナビがはみ出した画面幅
let pw; // 退会のときに送られたパスワード
module.exports={api:{},narrow:true,tests:[
 {name:'フッター: 設定したコミュニティサイトとDiscordのリンクが出る',path:'/main',expect:['コミュニティ','Discord'],after:async pg=>(await pg.locator('footer a:has-text("Discord")').getAttribute('href'))==='https://discord.example.com/invite/test'&&(await pg.locator('footer a:has-text("コミュニティ")').getAttribute('href'))==='https://example.com'},
 {name:'フッター: 未設定ならリンクを出さない',path:'/main',api:{'/api/site-config':()=>({currencyName:'円',communityUrl:'',communityName:'コミュニティサイト',discordUrl:''})},expect:['現在の総残高'],absent:['Discord','コミュニティサイト']},
 {name:'メイン(ログイン済み)',path:'/main',expect:['現在の総残高','1,110,900','お金を送る','Taro_MC 他1件','管理','履歴','マーケット'],shot:'s1-main',run:async pg=>{}},
 {name:'/ もメイン',path:'/',expect:['現在の総残高']},
 {name:'未ログインは /login へ',path:'/main',api:{'/api/user/me':()=>({__status:401,body:{error:'x'}})},expect:['ログイン','新規登録'],after:async pg=>new URL(pg.url()).pathname==='/login'},
 {name:'ログイン画面→新規登録→忘れた',path:'/login',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['再設定メールを送る'],shot:'s1-login',run:async pg=>{await pg.click('text=新規登録');await pg.waitForTimeout(200);await pg.click('text=ログインに戻る');await pg.click('text=パスワードをお忘れですか？');await pg.waitForTimeout(200);}, after:async pg=>(await pg.evaluate(()=>document.body.innerText)).includes('再設定メールを送る')},
 {name:'認証エラー表示',path:'/login?verify_error_code=TOKEN_EXPIRED_OR_USED',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['メール認証に失敗しました','有効期限が切れている']},
 {name:'ログイン: Google/Discord のボタン(設定されているものだけ)',path:'/login',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/auth/providers':()=>({providers:[{id:'google',label:'Google'},{id:'discord',label:'Discord'}],mail:true})},expect:['Google で続ける','Discord で続ける'],after:async pg=>(await pg.locator('a:has-text("Discord で続ける")').getAttribute('href'))==='/api/auth/oauth/discord/start'},
 {name:'ログイン: 未設定ならボタンを出さない',path:'/login',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/auth/providers':()=>({providers:[],mail:true})},expect:['ログイン'],absent:['で続ける']},
 {name:'ログイン: 外部ログインの失敗理由を表示',path:'/login?oauth_error=unverified',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['ログインに失敗しました','確認済みではありません']},
 {name:'新規登録: メール未設定なら案内を出す',path:'/login',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/auth/providers':()=>({providers:[{id:'google',label:'Google'}],mail:false})},run:async pg=>{await pg.click('text=新規登録');await pg.waitForTimeout(200);},expect:['メール送信が設定されていない','Google / Discord で続ける']},
 {name:'ログイン: 開いているURLが設定URLと違うときは、案内を出してボタンを隠す',path:'/login',api:{'/api/user/me':()=>({__status:401,body:{}}),'/api/auth/providers':()=>({providers:[{id:'google',label:'Google'}],mail:true,baseUrl:'https://pay.example.com'})},expect:['では、Google / Discord でログインできません','https://pay.example.com'],absent:['Google で続ける'],after:async pg=>(await pg.locator('[data-testid=base-url-link]').getAttribute('href'))==='https://pay.example.com/login'},
 {name:'メイン(未連携): 連携コードの入力欄とボタンが画面内に収まる',path:'/main',api:{'/api/user/me':()=>({id:9,email:'new@example.com',is_admin:false,accounts:[],corporate_accounts:[]})},expect:['マイクラアカウントが連携されていません','連携する'],shot:'s1-main-unlinked',run:async pg=>{await pg.evaluate(()=>window.scrollTo(0,400));await pg.waitForTimeout(300);}},
 {name:'テスト連携(管理者・有効時): 発行するとコードが入力欄に入る',path:'/main',api:{'/api/user/me':()=>({id:9,email:'a@example.com',is_admin:true,test_link:true,accounts:[],corporate_accounts:[]}),'POST /api/admin/test-link':()=>({success:true,code:'123456',uuid:'u',player_name:'TestJe_ab12',type:'Java',balance:'10000',expires_in_minutes:10})},expect:['テスト連携(開発用・管理者のみ)','Java 版で発行','統合版で発行'],run:async pg=>{await pg.click('text=Java 版で発行');await pg.waitForTimeout(400);},after:async pg=>(await pg.evaluate(()=>document.body.innerText)).includes('TestJe_ab12')},
 {name:'テスト連携: 無効なら出ない',path:'/main',api:{'/api/user/me':()=>({id:9,email:'a@example.com',is_admin:true,accounts:[],corporate_accounts:[]})},expect:['連携する'],absent:['テスト連携']},
 {name:'画面移動: ヘッダーとナビは作り直さず使い回す(高さも変わらない)',path:'/main',run:async pg=>{
   await pg.evaluate(()=>{document.querySelector('header').dataset.mark='x';document.querySelector('nav').dataset.mark='y';});
   pg._h0=await pg.evaluate(()=>document.querySelector('header').getBoundingClientRect().height);
   await pg.click('nav >> text=履歴');await pg.waitForTimeout(700);
   pg._same=await pg.evaluate(()=>document.querySelector('header')?.dataset.mark==='x'&&document.querySelector('nav')?.dataset.mark==='y');
   pg._h1=await pg.evaluate(()=>document.querySelector('header').getBoundingClientRect().height);
   await pg.click('text=設定');await pg.waitForTimeout(700); // 戻るボタンのある画面
   pg._h2=await pg.evaluate(()=>document.querySelector('header').getBoundingClientRect().height);
 },expect:['設定'],after:async pg=>pg._same===true&&pg._h0===pg._h1&&pg._h1===pg._h2&&new URL(pg.url()).pathname==='/settings'},
 {name:'ログイン前: 確認が終わるまで、ホームの枠(ヘッダー・ナビ)を見せない',path:'/login',api:{'/api/user/me':()=>({__status:401,body:{}})},run:async(pg,{base})=>{
   await pg.route('**/api/user/me',async r=>{await new Promise(x=>setTimeout(x,2500));await r.fulfill({status:401,json:{}});});
   await pg.goto(base+'/main',{waitUntil:'domcontentloaded'});await pg.waitForTimeout(900);
   pg._snap=await pg.evaluate(()=>document.body.innerText);
   pg._hasHeader=await pg.evaluate(()=>!!document.querySelector('header')||!!document.querySelector('nav'));
   await pg.waitForTimeout(2600);
 },after:async pg=>pg._snap.includes('読み込み中')&&!/ホーム|履歴|お金を送る|設定|管理/.test(pg._snap)&&pg._hasHeader===false&&new URL(pg.url()).pathname==='/login'},
 {name:'画面移動の動き: タブどうしは左右・戻るは逆向き(View Transitions)。ヘッダー・ナビは名前つきで残る',path:'/main',run:async pg=>{
   await pg.evaluate(()=>{window.__vt=[];const orig=document.startViewTransition.bind(document);
     document.startViewTransition=(cb)=>{const vt=orig(cb);const dir=document.documentElement.dataset.navDir;
       vt.ready.then(()=>{const cs=(p)=>getComputedStyle(document.documentElement,p).animationName;window.__vt.push({dir,new:cs('::view-transition-new(page)'),old:cs('::view-transition-old(page)')});}).catch(()=>{});return vt;};});
   await pg.click('nav >> text=履歴');await pg.waitForFunction(()=>window.__vt.length>=1,null,{timeout:8000}).catch(()=>{});await pg.waitForTimeout(500);
   await pg.goBack();await pg.waitForFunction(()=>window.__vt.length>=2,null,{timeout:8000}).catch(()=>{});await pg.waitForTimeout(500);
   pg._r=await pg.evaluate(()=>({vt:window.__vt,header:getComputedStyle(document.querySelector('header')).viewTransitionName,nav:getComputedStyle(document.querySelector('nav')).viewTransitionName,page:getComputedStyle(document.querySelector('main')).viewTransitionName,on:document.documentElement.dataset.vt}));
 },expect:['現在の総残高'],after:async pg=>{const r=pg._r;const f=(d)=>r.vt.find((x)=>x.dir===d)||{};
   return r.on==='1'&&f('tab-next').new==='vt-in-from-right'&&f('tab-next').old==='vt-out-left'&&f('back').new==='vt-in-from-left'&&f('back').old==='vt-out-right'
     &&r.header==='chrome-header'&&r.nav==='chrome-nav'&&r.page==='page'&&new URL(pg.url()).pathname==='/main';}},
 {name:'連携の案内: 設定した連携コマンドを表示する',path:'/main',api:{'/api/user/me':()=>({id:9,email:'new@example.com',is_admin:false,accounts:[],corporate_accounts:[]}),'/api/site-config':()=>({currencyName:'円',communityUrl:'',communityName:'',discordUrl:'',linkCommand:'/money link'})},expect:['/money link'],absent:['/mce link']},
 {name:'パスワード再設定(トークンなし)',path:'/reset-password',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['リンクが無効です','不正です']},
 {name:'パスワード再設定フォーム',path:'/reset-password?token=abc',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['新しいパスワードを設定','パスワードを更新する']},
 {name:'履歴',path:'/history',expect:['履歴','Player0','個人送金','さらに読み込む','入金'],shot:'s1-history',run:async pg=>{await pg.click('text=Player1');await pg.waitForTimeout(300);},after:async pg=>(await pg.evaluate(()=>document.body.innerText)).includes('取引の詳細')},
 {name:'設定',path:'/settings',api:{'/api/corporate-accounts/c1/api-keys':()=>[{id:1,key_name:'Web発行',key_hint:'ab12'}]},expect:['Minecraft連携ステータス','Java版','統合版','法人口座','株式会社サンプル','corp_sample','APIキー'],shot:'s1-settings'},
{name:'設定: 連携を解除する',path:'/settings',api:{'DELETE /api/auth/link/u1':()=>({success:true})},run:async pg=>{
   await pg.click('button:has-text("連携を解除") >> nth=0');await pg.waitForTimeout(400);await pg.click('button:has-text("解除する")');await pg.waitForTimeout(600);
 },after:async(pg,{calls})=>calls.includes('DELETE /api/auth/link/u1')},
 {name:'設定: 退会(パスワードで確認)',path:'/settings',api:{'/api/auth/delete-account':({req})=>{pw=req.postDataJSON().password;return{success:true};}},run:async pg=>{
   await pg.click('button:has-text("退会の手続きへ")');await pg.waitForTimeout(400);await pg.fill('input[type=password]','secret-pw');
   await pg.click('button:text-is("退会する")');await pg.waitForTimeout(500);await pg.click('button:text-is("退会する") >> nth=-1');await pg.waitForTimeout(700);
 },expect:['退会しました'],after:async(pg,{calls})=>calls.includes('POST /api/auth/delete-account')&&pw==='secret-pw',shot:'s2-delete'},
 {name:'設定: 外部ログインで本人確認して戻ると、パスワード欄なしで退会できる',path:'/settings?reauth=ok',expect:['本人確認ができました','退会する'],absent:['退会の手続きへ'],
  after:async pg=>(await pg.locator('input[type=password]').count())===0&&new URL(pg.url()).search===''&&(await pg.locator('button:text-is("退会する")').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;})),shot:'s3-reauth'},
 {name:'下のナビ: どのスマホ幅でも、項目が枠からはみ出さない',path:'/main',run:async pg=>{
   const vp=pg.viewportSize();bad=[];
   for(const w of [320,344,360,375,390,393,402,412,421,430]){await pg.setViewportSize({width:w,height:800});await pg.waitForTimeout(120);
     const over=await pg.evaluate(()=>{const f=document.querySelector('nav.vt-nav').firstElementChild.getBoundingClientRect();return [...document.querySelectorAll('nav.vt-nav button, nav.vt-nav [role=radio]')].some(e=>{const r=e.getBoundingClientRect();return r.left<f.left+4||r.right>f.right-4;});});
     if(over)bad.push(w);}
   await pg.setViewportSize(vp);
 },after:async()=>{if(bad.length)console.log('  はみ出した幅: '+bad);return bad.length===0;}},
 {name:'存在しないURL',path:'/nope',expect:['ページが見つかりません']},
]};
