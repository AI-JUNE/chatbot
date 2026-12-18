"""상용 개편 캡처. 먼저 `npm run build` 를 한 뒤 저장소 루트에서 `python docs/상용개편_1222/capture.py`.

1) 로컬 서버(메모리 저장소)를 띄우고 시험용 문의와 테스트 케이스를 넣는다.
2) 관리 화면 4장을 찍어 public/img/landing/screen-*.webp 로 저장한다(첫 화면, 사용법에 쓰는 그림).
3) 공개 화면, 상담창, 관리 화면을 375, 768, 1440 폭으로 찍어 docs/상용개편_1222/캡처/ 에 저장하고
   가로 넘침과 콘솔 오류를 출력한다. 끝나면 띄운 서버를 닫는다.
"""
import io
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path.cwd()
PORT = 3917
BASE = f'http://localhost:{PORT}'
TOKEN = 'local-test'
ASSETS = ROOT / 'public' / 'img' / 'landing'
OUT = ROOT / 'docs' / '상용개편_1222' / '캡처'
OUT.mkdir(parents=True, exist_ok=True)
sys.stdout.reconfigure(encoding='utf-8')


def call(path, body=None, method='POST'):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={'Content-Type': 'application/json', 'x-admin-token': TOKEN},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read() or b'null')


def seed():
    questions = ['요금이 얼마인가요', '환불 되나요', '상담사 연결해 주세요', '도입 기간은 얼마나 걸리나요',
                 '주차 되나요', '개인정보는 어떻게 처리되나요', '카카오톡에서도 되나요', '영업시간 알려주세요']
    for i, q in enumerate(questions):
        call('/api/chat', {'message': q, 'sessionId': f'capture-{i}'})
    entries = call('/api/admin/kb', method='GET')['entries']
    cases = [{'question': e['question'], 'expect': '', 'tenant': ''} for e in entries[:6]]
    call('/api/admin/testcases', {'cases': cases}, method='PUT')


def save_webp(page, name):
    png = page.screenshot()
    img = Image.open(io.BytesIO(png)).convert('RGB').resize((960, 640), Image.LANCZOS)
    img.save(ASSETS / f'screen-{name}.webp', 'WEBP', quality=82)
    print('그림', name)


def login(page):
    page.goto(BASE + '/admin')
    page.fill('#ac-login-token', TOKEN)
    page.keyboard.press('Enter')
    page.wait_for_selector('.ac-open, [data-testid]', timeout=30000)


def admin_assets(browser):
    ctx = browser.new_context(viewport={'width': 1000, 'height': 667})
    page = ctx.new_page()
    login(page)
    for tab, name in (('kb', 'kb'), ('test', 'test'), ('install', 'install'), ('report', 'report')):
        page.goto(f'{BASE}/admin#{tab}')
        page.wait_for_timeout(2500)
        if tab == 'test':
            page.get_by_role('button', name='모두 실행').click()
            page.wait_for_timeout(3000)
            page.locator('[data-testid="testcases-panel"]').evaluate(
                'e => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 70)')
            page.wait_for_timeout(500)
        page.evaluate('''() => {
            const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n; (n = w.nextNode());) n.nodeValue = n.nodeValue.replaceAll('http://localhost:3917', 'https://chat.example.co.kr');
            document.querySelectorAll('input, textarea').forEach(e => { if (e.value && e.value.includes('localhost:3917')) e.value = e.value.replace('http://localhost:3917', 'https://chat.example.co.kr'); });
        }''')
        save_webp(page, name)
    ctx.close()


def check(page, label):
    over = page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    print(f'{label}: 가로 넘침 {over}px')


def settle(page):
    h = page.evaluate('document.body.scrollHeight')
    for y in range(0, h, 500):
        page.evaluate(f'window.scrollTo(0, {y})')
        page.wait_for_timeout(60)
    page.evaluate('window.scrollTo(0, 0)')
    page.wait_for_timeout(500)


def shots(browser):
    for w, h in ((375, 812), (768, 1024), (1440, 900)):
        ctx = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce')
        page = ctx.new_page()
        errors = []
        page.on('console', lambda m, errors=errors: errors.append(m.text) if m.type == 'error' else None)
        page.goto(BASE + '/', wait_until='networkidle')
        settle(page)
        check(page, f'{w} 첫 화면')
        page.screenshot(path=str(OUT / f'{w}_01_첫화면.jpg'), full_page=True, type='jpeg', quality=75)
        page.locator('.lp-try-chips button').first.click()
        page.wait_for_selector('.lp-try-cite', timeout=15000)
        page.locator('.lp-try').first.evaluate(
            'e => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 120)')
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / f'{w}_02_체험답변.jpg'), type='jpeg', quality=80)

        page.goto(BASE + '/guide', wait_until='networkidle')
        settle(page)
        check(page, f'{w} 사용법')
        page.screenshot(path=str(OUT / f'{w}_03_사용법.jpg'), full_page=True, type='jpeg', quality=75)

        page.goto(BASE + '/widget', wait_until='networkidle')
        page.wait_for_timeout(1500)
        box = page.locator('input[aria-label="메시지 입력"]')
        if not box.is_visible():
            page.locator('.gw-root button').last.click()
        box.fill('요금이 얼마인가요')
        box.press('Enter')
        page.wait_for_timeout(3500)
        check(page, f'{w} 상담창')
        page.screenshot(path=str(OUT / f'{w}_04_상담창.jpg'), type='jpeg', quality=80)

        login(page)
        page.wait_for_timeout(2500)
        check(page, f'{w} 관리 화면')
        page.screenshot(path=str(OUT / f'{w}_05_관리화면.jpg'), type='jpeg', quality=80)
        print(f'{w} 콘솔 오류 {len(errors)}건', errors[:5])
        ctx.close()


env = {**os.environ, 'ADMIN_TOKEN': TOKEN, 'STORAGE_DRIVER': 'memory'}
server = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', str(PORT)],
                          env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + '/robots.txt', timeout=2)
            break
        except Exception:
            time.sleep(1)
    seed()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        if '--shots-only' not in sys.argv:
            admin_assets(browser)
            browser.close()
            # next start 는 시작할 때 있던 public 파일만 내주므로 그림을 만든 뒤 서버를 다시 띄운다.
            server.kill()
            server.wait()
            server = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', str(PORT)],
                                      env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(6)
            seed()
            browser = p.chromium.launch(channel='chrome', headless=True)
        shots(browser)
        browser.close()
finally:
    server.kill()
