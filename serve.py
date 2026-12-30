#!/usr/bin/env python3
"""Offline viewer. All source processing stays on the device."""
import argparse
import hashlib
import json
import re
import subprocess
import tarfile
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
MANIFEST = json.loads((ROOT / "manifest.json").read_text())
ASSETS = {
    "/": ("index.html", "text/html"),
    "/app.js": ("app.js", "text/javascript"),
    "/style.css": ("style.css", "text/css"),
    "/manifest.json": ("manifest.json", "application/json"),
    "/catalog.tsv": ("catalog.tsv", "text/plain"),
    "/analysis.json": ("analysis.json", "application/json"),
    "/supplement.json": ("supplement.json", "application/json"),
    "/forgejo.json": ("forgejo.json", "application/json"),
}


class Viewer(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
            self.send_error(403)
            return
        url = urlsplit(self.path).path
        try:
            if url in ASSETS:
                file, kind = ASSETS[url]
                self.respond((ROOT / file).read_bytes(), kind)
                return
            match = re.fullmatch(r"/source/([A-Za-z]+\d{5})/(pdf|text|page)/(\d{1,4})", url)
            if not match or match[1] not in MANIFEST:
                self.send_error(404)
                return
            doc, kind, number = match.groups()
            page = int(number)
            if not 1 <= page <= MANIFEST[doc]["pages"]:
                self.send_error(404)
                return
            if kind == "pdf":
                self.respond(self.server.pdf(doc), "application/pdf", f'inline; filename="{doc}.pdf"')
            elif kind == "text":
                text = self.server.text(doc)[page - 1]
                supplementary = ROOT / ".local-ocr" / f"{doc}-{page}.txt"
                if urlsplit(self.path).query == "ocr=1" and supplementary.is_file():
                    extra = supplementary.read_text().strip()
                    if extra:
                        text += f"\n\n--- Дополнительное локальное OCR ---\n{extra}"
                self.respond(text.encode(), "text/plain")
            else:
                self.respond(self.server.image(doc, page), "image/png")
        except (OSError, tarfile.TarError, subprocess.SubprocessError, ValueError, KeyError, IndexError):
            self.send_error(424, "Local archive or Poppler unavailable")

    def respond(self, body, kind, disposition=None):
        self.send_response(200)
        self.send_header("Content-Type", kind if kind in ("application/pdf", "image/png") else f"{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Robots-Tag", "noindex, nofollow")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
        if disposition:
            self.send_header("Content-Disposition", disposition)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass


class Library(ThreadingHTTPServer):
    def __init__(self, source, port):
        self.source = source
        self.pdf = lru_cache(maxsize=6)(self.pdf)
        self.text = lru_cache(maxsize=16)(self.text)
        self.image = lru_cache(maxsize=16)(self.image)
        super().__init__(("127.0.0.1", port), Viewer)

    def pdf(self, doc):
        info = MANIFEST[doc]
        with tarfile.open(self.source / info["archive"]) as archive:
            member = archive.getmember(info["member"])
            if not member.isfile():
                raise ValueError("Not a regular file")
            with archive.extractfile(member) as stream:
                data = stream.read()
        if hashlib.sha256(data).hexdigest() != info["sha256"]:
            raise ValueError("Source checksum differs")
        return data

    def text(self, doc):
        result = subprocess.run(["pdftotext", "-layout", "-", "-"], input=self.pdf(doc),
                                capture_output=True, check=True, timeout=45)
        return result.stdout.decode("utf-8", errors="replace").split("\f")

    def image(self, doc, page):
        return subprocess.run(
            ["pdftoppm", "-f", str(page), "-l", str(page), "-scale-to", "1800",
             "-png", "-singlefile", "-"], input=self.pdf(doc),
            capture_output=True, check=True, timeout=45,
        ).stdout


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path("/storage/emulated/0/Download/exteraGram/files"))
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with Library(args.source, args.port) as server:
        print(f"http://127.0.0.1:{server.server_port}/ — {args.source}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
