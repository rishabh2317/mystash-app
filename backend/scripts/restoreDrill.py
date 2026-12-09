"""Restore the disposable fixture archive into a second, socket-only PostgreSQL cluster."""
import pathlib
import shutil
import subprocess
import tempfile
import time


def verify_restore(source_socket, source_port, tables, checks):
    def pg(name):
        return shutil.which(name + '-17') or name

    def query(connection, statement):
        return subprocess.check_output([pg('psql'), *connection, '-XAtq', '-v', 'ON_ERROR_STOP=1'],
                                       input=statement, text=True).strip()

    def snapshot(connection):
        # Tables and SQL come exclusively from the two source-controlled fixture scripts.
        digests = {}
        for table in tables:
            digests[table] = query(connection, f"""
                SELECT count(*),md5(coalesce(string_agg(row_digest,'' ORDER BY row_digest),''))
                FROM (SELECT md5(to_jsonb(t)::text) row_digest FROM public.{table} t) d
            """)
        return digests, [query(connection, statement) for statement in checks]

    source = ['-h', str(source_socket), '-p', str(source_port), '-U', 'postgres', '-d', 'postgres']
    expected = snapshot(source)
    with tempfile.TemporaryDirectory(prefix='mystash-restore-', dir='/tmp') as tmp:
        archive = pathlib.Path(tmp) / 'fixture.dump'
        subprocess.run([pg('pg_dump'), *source, '-Fc', '-f', str(archive)], check=True)
        control = [pg('pg_ctl'), '-D', tmp + '/data']
        subprocess.run([pg('initdb'), '-D', tmp + '/data', '-U', 'postgres', '-A', 'trust'],
                       check=True, stdout=subprocess.DEVNULL)
        destination = ['-h', tmp, '-p', '55437', '-U', 'postgres', '-d', 'postgres']
        subprocess.run(control + ['-o', f"-p 55437 -k {tmp} -c listen_addresses=''", '-l', tmp + '/log',
                                  '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
        try:
            query(destination, 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
            started = time.monotonic()
            subprocess.run([pg('pg_restore'), *destination, '--exit-on-error', '--single-transaction', str(archive)],
                           check=True)
            actual = snapshot(destination)
            if actual != expected:
                raise AssertionError('Restored rows, grants or application checks differ')
            print(f'PASS restored {", ".join(tables)} into independent PostgreSQL; '
                  f'{archive.stat().st_size} archive bytes; restore and verification {time.monotonic()-started:.2f}s')
        finally:
            subprocess.run(control + ['-w', 'stop', '-m', 'immediate'], check=True, stdout=subprocess.DEVNULL)


def verify_failover(source_socket, source_port, source_control, mutation, snapshot, replay=None):
    """Promote a local physical standby only after the old fixture writer is stopped."""
    # The standby must use the primary's major server version. The fixture
    # suites may use different installed PostgreSQL versions on the same host.
    binary_dir = pathlib.Path(shutil.which(source_control[0])).resolve().parent
    def pg(name):
        return str(binary_dir / name)

    def query(connection, statement):
        return subprocess.check_output([pg('psql'), *connection, '-XAtq', '-d', 'postgres',
                                        '-v', 'ON_ERROR_STOP=1'], input=statement, text=True).strip()

    source = ['-h', str(source_socket), '-p', str(source_port), '-U', 'postgres']
    with tempfile.TemporaryDirectory(prefix='mystash-standby-', dir='/tmp') as tmp:
        control = [pg('pg_ctl'), '-D', tmp + '/data']
        target = ['-h', tmp, '-p', '55438', '-U', 'postgres']
        subprocess.run([pg('pg_basebackup'), *source, '-D', tmp + '/data', '-R', '-X', 'stream',
                        '--checkpoint=fast'], check=True)
        subprocess.run(control + ['-o', f"-p 55438 -k {tmp} -c listen_addresses=''", '-l', tmp + '/log',
                                  '-w', 'start'], stdout=subprocess.DEVNULL, check=True)
        try:
            if query(target, 'SELECT pg_is_in_recovery()') != 't':
                raise AssertionError('Expected a read-only standby')
            previous = query(source, snapshot)
            query(source, mutation)
            expected = query(source, snapshot)
            if expected == previous:
                raise AssertionError('Synthetic post-backup mutation had no observable effect')
            committed = query(source, 'SELECT pg_current_wal_flush_lsn()')
            deadline = time.monotonic() + 20
            while query(target, f"SELECT pg_last_wal_replay_lsn()>='{committed}'::pg_lsn") != 't':
                if time.monotonic() >= deadline:
                    raise TimeoutError('Standby did not replay the committed change')
                time.sleep(.05)
            if query(target, snapshot) != expected:
                raise AssertionError('Standby lost a committed change')
            started = time.monotonic()
            subprocess.run(source_control + ['-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
            stopped = subprocess.run(source_control + ['status'], stdout=subprocess.DEVNULL)
            if stopped.returncode != 3:
                raise AssertionError('Previous fixture writer is not fenced')
            subprocess.run(control + ['-w', 'promote'], check=True, stdout=subprocess.DEVNULL)
            if query(target, 'SELECT pg_is_in_recovery()') != 'f' or query(target, snapshot) != expected:
                raise AssertionError('Promoted writer does not reflect committed state')
            if replay:
                query(target, replay)
                if query(target, snapshot) != expected:
                    raise AssertionError('Retry on promoted writer duplicated the operation')
            print(f'PASS physical standby replayed post-backup mutation, old writer stopped before promotion; '
                  f'local switchover and verification {time.monotonic()-started:.2f}s')
        finally:
            subprocess.run(control + ['-m', 'immediate', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
