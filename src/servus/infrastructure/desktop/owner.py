import os
import threading
import time

import psutil

# Longer than an orderly stop needs. After that, holding on to the memory helps nobody.
PATIENCE = 30


def close_with_owner(pid, shutdown, patience=PATIENCE):
    """Stop the workspace when the desktop app that started it is gone.

    The app normally asks for this itself. After a crash or a forced end it cannot, and the
    workspace would keep running unseen with a model in memory.
    """

    def watch():
        try:
            psutil.Process(pid).wait()
        except psutil.NoSuchProcess:
            pass
        shutdown()
        time.sleep(patience)
        os._exit(1)

    thread = threading.Thread(target=watch, name="desktop-owner", daemon=True)
    thread.start()
    return thread
