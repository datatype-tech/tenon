"""Run the Tenon local co-op movement server."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import signal
import sys
import threading
import time
from urllib.parse import urlsplit

if __package__ in (None, ""):
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from network.rooms import RATE, Rejected, Rooms


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    # Flush a tiny snapshot body immediately after its headers, including
    # on the second and subsequent requests of a persistent connection.
    disable_nagle_algorithm = True

    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def log_message(self, *args):
        pass

    def reply(self, status, data):
        blob = json.dumps(data, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(blob)))
        if getattr(self, "origin", None):
            self.send_header("Access-Control-Allow-Origin", self.origin)
            self.send_header("Vary", "Origin")
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(blob)

    def do_POST(self):
        self.origin = None
        try:
            if self.path != "/room":
                raise Rejected(404, "unknown endpoint")
            origin = self.headers.get("Origin")
            if origin is not None:
                if origin not in self.server.origins:
                    raise Rejected(403, "unknown game origin")
                self.origin = origin
            length = self.headers.get("Content-Length", "")
            if self.headers.get("Transfer-Encoding") or not length.isdigit() or len(length) > 5:
                raise Rejected(411, "expected a length")
            if not 1 <= int(length) <= 8192:
                raise Rejected(413, "message too large")
            raw = self.rfile.read(int(length))
            data = json.loads(raw.decode("utf-8"))
            tick = int((time.monotonic() - self.server.started) * RATE)
            self.reply(200, self.server.rooms.exchange(data, tick))
        except Rejected as error:
            self.close_connection = True
            self.reply(error.status, {"error": str(error)})
        except (ValueError, UnicodeError, RecursionError):
            self.close_connection = True
            self.reply(400, {"error": "invalid JSON"})


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, origins, record=None):
        self.slots = threading.BoundedSemaphore(64)
        self.origins = frozenset(origins)
        self.rooms = Rooms(record)
        self.stopping = False
        self.started = time.monotonic()
        super().__init__(address, Handler)

    def stop(self, *_):
        self.stopping = True

    def server_close(self):
        self.rooms.close()
        super().server_close()

    def service_actions(self):
        with self.rooms.lock:
            self.rooms.advance(int((time.monotonic() - self.started) * RATE))
        if self.stopping:
            raise KeyboardInterrupt

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        import sys
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, client_address)


def main():
    if sys.argv[1:2] == ["history"]:
        from network.room_report import main as history
        return history(sys.argv[2:])
    parser = argparse.ArgumentParser(prog="tenon room", description=__doc__)
    parser.add_argument("--port", default=27810, type=int, help="use 0 to allocate an unused local port")
    parser.add_argument("--listen", default="127.0.0.1", help="IPv4 address of the game server")
    parser.add_argument("--origin", action="append", default=[], help="allowed Web game origin, repeatable")
    parser.add_argument("--records", help="append anonymous summaries of closed rounds to a SQLite file")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("port outside 0..65535")
    for value in args.origin:
        parsed = urlsplit(value)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or value != f"{parsed.scheme}://{parsed.netloc}":
            parser.error("expected an origin such as http://127.0.0.1:8080")
    archive = None
    if args.records:
        import sqlite3
        from network.room_archive import Archive
        try:
            archive = Archive(args.records)
        except (ValueError, OSError, sqlite3.Error) as error:
            parser.error(str(error))
    try:
        with Server((args.listen, args.port), args.origin, archive.append if archive else None) as server:
            signal.signal(signal.SIGTERM, server.stop)
            signal.signal(signal.SIGINT, server.stop)
            print(f"Tenon room | {RATE} Hz | http://{args.listen}:{server.server_port}/room", flush=True)
            server.serve_forever(1 / RATE)
    except KeyboardInterrupt:
        pass
    except OSError as error:
        parser.error(str(error))
    finally:
        if archive:
            try:
                archive.close()
            except OSError as error:
                parser.error(str(error))


if __name__ == "__main__":
    main()
