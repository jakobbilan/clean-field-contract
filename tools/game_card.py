"""Draws play/social-card.png, the 1200 x 630 link preview for the game, from the game's own field drawing.
Run from a copy of the repository:  pip install playwright && python -m playwright install chromium
                                    python tools/game_card.py"""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
FONTS = (ROOT / "fonts").as_uri()

PAGE = """<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><style>
@font-face {{ font-family: "STIX Two Text"; src: url("{fonts}/stix-two-text-latin-wght-normal.woff2") format("woff2"); font-weight: 400 700; }}
@font-face {{ font-family: "Fira Sans"; src: url("{fonts}/fira-sans-latin-400-normal.woff2") format("woff2"); font-weight: 400; }}
@font-face {{ font-family: "Fira Sans"; src: url("{fonts}/fira-sans-latin-600-normal.woff2") format("woff2"); font-weight: 600; }}
html, body {{ margin: 0; width: 1200px; height: 630px; background: #ffffff; color: #1d2327; }}
.card {{ display: grid; grid-template-columns: 1fr 540px; gap: 40px; align-items: center; height: 630px; padding: 0 56px 0 64px; box-sizing: border-box; }}
h1 {{ font: 600 92px/1.02 "STIX Two Text", serif; letter-spacing: -0.012em; margin: 0 0 28px; }}
p {{ font: 400 31px/1.38 "Fira Sans", sans-serif; color: #48535a; margin: 0; }}
.u {{ font: 400 23px/1.3 "Fira Sans", sans-serif; color: #5b666c; margin-top: 34px; }}
svg {{ width: 540px; height: auto; display: block; }}
</style></head><body><div class="card"><div>
<h1>Would you burn it?</h1>
<p>Farm 4 acres in Punjab for two harvests and decide what to do with the rice straw.</p>
<p class="u">A 3-minute game from the Clean Field Contract policy brief</p>
</div>{field}</div></body></html>"""


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--no-sandbox"])
        game = await browser.new_page(viewport={"width": 1200, "height": 900})
        await game.goto((ROOT / "play" / "index.html").as_uri())
        await game.click('[data-go="machine"]')
        await game.wait_for_timeout(2200)         # let the combine finish the harvest
        for go in ("next", "burn"):
            await game.click(f'[data-go="{go}"]')
        await game.wait_for_timeout(850)          # the fire about halfway along the rows
        field = await game.eval_on_selector("#f-svg", "e => e.outerHTML")
        card_file = ROOT / "play" / ".card.html"
        card_file.write_text(PAGE.format(fonts=FONTS, field=field), encoding="utf-8")
        try:
            card = await browser.new_page(viewport={"width": 1200, "height": 630})
            await card.goto(card_file.as_uri())
            await card.evaluate("document.fonts.ready")
            await card.screenshot(path=str(ROOT / "play" / "social-card.png"))
        finally:
            card_file.unlink()
        await browser.close()
    print("wrote play/social-card.png")

asyncio.run(main())
