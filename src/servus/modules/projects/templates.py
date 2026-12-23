"""Built-in project layouts; choosing a template never starts external work."""

from servus.core.config import UserError
from servus.core.contracts import ProjectFolder, ProjectTemplateResponse
from servus.core.project_templates import ProjectTemplateID

TEMPLATES = (
    ProjectTemplateResponse(
        id="text-to-image",
        title="Text to image",
        description="Turn a prompt into images, with your settings saved alongside them.",
        setup_note="Choose an installed image model in the studio, or add one from Models.",
        model_task="text-to-image",
        folders=[ProjectFolder(path="outputs", description="Generated images and their settings")],
        steps=[
            "Choose an image model.",
            "Describe your image and adjust its settings.",
            "Generate and save the results here.",
        ],
    ),
    ProjectTemplateResponse(
        id="speech-to-text",
        title="Speech to text",
        description="Organize recordings and transcripts in a dedicated audio project.",
        setup_required=True,
        setup_note="Built-in transcription is not available yet. This template prepares folders only. "
        "To transcribe now, configure your own compatible speech model, audio dependencies and script in a container workspace.",
        model_task="automatic-speech-recognition",
        folders=[
            ProjectFolder(path="inputs/audio", description="Source recordings"),
            ProjectFolder(path="outputs/transcripts", description="Transcripts and subtitle files"),
        ],
        steps=[
            "Keep your source recordings in inputs/audio.",
            "Set up a speech-to-text runner and its model in Workspace; this is a manual setup.",
            "Keep finished transcripts or subtitles in outputs/transcripts.",
        ],
    ),
    ProjectTemplateResponse(
        id="text-to-speech",
        title="Text to speech",
        description="Keep scripts and spoken audio together, ready for a voice automation.",
        setup_required=True,
        setup_note="Built-in speech generation is not available yet. This template prepares folders only. "
        "To create audio now, configure your own compatible voice model, audio dependencies and script in a container workspace.",
        model_task="text-to-speech",
        folders=[
            ProjectFolder(path="inputs/scripts", description="Scripts and pronunciation notes"),
            ProjectFolder(path="outputs/audio", description="Finished speech and voice takes"),
        ],
        steps=[
            "Keep the text you want to narrate in inputs/scripts.",
            "Set up a text-to-speech runner and its model in Workspace; this is a manual setup.",
            "Keep finished recordings in outputs/audio.",
        ],
    ),
    ProjectTemplateResponse(
        id="custom",
        title="Custom",
        description="Start with a blank project and choose the tools that fit your idea.",
        setup_note="Use the image studio, add a code workspace, or connect this project to an automation.",
        folders=[
            ProjectFolder(path="inputs", description="Source files and reference material"),
            ProjectFolder(path="outputs", description="Finished work"),
        ],
        steps=[
            "Describe what you want to make in the project brief.",
            "Choose a tool below to get started.",
            "Keep source files and results in this project.",
        ],
    ),
)


def get_template(template_id: ProjectTemplateID) -> ProjectTemplateResponse:
    for template in TEMPLATES:
        if template.id == template_id:
            return template
    raise UserError("Choose one of the available project templates.")
