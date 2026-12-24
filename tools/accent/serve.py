"""A practice page on this computer. Recordings are checked in memory and never saved or sent.

python -m tools.accent.serve [--likeness likeness.npz --model folder_of_the_speech_model]
"""

import argparse
import io
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import librosa

from . import pitch
from .align import RATE, SilentRecording
from .check import HERE, check

PORT = 8765
LIMIT = 10_000_000
LOCAL = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}
_likeness = None


class Handler(BaseHTTPRequestHandler):
    def reply(self, status: int, kind: str, body: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def fail(self, status: int, message: str) -> None:
        self.reply(status, "application/json", json.dumps({"error": message}).encode())

    def do_GET(self) -> None:
        files = {"/": ("page.html", "text/html; charset=utf-8"), "/sentences.json": ("sentences.json", "application/json")}
        found = files.get(urlsplit(self.path).path)
        if self.headers.get("Host") not in LOCAL or not found:
            return self.fail(404, "Not found")
        self.reply(200, found[1], (HERE / found[0]).read_bytes())

    def do_POST(self) -> None:
        url = urlsplit(self.path)
        origin = urlsplit(self.headers.get("Origin", "")).netloc
        if self.headers.get("Host") not in LOCAL or origin not in LOCAL or url.path != "/check":
            return self.fail(404, "Not found")
        size = int(self.headers.get("Content-Length", 0))
        wanted = parse_qs(url.query).get("id", [""])[0]
        sentence = next((s for s in json.loads((HERE / "sentences.json").read_text()) if s["id"] == wanted), None)
        if not sentence or not 0 < size <= LIMIT:
            return self.fail(400, "Unknown sentence or recording too long")
        audio, _ = librosa.load(io.BytesIO(self.rfile.read(size)), sr=RATE, mono=True)
        try:
            result = check(audio, sentence["text"], sentence.get("accents"))
        except SilentRecording:
            return self.fail(422, "I couldn't hear the whole sentence. Check the microphone and try again.")
        except (ValueError, RuntimeError):
            return self.fail(422, "I couldn't match that recording to the sentence. Try again.")
        result["sounds"] = _likeness(audio, pitch.track(audio)) if _likeness else None
        self.reply(200, "application/json", json.dumps(result).encode())

    def log_message(self, *_: object) -> None:
        pass


def main() -> None:
    global _likeness
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--likeness", type=Path)
    parser.add_argument("--model")
    options = parser.parse_args()
    if options.likeness and options.model:
        from .likeness import Likeness

        _likeness = Likeness(options.likeness, options.model)
    print(f"Open http://localhost:{PORT}")
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
