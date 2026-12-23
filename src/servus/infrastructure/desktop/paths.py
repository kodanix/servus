"""Native desktop actions kept outside application services and HTTP adapters."""

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

from servus.core.config import UserError


def open_folder(folder: Path):
    if not folder.is_dir():
        raise UserError("This folder has moved or is unavailable.")
    if os.name == "nt":
        os.startfile(folder)
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(folder)])


def open_file(path: Path):
    """Open a document in the person's own program. The caller limits which files may be opened."""
    if not path.is_file():
        raise UserError("This file has moved or was deleted.")
    if os.name == "nt":
        os.startfile(path)
    else:
        subprocess.Popen(["xdg-open", str(path)])


def reveal_file(path: Path):
    """Show the file selected in its folder where the system supports that."""
    if not path.is_file():
        raise UserError("This file has moved or was deleted.")
    if os.name == "nt":
        subprocess.Popen(["explorer", f"/select,{path}"])
    else:
        open_folder(path.parent)


def pick_path(mode: str):
    if not importlib.util.find_spec("tkinter"):
        raise UserError("The folder picker is unavailable. Paste a local path instead.")
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        try:
            result = (
                filedialog.askdirectory(parent=root, title="Choose a folder")
                if mode == "folder"
                else filedialog.askopenfilename(
                    parent=root,
                    title="Choose model weights",
                    filetypes=[("Safetensors", "*.safetensors")],
                )
            )
            return {"path": result or None}
        finally:
            root.destroy()
    except Exception as exc:
        raise UserError("The file picker could not open. Paste the file or folder path instead.") from exc
