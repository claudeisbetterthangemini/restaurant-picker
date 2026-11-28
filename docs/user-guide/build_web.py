# Builds public/guide/index.html (the in-app user guide) from guide.md's pandoc output.
import re, sys, os
from PIL import Image
g, out = sys.argv[1], sys.argv[2]
body = open(g + '/body.html').read()
ALT = {
 'signin': 'The sign-in screen asking for the 6-digit code',
 'prefs': 'Preferences: first name, dietary needs and favorite cuisines',
 'prefs2': 'Preferences: cuisines to skip, pickiness, spice, distance and budget',
 'home': 'The Home screen',
 'lobby': 'A table with three people, waiting for the host to start the search',
 'matches': 'The shortlist with picks made',
 'decision': 'The decision screen showing the winner and how everyone picked',
 'remind': 'Choosing when to be reminded to rate the meal',
 'feedback': 'Rating a meal: food, experience and dishes',
 'feedback2': 'Rating a meal: quick tags, the shortlist question and a private note',
 'meals': 'Your meals, with one meal about to be deleted',
 'places': 'Places you know, with two areas and places marked as tried',
 'place': 'A place page with ratings, dietary options and a menu link',
 'know': 'Confirming the dietary options a place has',
 'solo': 'Eating alone: eight matches and a single tap to choose',
 'lobby-uk': 'A table in the United Kingdom, asking for a Postcode',
}
def img(m):
    name = m.group(1)
    w, h = Image.open(f'{out}/img/{name}.webp').size
    return f'<img src="img/{name}.webp" alt="{ALT[name]}" width="{w}" height="{h}" loading="lazy" />'
body = re.sub(r'<img src="img/([a-z0-9-]+)\.png"[^>]*/>', img, body)
body = re.sub(r'<p>((?:<img\s[^>]*/>\s*)+)</p>', lambda m: '<div class="pics">' + m.group(1) + '</div>', body)
def lift(m):
    sec = m.group(0); pics = re.findall(r'<div class="pics">.*?</div>', sec, re.S)
    for x in pics: sec = sec.replace(x, '')
    m2 = re.match(r'(<section[^>]*>\s*<h1[^>]*>.*?</h1>)(.*)(</section>)', sec, re.S)
    head, rest, end = m2.groups()
    head = head.replace('class="level1"', 'class="level1' + (' withpics' if pics else '') + '"')
    head = head.replace('<h1', '<h2').replace('</h1>', '</h2>')
    return head + '<div class="txt">' + rest + '</div>' + ''.join(pics) + end
body = re.sub(r'<section .*?</section>', lift, body, flags=re.S)
intro_old = 'To install it, use the setup guide first.'
assert intro_old in body
body = body.replace(intro_old, 'To install it, use the <a href="/setup/">setup guide</a> first.', 1)
css = open(g + '/web.css').read()
html = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Restaurant Picker: user guide</title>
<meta name="description" content="How to use every part of Restaurant Picker once it's on your phone." />
<meta name="theme-color" content="#0E5A47" />
<meta name="color-scheme" content="only light" />
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet" />
<style>
{css}</style>
</head>
<body>
<main class="page">
<a class="back" href="/">Back to Restaurant Picker</a>
<header class="brand"><img src="/icons/icon-192.png" alt="" width="48" height="48" /><span class="brand-name">Restaurant Picker</span></header>
<h1 class="title">User guide</h1>
{body}
<p class="foot"><a href="/">Back to Restaurant Picker</a></p>
</main>
</body>
</html>
'''
open(out + '/index.html', 'w').write(html)
