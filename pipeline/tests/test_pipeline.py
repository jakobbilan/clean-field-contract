"""Offline tests on a synthetic file laid out like a FIRMS VIIRS CSV. Run: python -m pytest -q pipeline/tests"""
import datetime as dt
from pathlib import Path

import pytest

from pipeline import checks, config, firms, media
from pipeline.build import cumulative, season_record
from pipeline.geo import Locator

FIXTURE = Path(__file__).parent / "fixtures" / "viirs_sample.csv"


@pytest.fixture(scope="module")
def locator():
    return Locator(config.GEO_DISTRICTS)


def test_area_url_order_and_key():
    url = firms.area_url("KEY", "VIIRS_NOAA20_NRT", (73.8, 29.5, 77.0, 32.55), 5, dt.date(2026, 11, 1))
    assert url == "https://firms.modaps.eosdis.nasa.gov/api/area/csv/KEY/VIIRS_NOAA20_NRT/73.8,29.5,77,32.55/5/2026-11-01"


def test_parse_rejects_text_reply():
    with pytest.raises(firms.FirmsError):
        firms.parse("Invalid MAP_KEY.")


def test_ist_conversion():
    assert firms.to_ist("2026-11-05", "0811") == dt.datetime(2026, 11, 5, 13, 41)
    assert firms.to_ist("2026-11-06", "812") == dt.datetime(2026, 11, 6, 13, 42)
    assert firms.to_ist("2026-09-14", "2000").date() == dt.date(2026, 9, 15)


def test_locator(locator):
    assert locator.names[locator.locate(75.8431, 30.2412)] == "Sangrur"
    assert locator.names[locator.locate(75.8573, 30.901)] == "Ludhiana"
    assert locator.locate(74.3587, 31.5204) is None          # Lahore: inside the box, outside Punjab (India)


def test_compact_filters(locator):
    rows = firms.parse(FIXTURE.read_text())
    out = firms.compact(rows, 2026, locator)
    # kept: Sangrur (once, duplicate removed), Ludhiana, and the 14 Sep UTC night pass that is 15 Sep in India
    # dropped: low confidence (Patiala), outside Punjab (Lahore), after 30 November (Bathinda, 2 Dec)
    assert len(out) == 3
    days = sorted(r[2] for r in out)
    assert days == [0, 51, 52]
    sangrur = [r for r in out if r[5] == locator.names.index("Sangrur")][0]
    assert sangrur[:5] == [75.8431, 30.2412, 51, 13 * 60 + 41, 12.3]


def test_checks(locator):
    rows = firms.compact(firms.parse(FIXTURE.read_text()), 2026, locator)
    rec = season_record(2026, config.SOURCE_NRT, rows, dt.date(2026, 11, 26))
    checks.season(rec)
    bad = dict(rec, count=rec["count"] + 1)
    with pytest.raises(checks.CheckError):
        checks.season(bad)
    shrunk_prev = dict(rec, count=100)
    with pytest.raises(checks.CheckError):
        checks.season(rec, shrunk_prev)


def test_cumulative():
    rows = [[0, 0, 0, 0, 0, 0], [0, 0, 2, 0, 0, 0], [0, 0, 2, 0, 0, 0]]
    assert cumulative(rows, 3) == [1, 1, 3, 3]


def test_media_urls():
    punjab = [sc for sc in config.SAT_SCENES if sc["id"] == "punjab"][0]
    url = media.wms_url(punjab)
    assert "BBOX=71%2C27.6%2C79.4%2C34.2" in url and "SRS=EPSG%3A4326" in url and "TIME=2021-11-11" in url
    bm = [sc for sc in config.SAT_SCENES if sc["group"] == "bm"][0]
    assert "TIME=" not in media.wms_url(bm)         # the static Blue Marble layer takes no date
    assert media.commons_url("NP_India_burning1_(6314801805).jpg").endswith("NP_India_burning1_%286314801805%29.jpg")


def test_wind_field_parse_and_assemble():
    import json
    from pipeline import wind, config
    def resp(param, vals):
        return json.dumps({"header": {"fill_value": -999}, "type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [75.0, 30.0, 250]},
             "properties": {"parameter": {param: {"20211015": vals[0], "20211016": vals[1]}}}},
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [75.625, 30.0, 240]},
             "properties": {"parameter": {param: {"20211015": -999, "20211016": vals[2]}}}}]})
    acc = {p: {} for p in config.WIND_PARAMS}
    for p, vals in (("U50M", [1.0, 3.0, 2.0]), ("V50M", [-1.0, -3.0, -4.0])):
        for k, (s_, n) in wind.parse_regional(resp(p, vals), p).items():
            acc[p][k] = [s_, n]
    lats, lons, grid = wind.assemble(acc)
    assert lats == [30.0] and lons == [75.0, 75.625]
    assert grid["U50M"][0] == [2.0, 2.0] and grid["V50M"][0] == [-2.0, -4.0]   # the fill value is dropped
    url = wind.regional_url("U50M", 2021, (71.5, 26.5, 76.0, 30.5))
    assert "regional" in url and "start=20211015" in url and "end=20211130" in url and "latitude-min=26.5" in url


def _s2_png(width, height, value):
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.new("L", (width, height), value).save(buf, format="PNG")
    return buf.getvalue()


def test_sentinel2_grid_tiles_and_request():
    import datetime as dt
    from pipeline import sentinel2, config
    width, height, tw, th = sentinel2.grid()
    assert (width, height, tw, th) == (1280, 1220, 320, 305)
    ts = sentinel2.tiles()
    assert len(ts) == 16 and ts[0]["bbox"][0] == 73.8 and ts[0]["bbox"][3] == 32.55
    assert ts[-1]["bbox"][2] == 77.0 and ts[-1]["bbox"][1] == 29.5
    assert ts[1]["bbox"][0] == ts[0]["bbox"][2]                     # neighbouring tiles share an edge
    script = sentinel2.evalscript(dt.date(2026, 9, 15), dt.date(2026, 11, 30))
    assert "LAST_WEEK = 10;" in script and "bais2 > 0.90" in script and "nbr < 0.20" in script and "__" not in script
    req = sentinel2.process_request(ts[0], dt.date(2026, 9, 15), dt.date(2026, 11, 30), script)
    assert req["output"]["width"] == 320 and req["output"]["responses"][0]["format"]["type"] == "image/png"
    assert req["input"]["data"][0]["dataFilter"]["timeRange"]["to"] == "2026-11-30T23:59:59Z"
    a = sentinel2.area_km2({"type": "Polygon", "coordinates": [[[75, 30], [76, 30], [76, 31], [75, 31], [75, 30]]]})
    assert 10400 < a < 10800                       # a 1 x 1 degree cell near 30.5 N is about 10,600 km2


def test_sentinel2_evalscript_logic():
    import json, shutil, subprocess, datetime as dt
    from pipeline import sentinel2
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    script = sentinel2.evalscript(dt.date(2026, 9, 15), dt.date(2026, 11, 30))
    burnt = {"B04": 0.08, "B06": 0.09, "B07": 0.10, "B08": 0.11, "B8A": 0.11, "B12": 0.20, "SCL": 5, "dataMask": 1}
    crop = {"B04": 0.04, "B06": 0.25, "B07": 0.30, "B08": 0.35, "B8A": 0.36, "B12": 0.12, "SCL": 4, "dataMask": 1}
    soil = {"B04": 0.15, "B06": 0.18, "B07": 0.20, "B08": 0.22, "B8A": 0.23, "B12": 0.30, "SCL": 5, "dataMask": 1}
    cloud = dict(burnt, SCL=9)
    day = lambda d: {"dateFrom": (dt.date(2026, 9, 15) + dt.timedelta(days=d)).isoformat() + "T05:30:00Z"}
    cases = {
        "scar in week 3": [[crop, soil, burnt], [day(2), day(15), day(22)]],
        "bare soil only": [[crop, soil, soil], [day(2), day(30), day(40)]],
        "clouds only": [[cloud, cloud], [day(5), day(20)]],
        "scar after the season": [[crop, burnt], [day(10), day(80)]],
        "one burnt of three in a week": [[burnt, crop, crop], [day(28), day(29), day(30)]],
    }
    js = script + "\nvar cases = " + json.dumps(cases) + ";\n" + \
        "var out = {}; for (var k in cases) { out[k] = evaluatePixel(cases[k][0], {orbits: cases[k][1]})[0]; }\n" + \
        "console.log(JSON.stringify(out));"
    res = json.loads(subprocess.run([node, "-e", js], capture_output=True, text=True, check=True).stdout)
    assert res == {"scar in week 3": 5, "bare soil only": 1, "clouds only": 0, "scar after the season": 1,
                   "one burnt of three in a week": 1}


def test_sentinel2_summary_and_checks():
    import datetime as dt
    from PIL import Image
    from pipeline import sentinel2, config
    width, height, _, _ = sentinel2.grid()
    sq = lambda x0, y0, x1, y1: {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}
    features = [{"properties": {"name": "West"}, "geometry": sq(74.0, 30.0, 75.0, 31.0)},
                {"properties": {"name": "East"}, "geometry": sq(75.0, 30.0, 76.0, 31.0)}]
    lab = sentinel2.label_image(features, width, height)
    img = Image.new("L", (width, height), 1)                     # seen, no scar
    px = lambda lon, lat: (round((lon - 73.8) / 0.0025), round((32.55 - lat) / 0.0025))
    a, b = px(74.0, 31.0), px(74.5, 30.0)                         # the western half of West burns in week 2
    img.paste(4, (a[0], a[1], b[0], b[1]))
    c, d = px(75.0, 31.0), px(76.0, 30.75)                        # a quarter of East is never seen
    img.paste(0, (c[0], c[1], d[0], d[1]))
    rec = sentinel2.summarise(img, lab, features, dt.date(2026, 9, 15), dt.date(2026, 11, 30), dt.date(2026, 11, 30))
    west, east = rec["districts"]
    assert abs(west["share"] - 0.5) < 0.01 and east["share"] == 0 and abs(east["observed"] - 0.75) < 0.01
    assert rec["final"] and len(rec["weekly"]) == 11 and rec["weekly"][1] == 0 and rec["weekly"][2] == rec["weekly"][-1]
    assert abs(rec["share"] - 0.25) < 0.01 and abs(rec["km2"] - 0.5 * west["area_km2"]) < 20
    sentinel2.check(rec)
    with pytest.raises(ValueError):
        sentinel2.check(dict(rec, observed=0.3))
    with pytest.raises(ValueError):
        sentinel2.decode(_s2_png(320, 305, 13), 320, 305, 12)     # a week beyond the season
    with pytest.raises(ValueError):
        sentinel2.decode(_s2_png(300, 305, 1), 320, 305, 12)      # wrong size


def test_sentinel2_plan_and_cadence():
    import datetime as dt
    from pipeline import sentinel2
    from pipeline.build import current_season
    key = sentinel2.method_key()
    jobs = sentinel2.plan(dt.date(2026, 12, 2), {}, False, current_season)
    assert [j[0] for j in jobs] == [2026, 2021]
    done = {str(s): {"key": key, "to": f"{s}-11-30", "computed": "2026-12-02"} for s in (2026, 2021)}
    assert [j[0] for j in sentinel2.plan(dt.date(2026, 12, 3), done, False, current_season)] == [2020, 2025]
    rec = {"key": key, "to": "2027-10-14", "computed": "2027-10-15"}
    assert not sentinel2.due(rec, dt.date(2027, 10, 20), dt.date(2027, 10, 19), dt.date(2027, 11, 30))   # 5 days old
    assert sentinel2.due(rec, dt.date(2027, 10, 22), dt.date(2027, 10, 21), dt.date(2027, 11, 30))       # a week later
    assert sentinel2.due(dict(rec, to="2027-11-25"), dt.date(2027, 12, 1), dt.date(2027, 11, 30), dt.date(2027, 11, 30))
    assert not sentinel2.due({"key": key, "to": "2026-11-30", "computed": "2026-12-02"}, dt.date(2026, 12, 20),
                             dt.date(2026, 11, 30), dt.date(2026, 11, 30))                              # finished season
    assert sentinel2.due({"key": "old", "to": "2026-11-30", "computed": "2026-12-02"}, dt.date(2026, 12, 20),
                         dt.date(2026, 11, 30), dt.date(2026, 11, 30))                                  # method changed


def test_sentinel2_pacing_and_build(tmp_path, monkeypatch):
    import datetime as dt, json
    from pipeline import sentinel2, config
    from pipeline.build import current_season, read_json, write_json
    clock = {"t": 0.0}
    waits = []

    class Resp:
        def __init__(self, body, pu):
            self.body, self.headers = body, {"x-processingunits-spent": str(pu)}
        def __enter__(self):
            return self
        def __exit__(self, *a):
            return False
        def read(self):
            return self.body

    def opener(req, timeout=0):
        if req.full_url == config.CDSE_TOKEN:
            return Resp(json.dumps({"access_token": "T", "expires_in": 600}).encode(), 0)
        body = json.loads(req.data)
        w, h = body["output"]["width"], body["output"]["height"]
        clock["t"] += 2
        return Resp(_s2_png(w, h, 3 if body["input"]["bounds"]["bbox"][0] < 75 else 1), 100)

    def sleep(s):
        waits.append(s)
        clock["t"] += s

    client = sentinel2.Client("id", "secret", print, opener=opener, clock=lambda: clock["t"], sleep=sleep)
    monkeypatch.setattr(config, "ROOT", tmp_path)
    monkeypatch.setattr(config, "DATA", tmp_path / "data")
    sentinel2.build(dt.date(2026, 12, 2), False, print, read_json, write_json, current_season, client=client)
    out = json.loads((tmp_path / "data" / "burnt.json").read_text())
    assert out["version"] == 2 and sorted(out["seasons"]) == ["2021", "2026"]
    r = out["seasons"]["2026"]
    assert r["final"] and r["pu"] == 1600 and 0.1 < r["share"] < 0.9 and len(r["weekly"]) == 11
    assert (tmp_path / r["raster"]["file"]).exists() and (tmp_path / r["raster"]["file_m"]).exists()
    assert (tmp_path / "data" / "figures" / "burnt-land-sentinel2.csv").exists()
    assert waits                                   # pacing waited at least once
    assert client.spent == 3200


def test_phone_copy(tmp_path, monkeypatch):
    from PIL import Image
    from pipeline import build, config
    monkeypatch.setattr(config, "ROOT", tmp_path)
    (tmp_path / "assets" / "sat").mkdir(parents=True)
    Image.new("RGB", (2400, 1200), (120, 130, 110)).save(tmp_path / "assets" / "sat" / "scene.jpg")
    rel = build.phone_copy("assets/sat/scene.jpg")
    assert rel == "assets/sat/scene-m.jpg"
    assert Image.open(tmp_path / rel).size == (1280, 640)
    assert build.phone_copy("assets/sat/missing.jpg") is None
