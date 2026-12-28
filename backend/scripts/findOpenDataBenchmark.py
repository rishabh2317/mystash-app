"""Offline Find evaluation only. Run in a scratch directory. No account or API key."""
import argparse
import json
import time
import urllib.error
import urllib.parse
import urllib.request

def icecat():
    for brand, model in [
        ("Sony", "WF-C710N"), ("OnePlus", "Buds 4"), ("Realme", "Buds Air 8 Pro"),
        ("Google", "Pixel Buds 2a"), ("Samsung", "Galaxy Buds3 FE"), ("OnePlus", "Buds Pro 3")
    ]:
        query = urllib.parse.urlencode(dict(lang="en", Brand=brand, ProductCode=model))
        start = time.monotonic()
        try:
            with urllib.request.urlopen("https://live.icecat.biz/api/?" + query, timeout=12) as res:
                status, body = res.status, res.read(1024)
        except urllib.error.HTTPError as e:
            status, body = e.code, e.read(1024)
        except OSError:
            status, body = "transport_error", b""
        print(brand, model, status, round((time.monotonic()-start)*1000), "ms",
              "username required" if b"username" in body.lower() else "inspect response")

def overture(download):
    import duckdb
    c = duckdb.connect()
    if download:
        c.execute("""load httpfs; set s3_region='us-west-2';set threads=4;set memory_limit='640MB';
            set preserve_insertion_order=false;set enable_progress_bar=false;""")
        start = time.monotonic()
        c.execute("""copy (select id,names.primary as name,bbox.xmin as lon,bbox.ymin as lat,
            confidence,operating_status,addresses[1].locality as city,addresses[1].freeform as address,
            websites[1] as website, phones[1] is not null as has_phone, sources[1].dataset as source
            from read_parquet('s3://overturemaps-us-west-2/release/2026-12-16.0/theme=places/type=place/*')
            where bbox.xmin between 77.44 and 77.76 and bbox.ymin between 12.82 and 13.12)
            to 'blr.parquet' (format parquet)""")
        print('elapsed',time.monotonic()-start)
    print(c.sql("select count(*), count(website), count(address) from 'blr.parquet'").fetchone())
    for prefix in ["beige","tropika","gnome","circa 11","kuchina","sita 11","j sans","malah kitchen","dalian dalah"]:
        start = time.monotonic()
        hits = c.execute("""select lower(name), count(*) from 'blr.parquet'
            where starts_with(regexp_replace(lower(name),'[^a-z0-9]+',' ','g') || ' ', ?)
            group by 1 order by 1""",[prefix+" "]).fetchall()
        print(prefix, json.dumps(hits), round((time.monotonic()-start)*1000), "ms")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("test",choices=["icecat","overture","download"])
    mode = parser.parse_args().test
    if mode == "icecat":
        icecat()
    else:
        overture(mode=="download")
