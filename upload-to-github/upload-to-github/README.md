# FaceSort

Upload a batch of event photos. FaceSort finds every face, groups each person automatically
(no reference photos needed) and gives each person a folder with every photo they appear in.
Guests open one link, type a passcode, and can download their folder — or take a selfie
("Find me") to see only their own photos.

---

## 1. Run it on your computer (Windows)

1. Install **Python 3.12** from https://www.python.org/downloads/ — tick **"Add python.exe to PATH"**.
2. Unzip this folder somewhere (e.g. `Documents\facesort`).
3. Double-click **`start.bat`**.
   The first run installs everything (5–10 min) and downloads the face model (~280 MB) once.
4. Your browser opens **http://127.0.0.1:8000**.
5. Your **owner passcode** is printed in the black window and saved in `data\owner_passcode.txt`.
   Use it to sign in. (To choose your own, set it before starting:
   `set FACESORT_OWNER_PASSCODE=my-long-secret` then run `start.bat`.)

macOS / Linux: run `./start.sh` instead.

### Using it

| You (owner) | Your guests |
|---|---|
| Create an album → you get an 8-character guest passcode | Open the link, type the passcode |
| Drop in your photos, full size, as many as you like (if the connection drops, choose them again: photos already sent are skipped) | See everyone, open any folder, download |
| Fix any mistakes: tap a face → *Not this person* / *It's someone else* / merge suggestions | **Find me**: take a selfie → see and download only their photos |
| Name people; tap the link icon to send someone a private link to *only* their photos — it needs a 6-digit password FaceSort makes automatically (WhatsApp message includes both) | Open their personal link, type the password, see and download their photos |
| **Download all folders** → `Sorted_Photos/<Name>/…` ZIP | |

Every album deletes its photos and face data automatically after the number of days you choose (default 30).
You can delete an album at any time in its settings (gear icon).

---

## 2. Put it online (so a link works on any phone)

### Option A — today, free, from your own computer (one double-click)
Good for events; your laptop must stay on and connected while people use it.

1. Start FaceSort as usual (`start.bat`).
2. Double-click **`go_online.bat`**. The first time it downloads the free Cloudflare connector (about 60 MB).
3. It shows a link like `https://some-words.trycloudflare.com` and copies it for you.
   Send that link + the album passcode. Personal links you send from a person's page use this address
   automatically and come with their own password.
4. Closing that window takes the site offline. The link changes each time you run it.

### Option B — always on, on a Hetzner server (recommended for big events)
Step-by-step guide: **`deploy/HETZNER.md`**. In short: create a server, paste
`deploy/cloud-config.yaml` into its *Cloud config* box, wait about 10 minutes, open the
address it gives you. HTTPS, firewall, automatic security updates and restarts are set up for you.

---

## Giving and removing access

| To… | Do this |
|---|---|
| Let helpers see the album (and fix names if you allow it) | Send them the album link + passcode |
| Remove all helpers at once | Album settings → **Remove everyone's access** (new passcode; old one stops working immediately) |
| Send one person only their photos | Their page → **Send link** (link + 6-digit password) |
| Stop one personal link | Their page → **Make a new link** (the old link dies) |
| Remove everything | Album settings → **Delete album** |

Security built in: passwords are tried at most 10 times per 10 minutes per visitor, and a personal
link locks for 30 minutes after 10 wrong passwords from anywhere; cookies are HTTPS-only and
can't be read by scripts; strict browser security headers; requests from other websites are refused.

---

## 3. Accuracy — how it works and how to get the best results

* **Model:** InsightFace `buffalo_l` — RetinaFace (SCRFD-10G) detector + ArcFace ResNet-50 trained on WebFace600K.
  It's the strongest free face-recognition model pack you can download.
* **Small faces:** each photo is scanned at two sizes (640 and 1280) so people at the back of group photos are found.
* **Better fingerprints:** every face is also read mirrored and the two are averaged.
* **Safe grouping rules:** the same person can never appear twice in one photo; the clearest faces start each group;
  blurry or side-on faces need a stronger match; doubtful faces go to *Unclear faces* instead of a wrong folder.
* **Your corrections are permanent:** a face you move or mark "not them" is never moved back automatically.
* **Tests run while building:** 65 photos / 161 faces / 9 people → 9 groups, 0 wrong; 12 large 4000×2600 group
  photos with 70–140 px faces, blurred and compressed → every face found, grouped correctly.
  Your real photos will be harder (lighting, angles, sunglasses, children, look-alike relatives) —
  spend two minutes on the review screen before sharing.

**Speed:** roughly 1–3 s per photo on a modern laptop (more faces = slower). 1,000 photos ≈ 20–45 min.
On a bigger server FaceSort uses every core automatically (several photos at once).
You can close the page; processing continues. For speed over accuracy set `FACESORT_DET_SIZES=640`.

### Tuning (environment variables)
| Variable | Default | Meaning |
|---|---|---|
| `FACESORT_OWNER_PASSCODE` | random | Owner sign-in code |
| `FACESORT_RETENTION_DAYS` | 30 | Default auto-delete for new albums |
| `FACESORT_ASSIGN_SIM` | 0.42 | How similar a face must be to join a person (higher = stricter, more splits) |
| `FACESORT_MERGE_SIM` | 0.50 | When two groups are merged automatically |
| `FACESORT_SUGGEST_SIM` | 0.34 | "May be the same person" suggestions |
| `FACESORT_DET_SIZES` | 640,1280 | Detector scan sizes |
| `FACESORT_MIN_FACE_PX` | 28 | Ignore faces smaller than this |
| `FACESORT_DATA` | ./data | Where photos and the database live |

---

## 4. Important: licence and privacy

* **Non-commercial only.** InsightFace's code is MIT, but its pretrained models (including `buffalo_l`)
  are licensed for **non-commercial research use only**. Using FaceSort for free for your own events is fine;
  charging for it requires a commercially licensed model (contact InsightFace or swap the model).
* **Faces are sensitive personal data.** Tell guests their photos are processed with face recognition,
  remove anyone who asks, keep the auto-delete on, and check your country's data-protection law before
  offering this as a public service.
* **Security:** passcode attempts are rate-limited, sessions are signed cookies, and private person links are
  unguessable random tokens. Always use HTTPS when online (both options above provide it).
  Anyone who has an album passcode can see every photo in that album, and anyone with a person link can see
  that person's photos — share them only with the right people.

## Files
```
app.py       web server + API
engine.py    face detection, fingerprints, grouping
worker.py    background processing, auto-delete
db.py        SQLite database
static/      the website (HTML, CSS, JS — no build step)
```
