#!/usr/bin/env python3
# 生成 gh-pages 分支内容（可直接推送部署）
#
#   dist-pages/index.html          落地页（营销页 + 统计埋点）
#   dist-pages/game.html           单文件版游戏（自包含，无外链）
#   dist-pages/js/01-analytics.js  统计模块（与游戏共用同一份配置）
#
# 用法：
#   python3 build-pages.py
#
# 为什么需要它：落地页源码此前只存在于 gh-pages 分支上，仓库里没有，
# 改了就没法追溯、也没法在本地预览。把它收回 web/ 后，这里负责把
# 仓库布局（web/index.html + js/）翻译成 gh-pages 布局（站点根），
# 唯一的差异是统计模块的相对路径深浅，脚本里改这一处即可。
import datetime
import pathlib
import re
import shutil
import subprocess
import sys

root = pathlib.Path(__file__).parent
out_dir = root / 'dist-pages'

# ── 1. 单文件版游戏 ──────────────────────────────────────────────────
# 网页版标题与开发版不同（SEO 落地页用），{version} 会替换成 GAME_VERSION
title = '酒馆 {version} - 骗子牌酒馆网页版在线玩'
game_out = out_dir / 'game.html'
st = subprocess.run(
    [sys.executable, str(root / 'build-single.py'), '--title', title, '--out', str(game_out)],
    capture_output=True, text=True)
if st.returncode != 0:
    sys.exit(f'[中止] 单文件构建失败: {st.stderr[:400]}')
print(st.stdout.strip())

# ── 2. 落地页 ────────────────────────────────────────────────────────
landing = (root / 'web' / 'index.html').read_text(encoding='utf-8')
# 仓库里落地页在 web/ 下，模块在上一层的 js/；部署到站点根后变成同层 js/
landing, n = re.subn(r'src="\.\./js/01-analytics\.js"', 'src="./js/01-analytics.js"', landing)
assert n == 1, f'落地页统计模块引用改写异常: {n}'
# 问卷复制文本带版本号：{version} → 源码里的 GAME_VERSION（与单文件版同源）
_mv = re.search(r"const GAME_VERSION\s*=\s*'([^']+)'", (root / 'js' / '00-constants.js').read_text(encoding='utf-8'))
landing = landing.replace('{version}', _mv.group(1) if _mv else 'dev')
(out_dir / 'index.html').write_text(landing, encoding='utf-8')

# ── 3. 统计模块 ──────────────────────────────────────────────────────
(out_dir / 'js').mkdir(parents=True, exist_ok=True)
shutil.copyfile(root / 'js' / '01-analytics.js', out_dir / 'js' / '01-analytics.js')

# ── 4. 站点资产：favicon / 分享卡 / PWA 图标 / manifest / robots / sitemap ──
# 模板文件（og-image.html）与渲染中间产物不进产物目录；
# index.html 已在上一步做过「相对路径改写」，绝不能被通用拷贝覆盖回去
SKIP = {'og-image.html', 'index.html'}
copied = []
for f in sorted((root / 'web').iterdir()):
    if not f.is_file() or f.name in SKIP or f.name.startswith('.'):
        continue
    dst = out_dir / f.name
    shutil.copyfile(f, dst)
    copied.append(f.name)

# sitemap 的 lastmod 用今天——模板可写 {DATE} 占位符；同时兜底正则替换写死的
# 旧日期（2026-11-22 冻结 40 天事故根因：模板从未真正用过占位符，外报 2027-01-01）
sm = out_dir / 'sitemap.xml'
if sm.exists():
    today = datetime.date.today().isoformat()
    txt, n = re.subn(r'<lastmod>(\{DATE\}|\d{4}-\d{2}-\d{2})</lastmod>',
                     f'<lastmod>{today}</lastmod>', sm.read_text(encoding='utf-8'))
    assert n == 2, f'sitemap lastmod 替换异常: {n} 处（应为 2）'
    sm.write_text(txt, encoding='utf-8')

print(f'built: {out_dir}/')
for f in ['index.html', 'game.html', 'js/01-analytics.js'] + copied:
    p = out_dir / f
    print(f'  {f:22} {p.stat().st_size:>8} bytes')
print('提示：把 dist-pages/ 下的内容推到 gh-pages 分支根目录即可生效。')
