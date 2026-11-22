import hashlib
import io
import json
import stat
import zipfile

import pytest

from servus.core.config import UserError
from servus.modules.automation.packages.format import decode_package, encode_bundle, validate_package


def recipe():
    return {
        "format": "servus-workflow",
        "format_version": 1,
        "resolution": "locked",
        "workflow": {
            "name": "Portable writing",
            "schema_version": 1,
            "nodes": [
                {"id": "p", "kind": "prompts", "config": {"prompts": ["Hello"]}},
                {"id": "t", "kind": "template", "config": {"template": "Write: {input}"}},
            ],
            "edges": [{"id": "e", "source": "p", "target": "t"}],
        },
        "dependencies": [],
        "bindings_required": {},
        "definitions": [],
        "lock": {"version": 1, "dependencies": [], "files": []},
    }


def test_json_and_bundle_preserve_exact_lock():
    value = recipe()
    plain, files = decode_package(json.dumps(value).encode())
    packed, bundled_files = decode_package(encode_bundle(value, {}))
    assert plain == packed == validate_package(value)
    assert files == bundled_files == {}


@pytest.mark.parametrize(
    "name", ["../escape.py", "C:/escape.py", "files/CON", "files/a:stream", "files/a/../../x"]
)
def test_archive_rejects_unsafe_paths(name):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as z:
        z.writestr("manifest.json", json.dumps(recipe()))
        z.writestr(name, "bad")
    with pytest.raises(UserError):
        decode_package(stream.getvalue())


def test_duplicate_json_keys_and_unknown_versions_rejected():
    with pytest.raises(UserError):
        decode_package(b'{"format":"servus-workflow","format":"other"}')
    value = recipe()
    value["format_version"] = 2
    with pytest.raises(UserError):
        validate_package(value)


def test_package_cannot_supply_credentials_or_host_paths():
    value = recipe()
    value["bindings_required"] = {"target": {"type": "project", "path": "C:/Users/Owner"}}
    with pytest.raises(UserError):
        validate_package(value)


@pytest.mark.parametrize("variant", ["symlink", "duplicate", "nested", "bomb", "undeclared", "hash"])
def test_archive_boundary_rejects_malicious_members(variant):
    value = recipe()
    content = b"hello"
    value["lock"]["files"] = [
        {"name": "files/test.py", "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()}
    ]
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(value))
        if variant == "symlink":
            entry = zipfile.ZipInfo("files/test.py")
            entry.external_attr = (stat.S_IFLNK | 0o777) << 16
            archive.writestr(entry, content)
        elif variant == "duplicate":
            archive.writestr("files/test.py", content)
            archive.writestr("files/TEST.py", content)
        elif variant == "nested":
            archive.writestr("files/nested.zip", content)
        elif variant == "bomb":
            archive.writestr("files/test.py", b"0" * (1024 * 1024))
        elif variant == "undeclared":
            archive.writestr("files/test.py", content)
            archive.writestr("files/extra.py", content)
        else:
            archive.writestr("files/test.py", b"other")
    with pytest.raises(UserError):
        decode_package(stream.getvalue())


def test_optional_metadata_roundtrips_but_never_grants_permissions():
    value = recipe()
    value["metadata"] = {"example.note": {"description": "Future optional annotation"}}
    decoded, _ = decode_package(encode_bundle(value, {}))
    assert decoded["metadata"] == value["metadata"]
    value["metadata"]["example.note"]["enabled"] = True
    with pytest.raises(UserError):
        validate_package(value)
    value = recipe()
    value["dependencies"] = [
        {
            "id": "key",
            "kind": "text_model",
            "source": {"type": "huggingface", "repo": "a/b", "revision": "a" * 40, "token": "sentinel"},
        }
    ]
    with pytest.raises(UserError):
        validate_package(value)
