-- 旧(fje_*)から新(mce_*)へ、テーブル名を付け替える。中身(データ・構造)は変わらない。
--   使い方: mariadb -u <ユーザー> -p <データベース名> < 移行/fje-to-mce.sql
--   ★ 必ず先にバックアップ(mysqldump)を取る。手順は 移行/README.md
--   ★ 旧の Web(fjew/fjeapi)と旧プラグイン(FJEconomy)を止めてから実行する
--
-- RENAME TABLE は1つの文で、全部まとめて(途中までは変わらず)行われる。
-- すでに mce_* のテーブルがある(新しい Web を先に起動した等)と、エラーになって何も変わらない。
-- その場合は、mce_* が空であることを確かめて DROP してから、もう一度実行する。
-- IF EXISTS: 存在しない旧テーブル(古い版でまだ作られていないもの)は、飛ばす。
--
-- 付け替えないもの: link_codes / web_users / account_links / corporate_accounts / marketplace_* /
--   email_verifications / password_resets / cm_pet_* (名前が同じ。そのまま使う)
-- 新しく作られるもの(新しい Web の起動時に自動): mce_settings / web_user_identities

RENAME TABLE IF EXISTS
    fje_balances             TO mce_balances,
    fje_shops                TO mce_shops,
    fje_transactions         TO mce_transactions,
    fje_government_ledger    TO mce_government_ledger,
    fje_login_bonuses        TO mce_login_bonuses,
    fje_arena_events         TO mce_arena_events,
    fje_arena_participants   TO mce_arena_participants,
    fje_arena_bets           TO mce_arena_bets,
    fje_build_rewards        TO mce_build_rewards,
    fje_build_queries        TO mce_build_queries,
    fje_build_query_results  TO mce_build_query_results,
    fje_active_skins         TO mce_active_skins,
    fje_tool_catalog         TO mce_tool_catalog,
    fje_api_keys             TO mce_api_keys;

-- 確認: 旧の名前が残っていない(0行)、新の名前が並んでいる
SELECT table_name AS 'まだ残っている旧テーブル(0行が正常)' FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'fje\_%';
SELECT table_name AS '新テーブル' FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'mce\_%' ORDER BY table_name;
