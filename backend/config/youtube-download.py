"""Run the installed yt-dlp CLI and expose only Retry-After on HTTP 429."""
import sys
import yt_dlp
from yt_dlp.networking.exceptions import HTTPError

open_url = yt_dlp.YoutubeDL.urlopen

def download_request(self, request):
    try:
        return open_url(self, request)
    except HTTPError as error:
        if error.status == 429:
            value = error.response.headers.get("Retry-After", "")
            print("MYSTASH_YOUTUBE_429 " + str(value).split("\n")[0][:96], file=sys.stderr, flush=True)
            raise SystemExit(75)
        raise

yt_dlp.YoutubeDL.urlopen = download_request
yt_dlp.main()
