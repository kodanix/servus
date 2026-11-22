"""Bounded output for short, noninteractive local process inspections."""

import subprocess
import threading
import time

from servus.core.config import UserError


def bounded_output(arguments, *, env, timeout=15, limit=128 * 1024):
    process = subprocess.Popen(
        arguments,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=env,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    output, errors = bytearray(), bytearray()
    overflow, error_overflow = threading.Event(), threading.Event()

    def drain(stream, buffer, maximum, exceeded):
        try:
            while chunk := stream.read(8192):
                remaining = maximum - len(buffer)
                buffer.extend(chunk[:remaining])
                if len(chunk) > remaining:
                    exceeded.set()
                    try:
                        process.kill()
                    except OSError:
                        pass
                    break
        finally:
            stream.close()

    readers = [
        threading.Thread(target=drain, args=(process.stdout, output, limit, overflow), daemon=True),
        threading.Thread(target=drain, args=(process.stderr, errors, 65536, error_overflow), daemon=True),
    ]
    for reader in readers:
        reader.start()
    deadline = time.monotonic() + timeout
    try:
        while process.poll() is None:
            if time.monotonic() >= deadline:
                raise UserError("The local inspection exceeded its time limit.")
            time.sleep(0.02)
    finally:
        if process.poll() is None:
            process.kill()
        process.wait(timeout=5)
        for reader in readers:
            reader.join(timeout=3)
    if error_overflow.is_set():
        raise UserError("The local inspection returned too much error output.")
    if any(reader.is_alive() for reader in readers):
        raise UserError("The local inspection did not close its output streams.")
    return process.returncode, bytes(output), overflow.is_set()
