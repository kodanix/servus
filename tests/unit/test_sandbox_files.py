
import pytest

from servus.core.config import UserError
from servus.infrastructure.filesystem.workspace_files import clean_path, decode_files, encode_files


@pytest.mark.parametrize('name', ['../a', '/a', 'C:/a', 'a\\b', 'file:stream', 'CON', 'a/../b', 'a./b', 'a//b'])
def test_confined_names(name):
    with pytest.raises(UserError):
        clean_path(name)


def test_snapshot_rejects_case_collisions_and_bad_hashes():
    import base64
    rows = [{'path': 'a.txt', 'content': base64.b64encode(b'hello').decode()}]
    assert decode_files(rows)['a.txt'] == b'hello'
    with pytest.raises(UserError):
        decode_files(rows + [{'path': 'A.txt', 'content': ''}])
    with pytest.raises(UserError):
        decode_files([{'path': 'a', 'content': 'not base64!'}])


def test_snapshot_round_trip_and_limits():
    files = {'src/app.py': b'print(42)', 'result.bin': b'\x00\xff'}
    assert decode_files(encode_files(files)) == files
    with pytest.raises(UserError):
        decode_files([{'path': '.servus/control', 'content': ''}])


def test_dependency_cache_rejects_host_hardlinks_before_network(tmp_path):
    import hashlib
    import os

    from servus.infrastructure.containers.dependencies import download_dependencies

    original = tmp_path / "original"
    original.write_bytes(b"owned elsewhere")
    checksum = hashlib.sha256(original.read_bytes()).hexdigest()
    folder = tmp_path / "dependencies"
    folder.mkdir()
    os.link(original, folder / checksum)
    recipe = {"template": "python", "dependencies": [{"filename": "example.whl", "sha256": checksum,
              "url": "https://files.pythonhosted.org/example.whl"}]}
    with pytest.raises(UserError, match="linked"):
        download_dependencies(recipe, folder, None)
    assert original.read_bytes() == b"owned elsewhere"


@pytest.mark.parametrize("endpoint", ["npipe:////remote-host/pipe/docker_engine", "tcp://localhost:2375", "unix://remote/run/docker.sock"])
def test_container_probe_rejects_nonlocal_engine_endpoints(endpoint):
    from servus.infrastructure.containers.engine import ContainerEngine

    engine = object.__new__(ContainerEngine)
    engine.kind = "docker"
    engine.json = lambda args: [{"Endpoints": {"docker": {"Host": endpoint}}}]
    with pytest.raises(UserError, match="local Docker"):
        engine.probe()
