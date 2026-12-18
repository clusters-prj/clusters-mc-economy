-- fje-to-mce.sql を元に戻す(mce_* → fje_*)。移行に失敗した・旧版に戻したいときに使う。
--   使い方: mariadb -u <ユーザー> -p <データベース名> < 移行/mce-to-fje.sql
--   ★ 新しい Web とプラグインを止めてから実行する。新しい版で書き込まれたデータも、そのまま旧の名前になる。
--   mce_settings / web_user_identities は、新しい版だけが使うので、そのまま残る(旧版は読まない)。

RENAME TABLE IF EXISTS
    mce_balances             TO fje_balances,
    mce_shops                TO fje_shops,
    mce_transactions         TO fje_transactions,
    mce_government_ledger    TO fje_government_ledger,
    mce_login_bonuses        TO fje_login_bonuses,
    mce_arena_events         TO fje_arena_events,
    mce_arena_participants   TO fje_arena_participants,
    mce_arena_bets           TO fje_arena_bets,
    mce_build_rewards        TO fje_build_rewards,
    mce_build_queries        TO fje_build_queries,
    mce_build_query_results  TO fje_build_query_results,
    mce_active_skins         TO fje_active_skins,
    mce_tool_catalog         TO fje_tool_catalog,
    mce_api_keys             TO fje_api_keys;

SELECT table_name AS '旧テーブル' FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'fje\_%' ORDER BY table_name;
