"""Copernicus Sentinel-2: where Punjab's land shows a burn scar each season, and in which week it first appeared.

An experimental estimate, not an official figure. For each season (15 September to 30 November) the Process API of the
Copernicus Data Space Ecosystem (CDSE) runs one evalscript over every clear Sentinel-2 L2A observation: observations are
grouped into weeks, a weekly median of each band is taken, and a pixel counts as burnt from the first week with
BAIS2 > 0.90 and NBR < 0.20 (Naeher and Ziulu 2025, using the BAIS2 index of Filipponi 2018). Clouds, cloud shadow,
water and snow are masked with the scene classification (SCL). Each season becomes one image of Punjab, sampled every
0.0025 degrees (about 250 m), with one value per pixel:

    0      no clear view in the season, or outside Punjab
    1      seen, no burn scar
    2 + k  first burn scar in week k of the season (week 0 starts on 15 September)

Shares by district and by week are computed from that image here, so the page's map, figures and sentences rest on the
same pixels. The image is requested in 16 tiles, paced to stay below the free tier's 300 processing units a minute.
Needs CDSE_CLIENT_ID and CDSE_CLIENT_SECRET (an OAuth client from the CDSE Sentinel Hub dashboard).
"""
import collections
import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
import time
import urllib.error
import urllib.parse
import urllib.request

from . import config

VERSION = 2

EVALSCRIPT = """//VERSION=3
function setup() {
  return {
    input: [{ bands: ["B04", "B06", "B07", "B08", "B8A", "B12", "SCL", "dataMask"] }],
    output: { id: "default", bands: 1, sampleType: "UINT8" },
    mosaicking: "ORBIT"
  };
}
var VALID = [2, 4, 5, 7];
var START = __START__;
var LAST_WEEK = __LAST_WEEK__;
var BANDS = ["B04", "B06", "B07", "B08", "B8A", "B12"];
function median(a) {
  a.sort(function (x, y) { return x - y; });
  var n = a.length;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}
function evaluatePixel(samples, scenes) {
  var weeks = {}, seen = false;
  for (var i = 0; i < samples.length; i++) {
    var s = samples[i];
    if (!s.dataMask || VALID.indexOf(s.SCL) < 0 || !(s.B04 > 0)) continue;
    var w = Math.floor((Date.parse(scenes.orbits[i].dateFrom) - START) / 604800000);
    if (w < 0 || w > LAST_WEEK) continue;
    (weeks[w] = weeks[w] || []).push(s);
    seen = true;
  }
  if (!seen) return [0];
  var keys = Object.keys(weeks).map(Number).sort(function (a, b) { return a - b; });
  for (var k = 0; k < keys.length; k++) {
    var list = weeks[keys[k]], b = {};
    for (var j = 0; j < BANDS.length; j++) {
      var band = BANDS[j];
      b[band] = median(list.map(function (x) { return x[band]; }));
    }
    var bais2 = (1 - Math.sqrt(b.B06 * b.B07 * b.B8A / b.B04)) * ((b.B12 - b.B8A) / Math.sqrt(b.B12 + b.B8A) + 1);
    var nbr = (b.B08 - b.B12) / (b.B08 + b.B12);
    if (bais2 > __BAIS2__ && nbr < __NBR__) return [2 + keys[k]];
  }
  return [1];
}
"""


class QuotaError(RuntimeError):
    """The account's monthly allowance is used up: stop, and carry on next month."""


def method_key():
    """Short hash of everything that defines the method: a change means every season is computed again."""
    raw = json.dumps([VERSION, config.PUNJAB_BBOX, config.S2_RES_DEG, config.S2_TILES, config.S2_BAIS2_MIN,
                      config.S2_NBR_MAX, config.S2_MAX_CLOUD, EVALSCRIPT])
    return hashlib.sha1(raw.encode()).hexdigest()[:6]


def season_dates(season, today):
    start = dt.date(season, *config.S2_SEASON[0])
    season_end = dt.date(season, *config.S2_SEASON[1])
    return start, min(season_end, today - dt.timedelta(days=1)), season_end


def evalscript(start, end):
    ms = int(dt.datetime(start.year, start.month, start.day, tzinfo=dt.timezone.utc).timestamp() * 1000)
    return (EVALSCRIPT.replace("__START__", str(ms)).replace("__LAST_WEEK__", str((end - start).days // 7))
            .replace("__BAIS2__", f"{config.S2_BAIS2_MIN:.2f}").replace("__NBR__", f"{config.S2_NBR_MAX:.2f}"))


def grid():
    """Width and height of the season image in pixels, and of one tile."""
    w, s, e, n = config.PUNJAB_BBOX
    width, height = round((e - w) / config.S2_RES_DEG), round((n - s) / config.S2_RES_DEG)
    cols, rows = config.S2_TILES
    if width % cols or height % rows:
        raise ValueError("the tiles must divide the image evenly")
    return width, height, width // cols, height // rows


def tiles():
    w, s, e, n = config.PUNJAB_BBOX
    res = config.S2_RES_DEG
    width, height, tw, th = grid()
    out = []
    for y0 in range(0, height, th):
        for x0 in range(0, width, tw):
            out.append({"x": x0, "y": y0, "width": tw, "height": th,
                        "bbox": [round(w + x0 * res, 6), round(n - (y0 + th) * res, 6),
                                 round(w + (x0 + tw) * res, 6), round(n - y0 * res, 6)]})
    return out


def process_request(tile, start, end, script):
    return {
        "input": {
            "bounds": {"bbox": tile["bbox"], "properties": {"crs": "http://www.opengis.net/def/crs/OGC/1.3/CRS84"}},
            "data": [{"type": "sentinel-2-l2a", "dataFilter": {
                "timeRange": {"from": f"{start.isoformat()}T00:00:00Z", "to": f"{end.isoformat()}T23:59:59Z"},
                "maxCloudCoverage": config.S2_MAX_CLOUD}}],
        },
        "output": {"width": tile["width"], "height": tile["height"],
                   "responses": [{"identifier": "default", "format": {"type": "image/png"}}]},
        "evalscript": script,
    }


class Client:
    """Process API requests with one token reused while it is valid, paced below the per-minute limit."""

    def __init__(self, cid, secret, log, opener=None, clock=time.monotonic, sleep=time.sleep):
        self.cid, self.secret, self.log = cid, secret, log
        self.opener = opener or urllib.request.urlopen
        self.clock, self.sleep = clock, sleep
        self.window = collections.deque()          # (time, processing units) of recent requests
        self.spent, self.last_pu = 0.0, 40.0
        self._token, self._expires = None, 0.0

    def token(self):
        if not self._token or self.clock() > self._expires:
            data = urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": self.cid,
                                           "client_secret": self.secret}).encode()
            req = urllib.request.Request(config.CDSE_TOKEN, data=data,
                                         headers={"Content-Type": "application/x-www-form-urlencoded"})
            with self.opener(req, timeout=60) as r:
                js = json.loads(r.read())
            self._token = js["access_token"]
            self._expires = self.clock() + max(60, float(js.get("expires_in", 600)) - 60)
        return self._token

    def pace(self):
        while True:
            now = self.clock()
            while self.window and now - self.window[0][0] >= 60:
                self.window.popleft()
            used = sum(pu for _, pu in self.window)
            if not self.window or used + self.last_pu <= config.S2_PU_PER_MINUTE:
                return
            self.sleep(max(1.0, 60.5 - (now - self.window[0][0])))

    def png(self, body):
        for attempt in range(5):
            self.pace()
            req = urllib.request.Request(config.CDSE_PROCESS, data=json.dumps(body).encode(), headers={
                "Authorization": f"Bearer {self.token()}", "Content-Type": "application/json",
                "Accept": "image/png", "User-Agent": config.USER_AGENT})
            try:
                with self.opener(req, timeout=600) as r:
                    data, headers = r.read(), r.headers
            except urllib.error.HTTPError as e:
                text = e.read().decode("utf-8", "replace")[:400]
                if e.code == 429:
                    wait = float(e.headers.get("Retry-After") or 0) or 60.0
                    self.log(f"    rate limited, waiting {wait:.0f} s")
                    self.sleep(wait)
                    continue
                if e.code == 401 and attempt == 0:
                    self._token = None
                    continue
                if e.code == 403 and "INSUFFICIENT" in text.upper():
                    raise QuotaError(text)
                raise RuntimeError(f"HTTP {e.code}: {text}")
            pu = None
            for k in ("x-processingunits-spent", "X-ProcessingUnits-Spent"):
                if headers.get(k):
                    try:
                        pu = float(headers.get(k))
                    except ValueError:
                        pass
                    break
            pu = pu if pu is not None else self.last_pu
            self.last_pu = max(pu, 1.0)
            self.window.append((self.clock(), pu))
            self.spent += pu
            return data
        raise RuntimeError("still rate limited after five attempts")


def decode(data, width, height, max_value):
    """One tile: a single-band 8-bit PNG of the requested size with values from 0 to max_value."""
    from PIL import Image
    im = Image.open(io.BytesIO(data))
    im.load()
    if im.mode == "LA":
        im = im.getchannel(0)
    if im.mode != "L":
        raise ValueError(f"unexpected image mode {im.mode}")
    if im.size != (width, height):
        raise ValueError(f"tile is {im.size}, expected {(width, height)}")
    hi = im.getextrema()[1]
    if hi > max_value:
        raise ValueError(f"pixel value {hi} beyond the last week of the season")
    return im


def fetch_season(client, start, end, log):
    from PIL import Image
    width, height, _, _ = grid()
    script, last_week = evalscript(start, end), (end - start).days // 7
    img = Image.new("L", (width, height), 0)
    for t in tiles():
        img.paste(decode(client.png(process_request(t, start, end, script)), t["width"], t["height"], 2 + last_week),
                  (t["x"], t["y"]))
    return img


def area_km2(geometry):
    """Area of a lon/lat polygon or multipolygon, from a local equal-area projection (good to well under 1%)."""
    polys = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    lat0 = math.radians(sum(p[1] for poly in polys for p in poly[0]) / max(1, sum(len(poly[0]) for poly in polys)))
    kx, ky = 111.320 * math.cos(lat0), 110.574

    def ring(r):
        return abs(sum((r[i][0] * kx) * (r[i + 1][1] * ky) - (r[i + 1][0] * kx) * (r[i][1] * ky) for i in range(len(r) - 1))) / 2

    return sum(ring(poly[0]) - sum(ring(h) for h in poly[1:]) for poly in polys)


def label_image(features, width, height):
    """District number (1, 2, ...) of every pixel; 0 outside Punjab."""
    from PIL import Image, ImageDraw
    w, _, _, n = config.PUNJAB_BBOX
    res = config.S2_RES_DEG
    lab = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(lab)

    def px(ring):
        return [((p[0] - w) / res, (n - p[1]) / res) for p in ring]

    for i, f in enumerate(features, start=1):
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for poly in polys:
            draw.polygon(px(poly[0]), fill=i)
        for poly in polys:
            for hole in poly[1:]:
                draw.polygon(px(hole), fill=0)
    return lab


def summarise(img, lab, features, start, end, season_end):
    """Shares of land with a burn scar by district and for Punjab, and the share reached by the end of each week."""
    weeks = (end - start).days // 7 + 1
    districts, cum = [], [0.0] * weeks
    tot_area = tot_burnt = 0.0
    tot_px = tot_seen = 0
    for i, f in enumerate(features, start=1):
        name = f["properties"].get("name")
        h = img.histogram(mask=lab.point(lambda v, i=i: 255 if v == i else 0))
        px = sum(h)
        seen = px - h[0]
        if not px or not seen:
            raise ValueError(f"no clear view of {name}")
        if sum(h[2 + weeks:]):
            raise ValueError(f"{name}: burn scar dated after the end of the period")
        burnt = h[2:2 + weeks]
        share, area, run = sum(burnt) / seen, area_km2(f["geometry"]), 0
        for k in range(weeks):
            run += burnt[k]
            cum[k] += run / seen * area
        districts.append({"name": name, "share": round(share, 4), "km2": round(share * area, 1),
                          "area_km2": round(area, 1), "observed": round(seen / px, 3)})
        tot_area += area
        tot_burnt += share * area
        tot_px += px
        tot_seen += seen
    return {"from": start.isoformat(), "to": end.isoformat(), "days": (end - start).days + 1, "final": end >= season_end,
            "observed": round(tot_seen / tot_px, 3), "share": round(tot_burnt / tot_area, 4), "km2": round(tot_burnt),
            "area_km2": round(tot_area), "weekly": [round(v / tot_area, 4) for v in cum], "districts": districts}


def check(rec):
    if rec["observed"] < config.S2_MIN_OBSERVED:
        raise ValueError(f"only {rec['observed']:.0%} of Punjab had a clear view")
    lo, hi = config.S2_SHARE_RANGE
    if rec["share"] > hi or (rec["final"] and rec["share"] < lo):
        raise ValueError(f"implausible share of burnt land: {rec['share']:.1%}")
    w = rec["weekly"]
    if any(b < a - 1e-9 for a, b in zip(w, w[1:])) or abs(w[-1] - rec["share"]) > 0.001:
        raise ValueError("weekly shares do not add up")


def due(rec, today, end, season_end, refresh=False):
    if refresh or not rec or rec.get("key") != method_key():
        return True
    if rec.get("to", "") >= end.isoformat():
        return False                                   # nothing new since the last computation
    if end >= season_end:
        return True                                    # the season has ended: its final value, once
    return (today - dt.date.fromisoformat(rec["computed"])).days >= config.S2_EVERY_DAYS


def plan(today, seasons, refresh, current_season):
    """Seasons to compute in this run: the running one first, then 2021 and the start of the series, then the rest."""
    cur = current_season(today)
    order = []
    for s in [cur, config.S2_REFERENCE_SEASON, config.S2_FIRST_SEASON, cur - 1] + list(range(cur - 2, config.S2_FIRST_SEASON, -1)):
        if config.S2_FIRST_SEASON <= s <= cur and s not in order:
            order.append(s)
    jobs = []
    for s in order:
        start, end, season_end = season_dates(s, today)
        if (end - start).days >= 6 and due(seasons.get(str(s)), today, end, season_end, refresh):
            jobs.append((s, start, end, season_end))
    return jobs[:config.S2_SEASONS_PER_RUN]


def save_raster(img, lab, season):
    """The season image for the page, outside Punjab set to 0, plus a half-size copy for phones."""
    from PIL import Image
    folder = config.ROOT / "assets" / "burn"
    folder.mkdir(parents=True, exist_ok=True)
    shown = Image.new("L", img.size, 0)
    shown.paste(img, mask=lab.point(lambda v: 255 if v else 0))
    stem = f"scars-{season}-{method_key()}"
    shown.save(folder / f"{stem}.png", optimize=True)
    shown.resize((img.width // 2, img.height // 2), Image.NEAREST).save(folder / f"{stem}-m.png", optimize=True)
    return {"file": f"assets/burn/{stem}.png", "file_m": f"assets/burn/{stem}-m.png"}


def write_csv(out):
    path = config.DATA / "figures" / "burnt-land-sentinel2.csv"
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as fh:
        wr = csv.writer(fh)
        wr.writerow(["season", "from", "to", "complete_season", "area", "share_of_land_with_burn_scar_pct",
                     "burnt_km2", "land_km2", "share_with_clear_view_pct"])
        for key in sorted(out["seasons"]):
            r = out["seasons"][key]
            wr.writerow([key, r["from"], r["to"], "yes" if r["final"] else "no", "Punjab", round(100 * r["share"], 2),
                         r["km2"], r["area_km2"], round(100 * r["observed"], 1)])
            for d in r["districts"]:
                wr.writerow([key, r["from"], r["to"], "yes" if r["final"] else "no", d["name"], round(100 * d["share"], 2),
                             d["km2"], d["area_km2"], round(100 * d["observed"], 1)])


def build(today, refresh, log, read_json, write_json, current_season, client=None):
    cid, secret = os.environ.get("CDSE_CLIENT_ID"), os.environ.get("CDSE_CLIENT_SECRET")
    path = config.DATA / "burnt.json"
    old = read_json(path) or {}
    out = old if old.get("version") == VERSION else {"version": VERSION, "seasons": {}}
    if client is None and (not cid or not secret):
        log("  Sentinel-2 burn scars: no CDSE credentials set, skipped")
        return
    jobs = plan(today, out["seasons"], refresh, current_season)
    if not jobs:
        log("  Sentinel-2 burn scars: up to date")
        return
    features = json.loads(config.GEO_DISTRICTS.read_text(encoding="utf-8"))["features"]
    width, height, _, _ = grid()
    lab = label_image(features, width, height)
    client = client or Client(cid, secret, log)
    t0, done = time.monotonic(), 0
    for season, start, end, season_end in jobs:
        if time.monotonic() - t0 > config.S2_MAX_MINUTES * 60:
            log("  Sentinel-2: time budget for this run reached; the next run continues")
            break
        log(f"  Sentinel-2 burn scars {season}: {start} to {end}")
        pu0 = client.spent
        try:
            img = fetch_season(client, start, end, log)
            rec = summarise(img, lab, features, start, end, season_end)
            check(rec)
        except QuotaError as e:
            log(f"  Sentinel-2: the monthly allowance is used up, stopping until next month ({e})")
            break
        except Exception as e:  # keep the previous record of this season
            log(f"  Sentinel-2 burn scars {season} not updated: {e}")
            continue
        rec.update(computed=today.isoformat(), key=method_key(), pu=round(client.spent - pu0, 1),
                   raster=save_raster(img, lab, season))
        out["seasons"][str(season)] = rec
        done += 1
        log(f"    burn scars on {rec['share']:.1%} of the land ({rec['km2']:,} km2), clear view of {rec['observed']:.0%}, "
            f"{rec['pu']} processing units")
    if not done:
        return
    out.update(status="ok", source="Copernicus Sentinel-2 L2A, Copernicus Data Space Ecosystem (Process API)",
               method=f"weekly median composites; burnt from the first week with BAIS2 > {config.S2_BAIS2_MIN:.2f} "
                      f"and NBR < {config.S2_NBR_MAX:.2f}; clouds masked with SCL",
               resolution_deg=config.S2_RES_DEG, bounds=list(config.PUNJAB_BBOX), size=[width, height])
    keep = {f for r in out["seasons"].values() for f in (r.get("raster") or {}).values()}
    folder = config.ROOT / "assets" / "burn"
    for f in (folder.glob("*.png") if folder.exists() else []):   # images of older methods are removed
        if f"assets/burn/{f.name}" not in keep:
            f.unlink()
    write_json(path, out)
    write_csv(out)
