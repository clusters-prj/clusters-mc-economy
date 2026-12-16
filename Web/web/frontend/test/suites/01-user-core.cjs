module.exports={api:{},tests:[
 {name:'フッター: 設定したコミュニティサイトとDiscordのリンクが出る',path:'/main',expect:['コミュニティ','Discord'],after:async pg=>(await pg.locator('footer a:has-text("Discord")').getAttribute('href'))==='https://discord.example.com/invite/test'&&(await pg.locator('footer a:has-text("コミュニティ")').getAttribute('href'))==='https://example.com'},
 {name:'フッター: 未設定ならリンクを出さない',path:'/main',api:{'/api/site-config':()=>({currencyName:'円',communityUrl:'',communityName:'コミュニティサイト',discordUrl:''})},expect:['現在の総残高'],absent:['Discord','コミュニティサイト']},
 {name:'メイン(ログイン済み)',path:'/main',expect:['現在の総残高','1,110,900','お金を送る','Taro_MC 他1件','管理','履歴','マーケット'],shot:'s1-main',run:async pg=>{}},
 {name:'/ もメイン',path:'/',expect:['現在の総残高']},
 {name:'未ログインは /login へ',path:'/main',api:{'/api/user/me':()=>({__status:401,body:{error:'x'}})},expect:['ログイン','新規登録'],after:async pg=>new URL(pg.url()).pathname==='/login'},
 {name:'ログイン画面→新規登録→忘れた',path:'/login',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['再設定メールを送る'],shot:'s1-login',run:async pg=>{await pg.click('text=新規登録');await pg.waitForTimeout(200);await pg.click('text=ログインに戻る');await pg.click('text=パスワードをお忘れですか？');await pg.waitForTimeout(200);}, after:async pg=>(await pg.evaluate(()=>document.body.innerText)).includes('再設定メールを送る')},
 {name:'認証エラー表示',path:'/login?verify_error_code=TOKEN_EXPIRED_OR_USED',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['メール認証に失敗しました','有効期限が切れている']},
 {name:'パスワード再設定(トークンなし)',path:'/reset-password',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['リンクが無効です','不正です']},
 {name:'パスワード再設定フォーム',path:'/reset-password?token=abc',api:{'/api/user/me':()=>({__status:401,body:{}})},expect:['新しいパスワードを設定','パスワードを更新する']},
 {name:'履歴',path:'/history',expect:['履歴','Player0','個人送金','さらに読み込む','入金'],shot:'s1-history',run:async pg=>{await pg.click('text=Player1');await pg.waitForTimeout(300);},after:async pg=>(await pg.evaluate(()=>document.body.innerText)).includes('取引の詳細')},
 {name:'設定',path:'/settings',api:{'/api/corporate-accounts/c1/api-keys':()=>[{id:1,key_name:'Web発行',key_hint:'ab12'}]},expect:['Minecraft連携ステータス','Java版','統合版','法人口座','株式会社サンプル','corp_sample','APIキー'],shot:'s1-settings'},
 {name:'存在しないURL',path:'/nope',expect:['ページが見つかりません']},
]};
