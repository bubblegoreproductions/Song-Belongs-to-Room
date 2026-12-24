#!/usr/bin/env python3
"""THE ROOM REMEMBERS - launcher and checks (Python 3 standard library only).

  python3 tools/rr.py serve [--port 8080]      serve the room and Studio on this Mac and your home Wi-Fi
  python3 tools/rr.py --screenshot shot.png     open the room in headless Chrome, save a picture, exit
  python3 tools/rr.py --self-test result.json   play the room with scripted input, save results, exit
  (add --portrait to either check to use an iPhone 12 sized portrait window)
"""
import argparse
import http.server
import json
import os
import shutil
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "google-chrome", "chromium", "chromium-browser",
]


def find_chrome():
    for c in CHROME_CANDIDATES:
        if os.path.isabs(c) and os.path.exists(c):
            return c
        p = shutil.which(c)
        if p:
            return p
    return None


class Handler(http.server.SimpleHTTPRequestHandler):
    result_path = None
    done = None
    root = APP
    export_path = None
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map, **{
        ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
        ".svg": "image/svg+xml", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
    })

    def __init__(self, *a, **k):
        super().__init__(*a, directory=Handler.root, **k)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_POST(self):
        if self.path.startswith("/__export") and Handler.export_path:
            n = int(self.headers.get("Content-Length", "0"))
            with open(Handler.export_path, "wb") as f:
                f.write(self.rfile.read(n))
            self.send_response(204)
            self.end_headers()
            return
        if self.path.startswith("/__selftest") and Handler.result_path:
            n = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(n)
            with open(Handler.result_path, "wb") as f:
                f.write(body)
            self.send_response(204)
            self.end_headers()
            if Handler.done:
                Handler.done.set()
            return
        self.send_response(404)
        self.end_headers()

    def log_message(self, fmt, *args):
        if os.environ.get("RR_VERBOSE"):
            super().log_message(fmt, *args)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def lan_address():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("192.168.1.1", 9))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def serve(port):
    httpd = Server(("0.0.0.0", port), Handler)
    ip = lan_address()
    print("\n  THE ROOM REMEMBERS is running.\n")
    print("  On this Mac:      http://localhost:%d/" % port)
    print("  Artist Studio:    http://localhost:%d/studio.html" % port)
    if ip:
        print("  On your iPhone:   http://%s:%d/   (same Wi-Fi)" % (ip, port))
    print("\n  These addresses are private to this Mac and your home network; they are not public links.")
    print("  Press Control-C to stop.\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")


def start_temp_server():
    httpd = Server(("127.0.0.1", 0), Handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, httpd.server_address[1]


def chrome_args(chrome, profile, size, extra):
    return [chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
            "--no-default-browser-check", "--mute-audio", "--autoplay-policy=no-user-gesture-required",
            "--user-data-dir=" + profile, "--window-size=%d,%d" % size] + extra


def screenshot(out, portrait, page="index.html?screenshot=1", wsize=None):
    chrome = find_chrome()
    if not chrome:
        sys.exit("Google Chrome (or Chromium/Brave/Edge) is needed for --screenshot.")
    out = os.path.abspath(out)
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    size = (390, 844) if portrait else (1280, 800)
    httpd, port = start_temp_server()
    profile = tempfile.mkdtemp(prefix="rr-chrome-")
    try:
        url = "http://127.0.0.1:%d/%s" % (port, page)
        if wsize:
            size = tuple(int(v) for v in wsize.split("x"))
        if portrait:  # Chrome windows cannot be narrower than 500 px, so frame an iPhone-sized view
            size = (500, 860)
            url = "http://127.0.0.1:%d/tools/phone.html" % port
        # about 120 frames at 60 fps, plus time to paint the room and prepare the demo
        args = chrome_args(chrome, profile, size, ["--virtual-time-budget=6000", "--screenshot=" + out, url])
        subprocess.run(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90)
    finally:
        httpd.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    if not os.path.exists(out) or os.path.getsize(out) < 2000:
        sys.exit("No screenshot was produced.")
    print("saved", out)


def run_page(chrome, page, out, size=(1280, 800), timeout=150):
    """Open one page of the currently served folder in headless Chrome and wait for its results."""
    if os.path.exists(out):
        os.remove(out)
    Handler.result_path = out
    Handler.done = threading.Event()
    httpd, port = start_temp_server()
    profile = tempfile.mkdtemp(prefix="rr-chrome-")
    url = "http://127.0.0.1:%d/%s" % (port, page)
    proc = subprocess.Popen(chrome_args(chrome, profile, size, ["--remote-debugging-port=0", url]),
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        ok = Handler.done.wait(timeout)
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
        httpd.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    if ok and os.path.exists(out):
        return json.load(open(out)).get("steps", [])
    return [{"step": "finish", "passed": False, "detail": "%s did not finish within %d s" % (page, timeout)}]


def studio_test(out):
    """Milestone 4: build a room from a folder of many songs, export it, open the export fresh."""
    import zipfile
    chrome = find_chrome()
    if not chrome:
        sys.exit("Google Chrome is needed for --studio-test.")
    out = os.path.abspath(out)
    work = tempfile.mkdtemp(prefix="rr-export-")
    tmp = os.path.join(work, "result.json")
    Handler.export_path = os.path.join(work, "room.zip")
    steps = [dict(s, step="studio " + s["step"]) for s in run_page(chrome, "studio.html?selftest=1", tmp)]
    if os.path.exists(Handler.export_path):
        site = os.path.join(work, "site")
        with zipfile.ZipFile(Handler.export_path) as z:
            names = z.namelist()
            z.extractall(site)
        steps.append({"step": "zip", "passed": "room.json" in names and "index.html" in names,
                      "detail": "exported zip holds %d files: %s" % (len(names), ", ".join(sorted(names)))})
        shutil.copy(os.path.join(APP, "js", "selftest.js"), os.path.join(site, "js", "selftest.js"))
        Handler.root = site
        try:
            steps += [dict(s, step="exported " + s["step"]) for s in run_page(chrome, "index.html?selftest=1", tmp)]
            audio = sorted(n for n in names if n.startswith("audio/"))
            if audio:
                # simulate a missing audio file on the host (inside the temporary copy only)
                os.rename(os.path.join(site, audio[0]), os.path.join(work, "set-aside.bin"))
                steps += [dict(s, step="missing-audio " + s["step"]) for s in run_page(chrome, "index.html?selftest=1&expectMissing=1", tmp)
                          if s["step"] in ("media", "move", "hud")]
        finally:
            Handler.root = APP
    else:
        steps.append({"step": "zip", "passed": False, "detail": "the Studio did not hand over an export"})
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    json.dump({"version": 1, "steps": steps}, open(out, "w"), indent=2)
    for s in steps:
        print(("PASS " if s.get("passed") else "FAIL ") + s["step"] + ": " + s.get("detail", ""))
    sys.exit(0 if all(s.get("passed") for s in steps) else 1)


def self_test(out, portrait):
    chrome = find_chrome()
    out = os.path.abspath(out)
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    if not chrome:
        json.dump({"version": 1, "steps": [{"step": s, "passed": False, "detail": "Google Chrome is needed to run the browser self-test"} for s in ("move", "act", "hud")]}, open(out, "w"), indent=2)
        sys.exit(1)
    if os.path.exists(out):
        os.remove(out)
    Handler.result_path = out
    Handler.done = threading.Event()
    httpd, port = start_temp_server()
    profile = tempfile.mkdtemp(prefix="rr-chrome-")
    size = (390, 844) if portrait else (1280, 800)
    url = "http://127.0.0.1:%d/index.html?selftest=1" % port
    proc = subprocess.Popen(chrome_args(chrome, profile, size, ["--remote-debugging-port=0", url]),
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        ok = Handler.done.wait(150)
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
        httpd.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    if not ok or not os.path.exists(out):
        json.dump({"version": 1, "steps": [{"step": s, "passed": False, "detail": "the self-test did not finish within 150 s"} for s in ("move", "act", "hud")]}, open(out, "w"), indent=2)
        sys.exit(1)
    data = json.load(open(out))
    json.dump(data, open(out, "w"), indent=2)
    failed = [s for s in data.get("steps", []) if not s.get("passed")]
    for s in data.get("steps", []):
        print(("PASS " if s.get("passed") else "FAIL ") + s["step"] + ": " + s.get("detail", ""))
    sys.exit(1 if failed else 0)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", nargs="?", choices=["serve"], help="serve the room")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--screenshot", metavar="FILE.png")
    ap.add_argument("--self-test", dest="self_test", metavar="FILE.json")
    ap.add_argument("--studio-test", dest="studio_test", metavar="FILE.json", help="Studio, export and exported-room checks")
    ap.add_argument("--portrait", action="store_true", help="use an iPhone-sized portrait window")
    ap.add_argument("--page", default="index.html?screenshot=1", help="page to capture with --screenshot")
    ap.add_argument("--size", default=None, help="window size for --screenshot, e.g. 1440x1000")
    a = ap.parse_args()
    if a.screenshot:
        return screenshot(a.screenshot, a.portrait, a.page, a.size)
    if a.self_test:
        return self_test(a.self_test, a.portrait)
    if a.studio_test:
        return studio_test(a.studio_test)
    if a.command == "serve":
        return serve(a.port)
    ap.print_help()


if __name__ == "__main__":
    main()
