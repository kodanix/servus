"""Bounded HTML extraction and local OCR; document content is untrusted data."""

import io
import threading
from codecs import lookup
from email.message import Message

from PIL import Image, ImageOps

from servus.core.config import UserError


def page_text(content, content_type):
    if "html" in content_type:
        from lxml import html

        header = Message()
        header["content-type"] = content_type
        encoding = header.get_content_charset()
        if encoding:
            try:
                lookup(encoding)
            except LookupError:
                encoding = None
        try:
            doc = html.fromstring(content, parser=html.HTMLParser(encoding=encoding, no_network=True))
        except (html.etree.ParserError, LookupError):
            raise UserError("This page did not contain readable HTML. Try the browser tool.") from None
        title = " ".join(doc.xpath("//title/text()"))[:200]
        for node in doc.xpath("//script|//style|//noscript|//svg|//nav|//footer|//form"):
            node.drop_tree()
        text = "\n".join(line.strip() for line in doc.text_content().splitlines() if line.strip())
        return title, text[:18000]
    if content_type.startswith("text/") or "json" in content_type or "xml" in content_type:
        return "Document", content.decode("utf-8", errors="replace")[:18000]
    raise UserError("This URL is not a readable webpage/text document. Use download_file to save it.")


def normalize_image(content):
    if len(content) > 10 * 1024**2:
        raise UserError("Choose an image smaller than 10 MB.")
    try:
        with Image.open(io.BytesIO(content)) as source:
            if source.width * source.height > 24_000_000 or source.format not in {"PNG", "JPEG", "WEBP"}:
                raise ValueError()
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((2560, 2560))
            output = io.BytesIO()
            image.save(output, format="PNG")
            return output.getvalue(), image.size
    except (OSError, ValueError, Image.DecompressionBombError):
        raise UserError("Choose a valid PNG, JPEG or WebP image up to 24 megapixels.") from None


class ImageText:
    def __init__(self):
        self.lock = threading.Lock()
        self.engine = None

    def read(self, content):
        with self.lock:
            if self.engine is None:
                from rapidocr_onnxruntime import RapidOCR

                self.engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)
            result, _ = self.engine(content)
        return "\n".join(row[1] for row in result or [] if row[2] >= 0.5)[:16000]
