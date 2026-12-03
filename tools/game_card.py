"""Draws play/social-card.png, the 1200 x 630 link preview for the game.
Run from a copy of the repository:  pip install playwright && python -m playwright install chromium
                                    python tools/game_card.py"""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
FONTS = (ROOT / "fonts").as_uri()

# the field as the game draws it, four plots of one acre, seen from above
STRAW, ROW, STUB, SOIL, SHOOT, ASH, EMBER = "#d8b763", "#b98f3b", "#b98f3b", "#7a5a3e", "#5f9a3a", "#33312e", "#ff8f45"


def plot(state, x, y, w, h):
    rows = lambda fill: "".join(f'<rect x="{x + f * w - 7:.1f}" y="{y + 10}" width="14" height="{h - 20}" rx="7" fill="{fill}"/>' for f in (0.22, 0.5, 0.78))
    if state == "straw":
        return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{STRAW}"/><rect x="{x}" y="{y}" width="{w}" height="{h}" fill="url(#stub)"/>' + rows(ROW)
    if state == "burning":
        return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{ASH}"/>' + rows(EMBER) +
                f'<g filter="url(#blur)" fill="rgba(150,150,150,.62)">'
                f'<ellipse cx="{x + w * 0.45:.1f}" cy="{y + h * 0.38:.1f}" rx="{w * 0.42:.1f}" ry="{w * 0.13:.1f}" transform="rotate(48 {x + w * 0.45:.1f} {y + h * 0.38:.1f})"/>'
                f'<ellipse cx="{x + w * 0.7:.1f}" cy="{y + h * 0.66:.1f}" rx="{w * 0.5:.1f}" ry="{w * 0.18:.1f}" transform="rotate(48 {x + w * 0.7:.1f} {y + h * 0.66:.1f})"/></g>')
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{SOIL}"/><rect x="{x}" y="{y}" width="{w}" height="{h}" fill="url(#mix)"/>'
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="url(#sown)"/>')


def field():
    w, h, gap, pad = 200, 216, 12, 12
    states = ["straw", "burning", "straw", "seeded"]
    cells = "".join(plot(s, pad + (i % 2) * (w + gap), pad + (i // 2) * (h + gap), w, h) for i, s in enumerate(states))
    W, H = 2 * w + gap + 2 * pad, 2 * h + gap + 2 * pad
    defs = (f'<defs><filter id="blur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="10"/></filter>'
            f'<pattern id="stub" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M2 1v4.5M6.5 4.5v4.5" stroke="{STUB}" stroke-width="1.4" opacity=".6"/></pattern>'
            f'<pattern id="sown" width="12" height="15" patternUnits="userSpaceOnUse"><circle cx="6" cy="7.5" r="2.1" fill="{SHOOT}"/></pattern>'
            f'<pattern id="mix" width="21" height="18" patternUnits="userSpaceOnUse"><path d="M3 4.5l7.5 1.8M12.8 13.5l6-1.5" stroke="{STRAW}" stroke-width="2" opacity=".75"/></pattern></defs>')
    return f'<svg width="{W}" height="{H}" viewBox="0 0 {W} {H}">{defs}<rect width="{W}" height="{H}" fill="#e3ddce"/>{cells}</svg>'


HTML = f"""<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><style>
@font-face {{ font-family: "STIX Two Text"; src: url("{FONTS}/stix-two-text-latin-wght-normal.woff2") format("woff2"); font-weight: 400 700; }}
@font-face {{ font-family: "Fira Sans"; src: url("{FONTS}/fira-sans-latin-400-normal.woff2") format("woff2"); font-weight: 400; }}
@font-face {{ font-family: "Fira Sans"; src: url("{FONTS}/fira-sans-latin-600-normal.woff2") format("woff2"); font-weight: 600; }}
html, body {{ margin: 0; width: 1200px; height: 630px; background: #ffffff; color: #1d2327; }}
.card {{ display: grid; grid-template-columns: 1fr auto; gap: 56px; align-items: center; height: 630px; padding: 0 64px; box-sizing: border-box; }}
.k {{ font: 600 26px/1.3 "Fira Sans", sans-serif; color: #48535a; margin: 0 0 22px; }}
h1 {{ font: 600 92px/1.02 "STIX Two Text", serif; letter-spacing: -0.012em; margin: 0 0 28px; }}
p {{ font: 400 31px/1.38 "Fira Sans", sans-serif; color: #48535a; margin: 0; max-width: 560px; }}
.u {{ font: 400 23px/1.3 "Fira Sans", sans-serif; color: #5b666c; margin-top: 34px; }}
</style></head><body><div class="card"><div>
<p class="k">The Clean Field Contract</p>
<h1>Would you burn it?</h1>
<p>Farm 4 acres in Punjab for two harvests and decide what to do with the rice straw.</p>
<p class="u">A 3-minute game</p>
</div>{field()}</div></body></html>"""


async def main():
    page_file = ROOT / "play" / ".card.html"
    page_file.write_text(HTML, encoding="utf-8")
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(args=["--no-sandbox"])
            page = await browser.new_page(viewport={"width": 1200, "height": 630})
            await page.goto(page_file.as_uri())
            await page.evaluate("document.fonts.ready")
            await page.screenshot(path=str(ROOT / "play" / "social-card.png"))
            await browser.close()
    finally:
        page_file.unlink()
    print("wrote play/social-card.png")

asyncio.run(main())
