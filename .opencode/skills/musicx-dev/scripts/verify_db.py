"""Local health inspection of the downloaded live DB (runtime/musicx-live/music.db)."""

import sqlite3
import sys

from skill_env import LOCAL_DB


def latin1_run(s: str) -> bool:
    if not s:
        return False
    run = 0
    for ch in s:
        o = ord(ch)
        if o > 0xFF:
            run = 0
            continue
        if o >= 0x80:
            run += 1
            if run >= 2:
                return True
        else:
            run = 0
    return False


def main() -> None:
    if not LOCAL_DB.exists():
        raise SystemExit(f"missing {LOCAL_DB}; run pull_db.py first")
    con = sqlite3.connect(LOCAL_DB)
    cur = con.cursor()
    print("migrations", cur.execute("select version from schema_migrations order by version").fetchall())
    print("probe_versions", cur.execute("select probe_version, count(*) from tracks group by probe_version").fetchall())
    print("tracks", cur.execute("select count(*) from tracks where missing=0").fetchone()[0])
    suspicious = []
    for tid, title, artist, lyrics in cur.execute("select id, title, artist_display, lyrics from tracks where missing=0"):
        if any(latin1_run(x) for x in (title, artist, lyrics or "")):
            suspicious.append((tid, title, artist, bool(lyrics)))
    print("suspicious_tracks", len(suspicious))
    for item in suspicious[:20]:
        print(" ", item)
    bad_albums = [(aid, title, artist) for aid, title, artist in cur.execute("select id, title, album_artist from albums") if any(latin1_run(x) for x in (title, artist))]
    print("suspicious_albums", len(bad_albums))
    for item in bad_albums[:20]:
        print(" ", item)
    print(
        "orphans",
        cur.execute(
            "select (select count(*) from albums al where not exists (select 1 from tracks t where t.album_id=al.id)),"
            " (select count(*) from artists a where not exists (select 1 from track_artists ta where ta.artist_id=a.id))"
        ).fetchone(),
    )
    print("lyrics_count", cur.execute("select count(*) from tracks where missing=0 and trim(lyrics)!=''").fetchone()[0])
    print("users", cur.execute("select username, role, length(avatar) from users order by created_at").fetchall())
    print("libraries", cur.execute("select name, grant_all_users, scan_frequency from libraries order by created_at").fetchall())
    print("playlists", cur.execute("select p.name, count(pt.track_id) from playlists p left join playlist_tracks pt on pt.playlist_id=p.id group by p.id order by p.updated_at desc").fetchall())
    con.close()


if __name__ == "__main__":
    sys.exit(main())
