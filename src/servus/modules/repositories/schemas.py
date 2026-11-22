from pydantic import Field

from servus.modules.chat.schemas import Strict


class RepositoryImport(Strict):
    project_id: str = Field(min_length=1, max_length=100)
    path: str = Field(min_length=1, max_length=2000)
    name: str = Field(default="Code project", min_length=1, max_length=80)
    template: str = Field(default="python", pattern="^(python|node)$")


class PatchFile(Strict):
    path: str = Field(min_length=1, max_length=240)
    content: str = Field(max_length=512 * 1024)
    expected_sha256: str = Field(pattern="^[a-f0-9]{64}$")


class ProposePatch(Strict):
    title: str = Field(default="Proposed edit", min_length=1, max_length=120)
    files: list[PatchFile] = Field(min_length=1, max_length=30)


class RepositorySource(Strict):
    enabled: bool
    path: str | None = Field(default=None, min_length=1, max_length=2000)
