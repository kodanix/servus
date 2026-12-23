from dataclasses import dataclass

from mcp.server import Server

from servus.app.feature_bindings import bind_workflows, recover_agent_runs
from servus.core.config import Settings
from servus.infrastructure.persistence.store import Store
from servus.modules.assistant.agents import Agents
from servus.modules.assistant.chat_tools import register_chat_tools
from servus.modules.assistant.everyday_tools import register_everyday_tools
from servus.modules.assistant.folder_tools import register_folder_tools
from servus.modules.assistant.image_setup import register_image_setup
from servus.modules.assistant.mcp_server import MCPBoundary, build_mcp
from servus.modules.assistant.memories import Memories
from servus.modules.assistant.runner import AssistantRunner
from servus.modules.assistant.settings import AssistantSettings
from servus.modules.assistant.tools import AppTools
from servus.modules.assistant.web_tools import register_web_tools
from servus.modules.assistant.workspace_tools import register_workspace_tools
from servus.modules.automation.packages.service import WorkflowPackages
from servus.modules.automation.service import Automations
from servus.modules.chat.model_removal import ChatModelRemoval
from servus.modules.chat.residency import ChatResidency
from servus.modules.chat.service import Chats
from servus.modules.connections.mcp_input import MCPInputs
from servus.modules.connections.service import Connections
from servus.modules.dictation.service import Dictation
from servus.modules.documents.service import Documents
from servus.modules.extensions.service import Extensions
from servus.modules.files.service import Files
from servus.modules.folders.service import SharedFolders
from servus.modules.images.outputs import OutputActions
from servus.modules.images.schemas import Delete as DeleteOutputs
from servus.modules.images.service import Generation
from servus.modules.insights.benchmark import HardwareBenchmarks
from servus.modules.insights.hardware import Hardware
from servus.modules.insights.model_benchmark import Benchmarks
from servus.modules.insights.service import Insights
from servus.modules.models.catalog.service import Catalog
from servus.modules.models.image_imports import ModelLibrary
from servus.modules.models.service import ModelImports
from servus.modules.models.text_imports import TextModels
from servus.modules.projects.service import Projects
from servus.modules.providers.service import Providers
from servus.modules.repositories.service import Repositories
from servus.modules.sandboxes.service import Sandboxes
from servus.modules.speaking.service import Speaking
from servus.modules.tasks.service import Tasks
from servus.modules.training.service import Training
from servus.modules.web_access.service import WebAccess
from servus.modules.workspace.service import WorkspaceFiles
from servus.runtime import speech
from servus.runtime.adapters import LocalProcessTextBackend, RemoteImageEngine, RemoteTrainer
from servus.runtime.dictation import DictationRuntime
from servus.runtime.engines.image import ImageEngine
from servus.runtime.jobs import Jobs
from servus.runtime.model_router import ModelRouter
from servus.runtime.recovery import register_retries
from servus.runtime.speech import SpeechRuntime
from servus.runtime.supervisor import ModelRuntime


@dataclass
class Services:
    store: Store
    jobs: Jobs
    library: ModelLibrary
    model_imports: ModelImports
    runtime: ModelRuntime
    engine: ImageEngine | RemoteImageEngine
    training: Training
    automations: Automations
    text_engine: ModelRouter
    text_models: TextModels
    chats: Chats
    hardware: Hardware
    catalog: Catalog
    hardware_benchmarks: HardwareBenchmarks
    insights: Insights
    extensions: Extensions
    assistant_settings: AssistantSettings
    projects: Projects
    generation: Generation
    app_tools: AppTools
    benchmarks: Benchmarks
    workspace_files: WorkspaceFiles
    providers: Providers
    sandboxes: Sandboxes
    agents: Agents
    workflow_packages: WorkflowPackages
    web_access: WebAccess
    dictation: Dictation
    speaking: Speaking
    documents: Documents
    tasks: Tasks
    repositories: Repositories
    folders: SharedFolders
    files: Files
    memories: Memories
    connections: Connections
    mcp_inputs: MCPInputs
    mcp_server: Server
    mcp_app: MCPBoundary


def build_services(settings, engine_factory=ImageEngine):
    settings = settings or Settings()
    settings.prepare()
    store = Store(settings)
    jobs = Jobs(store, recover=False)
    library = ModelLibrary(store)
    dictation = Dictation(store, jobs, library.downloader, DictationRuntime())
    runtime = ModelRuntime(store)
    engine = RemoteImageEngine(runtime) if engine_factory is ImageEngine else engine_factory(store)
    training = Training(store, jobs, engine)
    if engine_factory is ImageEngine:
        training.runner_factory = lambda: RemoteTrainer(runtime)
    automations = Automations(store, jobs, engine)
    providers = Providers(store, jobs)
    sandboxes = Sandboxes(store, jobs)
    text_engine = ModelRouter(store, LocalProcessTextBackend(runtime), providers)
    automations.text_engine = text_engine
    text_models = TextModels(store, library.downloader)
    model_imports = ModelImports(jobs, library, text_models)
    chats = Chats(store, jobs, text_engine)
    chats.residency = ChatResidency(chats, runtime)
    chats.memory_status = runtime.status
    chats.model_removal = ChatModelRemoval(chats, text_models)
    web_access = WebAccess(store, jobs)
    chats.attachments = web_access.attachments
    chats.web_access = web_access
    chats.sandboxes = sandboxes
    hardware = Hardware(store)
    catalog = Catalog(store, jobs, hardware)
    hardware_benchmarks = HardwareBenchmarks(store, jobs, runtime, hardware)
    insights = Insights(store, hardware)
    extensions = Extensions(store, hardware)
    extensions.providers, extensions.sandboxes = providers, sandboxes
    chats.extensions = extensions
    assistant_settings = AssistantSettings(store, hardware)
    projects = Projects(store, jobs)
    documents = Documents(store, jobs)
    tasks = Tasks(store, jobs, text_engine, documents, automations)
    repositories = Repositories(store, sandboxes)
    connections = Connections(store, jobs)
    projects.deletion.before_remove = connections.delete_project
    mcp_inputs = MCPInputs(store, extensions)
    tasks.input_sources.update(repository=repositories.task_input, imap=connections.task_input)
    tasks.input_sources["mcp"] = mcp_inputs.task_input
    chats.documents = documents
    projects.deletion.sandboxes = sandboxes
    generation = Generation(store, jobs, engine)
    app_tools = AppTools(
        store,
        jobs,
        library,
        text_models,
        engine,
        training,
        automations,
        assistant_settings,
        projects=projects,
        generation=generation,
        chats=chats,
        model_imports=model_imports,
    )
    app_tools.insights, app_tools.extensions = insights, extensions
    app_tools.dictation = dictation
    app_tools.providers, app_tools.sandboxes = providers, sandboxes
    register_workspace_tools(app_tools)
    register_web_tools(app_tools, web_access)
    register_everyday_tools(app_tools, documents, tasks, repositories)
    folders = SharedFolders(store, protected=(settings.data_dir, settings.projects_dir))
    register_folder_tools(app_tools, folders)
    register_image_setup(app_tools)
    files, memories = Files(store, dictation), Memories(store)
    chats.files = files
    speaking = Speaking(store, jobs, library.downloader, SpeechRuntime(), files, speech)
    app_tools.speaking = speaking
    catalog.speaking, catalog.dictation = speaking, dictation
    outputs = OutputActions(store, jobs)

    def delete_pictures(project_id, ids):
        for start in range(0, len(ids), 500):
            part = ids[start : start + 500]
            outputs.delete(project_id, DeleteOutputs(ids=part, confirmation=f"DELETE {len(part)}"))

    chats.deletion.pictures = delete_pictures
    register_chat_tools(app_tools, files, memories)
    agents = Agents(store, jobs, text_engine, app_tools, extensions, sandboxes)
    app_tools.agents = agents
    packages = WorkflowPackages(automations, model_imports, extensions=extensions, providers=providers)
    bind_workflows(automations, packages, agents, sandboxes, extensions, projects)
    chats.assistant = AssistantRunner(store, jobs, text_engine, app_tools, chats, memories)
    register_retries(jobs, library, text_models, generation, chats, training, automations, extensions)
    benchmarks = Benchmarks(store, jobs, runtime, text_engine, hardware)
    workspace_files = WorkspaceFiles(store, jobs, runtime, library, text_models, extensions)
    workspace_files.sandboxes = sandboxes
    sandboxes.reconcile()
    recover_agent_runs(store)
    jobs.recover()
    mcp_server, mcp_app = build_mcp(app_tools, assistant_settings)

    return Services(
        store=store,
        jobs=jobs,
        library=library,
        model_imports=model_imports,
        runtime=runtime,
        engine=engine,
        training=training,
        automations=automations,
        text_engine=text_engine,
        text_models=text_models,
        chats=chats,
        hardware=hardware,
        catalog=catalog,
        hardware_benchmarks=hardware_benchmarks,
        insights=insights,
        extensions=extensions,
        assistant_settings=assistant_settings,
        projects=projects,
        generation=generation,
        app_tools=app_tools,
        benchmarks=benchmarks,
        workspace_files=workspace_files,
        providers=providers,
        sandboxes=sandboxes,
        agents=agents,
        workflow_packages=packages,
        web_access=web_access,
        dictation=dictation,
        speaking=speaking,
        documents=documents,
        tasks=tasks,
        repositories=repositories,
        folders=folders,
        files=files,
        memories=memories,
        connections=connections,
        mcp_inputs=mcp_inputs,
        mcp_server=mcp_server,
        mcp_app=mcp_app,
    )
