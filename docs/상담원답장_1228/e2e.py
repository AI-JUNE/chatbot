# 고객 상담창과 관리 상담함을 함께 띄워 답장이 오가는지 확인하고 캡처한다. `npm run build` 뒤에 실행.
import os, subprocess, time
from pathlib import Path
from playwright.sync_api import sync_playwright
OUT = Path(__file__).parent
B = 'http://localhost:3931'
env = dict(os.environ, ADMIN_TOKEN='local-test', STORAGE_DRIVER='memory', ANTHROPIC_API_KEY='', NODE_OPTIONS='--max-old-space-size=1536')
srv = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3931'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(8)
    with sync_playwright() as p:
        br = p.chromium.launch(channel='chrome')
        errs = []
        c = br.new_page(viewport={'width': 420, 'height': 760}, device_scale_factor=2)
        c.on('pageerror', lambda e: errs.append(str(e)))
        c.goto(B + '/widget', wait_until='networkidle'); c.wait_for_timeout(1500)
        box = c.locator('input[aria-label="메시지 입력"], textarea[aria-label="메시지 입력"]')
        def say(t):
            box.fill(t); box.press('Enter'); c.wait_for_timeout(2500)
        if not box.is_visible(): c.locator('button').last.click(); c.wait_for_timeout(1000)
        say('도입 절차와 기간은 어떻게 되나요'); say('상담사 연결해 주세요'); say('건너뛰기')
        a = br.new_page(viewport={'width': 1366, 'height': 900})
        a.on('pageerror', lambda e: errs.append(str(e)))
        a.goto(B + '/admin'); a.fill('#ac-login-token', 'local-test'); a.keyboard.press('Enter')
        a.wait_for_selector('.ac-navbtn', timeout=30000)
        a.locator('.ac-navbtn', has_text='상담사 전환').click(); a.wait_for_selector('.ib-root', timeout=20000); a.wait_for_timeout(2000)
        reply = a.locator('textarea[aria-label="답장 입력"]')
        reply.fill('안녕하세요. 앞의 대화 확인했습니다. 쓰시는 홈페이지 종류를 알려 주세요.'); reply.press('Enter')
        c.bring_to_front(); c.wait_for_selector('text=상담 담당 (상담원)', timeout=20000)
        say('카페24를 씁니다. 도입 기간은 얼마나 걸리나요')
        a.bring_to_front(); a.wait_for_timeout(6500)
        print('고객 말이 상담함에 보임', a.locator('.ib-mid').inner_text().count('카페24를 씁니다'))
        print('답 후보', a.locator('text=자료에서 찾은 답 후보').count())
        c.screenshot(path=str(OUT / '상담창.png'))
        a.screenshot(path=str(OUT / '상담함_1366.png'))
        for w in (768, 375):
            a.set_viewport_size({'width': w, 'height': 900}); a.wait_for_timeout(900)
            print(w, '가로 넘침', a.evaluate('document.documentElement.scrollWidth - innerWidth'))
            a.locator('.ib-root').screenshot(path=str(OUT / f'상담함_{w}.png'))
        a.set_viewport_size({'width': 1366, 'height': 900})
        a.get_by_role('button', name='상담 완료').click(); a.wait_for_timeout(1500)
        c.bring_to_front(); c.wait_for_selector('text=상담이 끝났습니다', timeout=20000)
        say('요금이 궁금합니다')
        print('끝난 뒤 AI 답', 'AI가 응대합니다' in c.inner_text('body'))
        c.screenshot(path=str(OUT / '상담창_종료후.png'))
        print('화면 오류', errs[:3])
        br.close()
finally:
    srv.kill()
