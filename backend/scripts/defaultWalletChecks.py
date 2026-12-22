"""Exercise signup and backfill against the actual wallet functions in the disposable cluster."""
from uuid import uuid4


def check_default_wallets(sql, migrations, user):
    existing, signup, deleted, pending = [str(uuid4()) for _ in range(4)]
    sql(f"""
      alter table auth.users add column deleted_at timestamptz;
      create table public.users(id uuid, account_status text, deleted_at timestamptz);
      create table public.account_deletion_requests(user_id uuid);
      insert into auth.users(id) values ('{existing}'), ('{deleted}'), ('{pending}');
      insert into public.users values ('{deleted}','DELETED',now());
      insert into public.account_deletion_requests values ('{pending}');
    """)
    before = sql(f"select row_to_json(w) from token_wallets w where user_id='{user}'")
    migration = (migrations/'20261222000000_default_token_enrollment.sql').read_text()
    sql(migration)
    sql(f"insert into auth.users(id) values ('{signup}')")
    sql(migration)
    assert before == sql(f"select row_to_json(w) from token_wallets w where user_id='{user}'")
    assert sql(f"select count(*) from token_wallets where user_id in ('{deleted}','{pending}')") == '0'
    assert sql("select has_function_privilege('authenticated','mystash_enroll_new_wallet()','execute')") == 'f'
    for account in (existing, signup):
        assert sql(f"""select count(*) from token_wallets w join token_policies p on w.policy=p.version
            where user_id='{account}' and mode='enforce' and policy=1 and daily=p.allowance and extra=0""") == '1'
        assert sql(f"select count(*) from token_entries where user_id='{account}' and reason='initial_allowance'") == '1'
    print('PASS token rollout, new signups, deletion exclusions, rerun and balance preservation')
