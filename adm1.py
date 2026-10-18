import asyncio,sys
from playwright.async_api import async_playwright
from lib import *
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); c=await b.new_context(viewport={"width":1280,"height":1800}); pg=await c.new_page()
        errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        await login(pg,'admin')
        await pg.goto("http://localhost:8080/case-submission/34d09fd1-1fbf-4223-b188-532413caf209"); await pg.wait_for_timeout(12000)
        await dismiss(pg)
        await pg.screenshot(path="adm1.png")
        print(pg.url,[x for x in await pg.get_by_role("button").all_inner_texts() if x.strip()][:60])
        print(errs); await b.close()
asyncio.run(main())
