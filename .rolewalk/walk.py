import asyncio, json, os, sys
from playwright.async_api import async_playwright
LABEL = sys.argv[1]
BASE = "http://localhost:8080"
ROUTES = ["/home","/dashboard","/inbox","/appointments","/crm","/billing",
          "/billing/estimates","/billing/expenses","/billing/receipts",
          "/production","/dispatch","/inventory","/kanban","/messages",
          "/notifications","/assets","/finance","/finance/ledger",
          "/storefront","/profile","/network","/archives","/command",
          "/admin/health","/team"]
sess = json.load(open(os.path.expanduser("~/.cache/lovable-auth/session.json")))
KEY = sess.get("storage_key"); SJ = json.dumps(sess.get("session") or sess)
async def main():
    rows = []
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        for vw, vname in ((1280,"desktop"),(390,"phone")):
            ctx = await b.new_context(viewport={"width": vw, "height": 1800})
            page = await ctx.new_page()
            errs = []
            page.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
            page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(BASE, wait_until="domcontentloaded")
            await page.evaluate(f"localStorage.setItem({json.dumps(KEY)}, {json.dumps(SJ)})")
            await page.wait_for_timeout(2000)
            for r in ROUTES:
                errs.clear(); state="ok"; ovf=False
                try:
                    await page.goto(BASE + r, wait_until="domcontentloaded")
                    await page.wait_for_timeout(4000)
                    txt = (await page.inner_text("body")).strip(); low = txt.lower()
                    if "/auth" in page.url: state="bounced-to-signin"
                    elif "no access" in low or "not authorized" in low: state="denied"
                    elif "404" in low or "page not found" in low: state="404"
                    elif len(txt) < 40: state="blank"
                    elif "couldn't load" in low or "could not load" in low: state="read-failure-shown"
                    ovf = await page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 4")
                except Exception as e:
                    state="NAV-FAIL:"+str(e)[:60]
                rows.append(f"{LABEL} | {vname} | {r} | {state} | {'OVERFLOW' if ovf else '-'} | {len(errs)}")
            await ctx.close()
        await b.close()
    out="\n".join(rows)
    open(f"/dev-server/.rolewalk/{LABEL}.txt","w").write(out)
    print(out)
asyncio.run(main())
