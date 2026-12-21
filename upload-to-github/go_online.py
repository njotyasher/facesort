"""Put FaceSort online with a free Cloudflare Quick Tunnel.

Run by go_online.bat. FaceSort itself must already be running (start.bat).
Keeps running until you close the window; the link stops working when it closes.
"""
import os
import re
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = Path(os.getenv("FACESORT_DATA", HERE / "data"))
URL_FILE = DATA / "public_url.txt"
EXE = HERE / ("cloudflared.exe" if os.name == "nt" else "cloudflared")
DOWNLOAD = ("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
            if os.name == "nt" else
            "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64")


def say(msg=""):
    print(msg, flush=True)


def facesort_running() -> bool:
    try:
        urllib.request.urlopen("http://127.0.0.1:8000/api/health", timeout=3)
        return True
    except Exception:
        return False


def download() -> None:
    say("  Downloading the Cloudflare connector (about 60 MB, only the first time)...")
    tmp = EXE.with_suffix(".part")

    last = [-1]

    def hook(n, size, total):
        if total > 0:
            pct = min(100, n * size * 100 // total)
            if pct != last[0]:
                last[0] = pct
                print(f"\r  {pct:3d}%", end="", flush=True)

    urllib.request.urlretrieve(DOWNLOAD, tmp, hook)
    tmp.replace(EXE)
    if os.name != "nt":
        EXE.chmod(0o755)
    say("\n  Done.")


def main() -> int:
    say()
    if not facesort_running():
        say("  FaceSort is not running yet.")
        say("  First double-click start.bat, wait until it says 'FaceSort is running',")
        say("  then double-click go_online.bat again.")
        return 1
    if not EXE.exists():
        try:
            download()
        except Exception as e:
            say(f"\n  Could not download the connector: {e}")
            say("  Check your internet connection and try again.")
            return 1

    say("  Connecting to the internet... (10-20 seconds)")
    proc = subprocess.Popen([str(EXE), "tunnel", "--no-autoupdate", "--url", "http://localhost:8000"],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    url = None
    try:
        for line in proc.stdout:
            if url is None:
                m = re.search(r"https://(?!api\.)[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com", line)
                if m:
                    url = m.group(0)
                    DATA.mkdir(parents=True, exist_ok=True)
                    URL_FILE.write_text(url)
                    time.sleep(4)  # give the new address a moment to work everywhere
                    say()
                    say("  " + "=" * 62)
                    say("   FaceSort is ONLINE. Send people this link:")
                    say()
                    say(f"     {url}")
                    say()
                    say("   Keep BOTH black windows open and the laptop awake.")
                    say("   Closing this window takes the site offline.")
                    say("   The link changes every time you run go_online again.")
                    say("  " + "=" * 62)
                    if os.name == "nt":
                        subprocess.run("clip", input=url, text=True, shell=True)
                        say("   (The link is copied - you can paste it in WhatsApp.)")
                    webbrowser.open(url)
            elif " ERR " in line:
                say("  " + line.strip()[:200])
        if url is None:
            say("\n  Could not get an online link. Check the internet connection and try again.")
        return proc.wait()
    except KeyboardInterrupt:
        proc.terminate()
        return 0
    finally:
        try:
            URL_FILE.unlink()
        except FileNotFoundError:
            pass
        say("\n  FaceSort is offline now.")


if __name__ == "__main__":
    sys.exit(main())
