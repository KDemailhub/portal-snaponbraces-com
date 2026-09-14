import asyncio, json, os, sys
from playwright.async_api import async_playwright
sess = json.load(open(os.path.expanduser("~/.cache/lovable-auth/session.json")))
KEY = sess.get("storage_key"); SJ = json.dumps(sess.get("session") or sess)
BASE="http://localhost:8080"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        ctx = await b.new_context(viewport={"width":390,"height":1800})
        page = await ctx.new_page()
        errs=[]
        page.on("console", lambda m: errs.append("C:"+m.text[:300]) if m.type=="error" else None)
        page.on("pageerror", lambda e: errs.append("P:"+str(e)[:300]))
        await page.goto(BASE, wait_until="domcontentloaded")
        await page.evaluate(f"localStorage.setItem({json.dumps(KEY)}, {json.dumps(SJ)})")
        for r in sys.argv[1:]:
            errs.clear()
            await page.goto(BASE+r, wait_until="domcontentloaded")
            await page.wait_for_timeout(5000)
            print("=== ", r)
            for e in errs: print("   ", e)
        await b.close()
asyncio.run(main())
