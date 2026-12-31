"""Run an editor server and make local same-origin test requests."""
from contextlib import closing, contextmanager
import http.client
import json
import os
import selectors
import signal
import subprocess
from urllib.parse import urlsplit

from common import EXE


def client(url):
    peer = urlsplit(url)

    def request(path, data=None, status=200, headers=None, raw=False, timeout=60):
        with closing(http.client.HTTPConnection(peer.netloc, timeout=timeout)) as conn:
            options = {"Origin": "http://" + peer.netloc, "Content-Type": "application/json", **(headers or {})}
            if data is None:
                conn.request("GET", path, headers=options)
            else:
                conn.request("POST", path, data if isinstance(data, bytes) else json.dumps(data), options)
            reply = conn.getresponse()
            body = reply.read()
            assert reply.status == status, (reply.status, path, body[:420])
            return body if raw else json.loads(body)
    request.url = url
    return request


@contextmanager
def live(*args):
    proc = subprocess.Popen([EXE, *args], stdout=subprocess.PIPE, text=True, start_new_session=True)
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(proc.stdout, selectors.EVENT_READ)
            assert selector.select(timeout=30)
        line = proc.stdout.readline()
        assert "http://127.0.0.1:" in line, line
        yield client(line.split()[-1])
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGINT)
        proc.wait(timeout=12)
