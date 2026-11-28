# User guide

`guide.md` is the source for the in-app guide at `/guide/` and for the Google Doc and PDF copies.

To rebuild `public/guide/index.html` after editing `guide.md` (needs pandoc and Python with Pillow; pictures already live in `public/guide/img/`):

```
pandoc guide.md -f markdown -t html5 --section-divs --wrap=none -o body.html
python3 build_web.py . ../../public/guide
rm body.html
```

The pictures are drawn copies of the app's screens with made-up people and places, not screenshots of real data.
