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
