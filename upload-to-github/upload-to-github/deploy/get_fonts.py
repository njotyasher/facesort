"""Download the site's fonts (SIL Open Font License) from the official npm registry,
check each file's fingerprint, and put them in static/fonts. Used when building the server."""
import hashlib, io, pathlib, sys, tarfile, urllib.request

VERSION = "5.3.1"
PACKAGES = ["poppins", "caveat", "dm-serif-display"]
EXPECTED = {
    "caveat-latin-600-normal.woff2": "d51e2283010e661d9f3dafdc9ff4b82b2ebcb2f7aa43ca48a105f5f68d46cc32",
    "dm-serif-display-latin-400-italic.woff2": "ed8b291611e32fa2d2900488dd48fc95faf0957b2ef7ddf1527e8d21dd9cf2df",
    "dm-serif-display-latin-400-normal.woff2": "fdf61e20fd2c0108e0ea28da4daca0035205b4b7fc031a3974b865b704de160a",
    "poppins-latin-400-normal.woff2": "7d93459d86585bfcdbb7e0376056226adb25821ee54b96236fe2123e9560929f",
    "poppins-latin-500-normal.woff2": "cd36de204aca2d5fa263a731f7c20009b5e3d754ba1f1e03c33e93a48f3e7446",
    "poppins-latin-600-normal.woff2": "f4e80d9dfd374d02989b87a27b5ed4cb78fbb177c27f1478e9a8b0afb7513149",
    "poppins-latin-700-normal.woff2": "9338e65fc077355c7a87ae0d64cc101e23b9bf8ad78ae65f0f319c857311b526",
}

dest = pathlib.Path(__file__).resolve().parent.parent / "static" / "fonts"
dest.mkdir(parents=True, exist_ok=True)
if all((dest / n).exists() for n in EXPECTED):
    sys.exit(0)
for pkg in PACKAGES:
    url = f"https://registry.npmjs.org/@fontsource/{pkg}/-/{pkg}-{VERSION}.tgz"
    data = urllib.request.urlopen(url, timeout=60).read()
    with tarfile.open(fileobj=io.BytesIO(data)) as tf:
        for m in tf.getmembers():
            name = m.name.rsplit("/", 1)[-1]
            if name in EXPECTED:
                blob = tf.extractfile(m).read()
                if hashlib.sha256(blob).hexdigest() != EXPECTED[name]:
                    sys.exit(f"font {name} does not match, stopping")
                (dest / name).write_bytes(blob)
missing = [n for n in EXPECTED if not (dest / n).exists()]
if missing:
    sys.exit(f"missing fonts: {missing}")
print("fonts ready")
