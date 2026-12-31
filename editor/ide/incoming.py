"""Finish rejected local uploads without losing the HTTP response."""
from contextlib import contextmanager, suppress
from time import monotonic


class Incoming:
    """Consume exactly one known-length body. Never read into the next request."""

    def __init__(self, source, length):
        self.source = source
        self.left = length

    def read(self, count):
        """Return at most the requested number of bytes from this body."""
        chunk = self.source.read(min(count, self.left))
        self.left -= len(chunk)
        return chunk

    def discard(self, connection):
        """Allow a local client still sending data to finish before closing.

        The caller releases project write access first. Bound the entire wait,
        including a client that stopped writing after sending a partial file.
        """
        if self.left <= 0:
            return
        timeout = connection.gettimeout()
        deadline = monotonic() + 2
        try:
            while self.left:
                remaining = deadline - monotonic()
                if remaining <= 0:
                    break
                connection.settimeout(remaining)
                chunk = self.source.read1(min(262144, self.left))
                if not chunk:
                    break
                self.left -= len(chunk)
        finally:
            connection.settimeout(timeout)


@contextmanager
def incoming(handler, length, limit):
    """Drain the unread tail only for requests within the endpoint size limit."""
    body = Incoming(handler.rfile, length)
    try:
        yield body
    except Exception:
        if 0 < length <= limit:
            with suppress(OSError):
                body.discard(handler.connection)
        raise
