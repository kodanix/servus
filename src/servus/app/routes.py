from servus.app.change_routes import change_router
from servus.app.everyday_routes import everyday_router
from servus.app.system_routes import system_router
from servus.modules.assistant.agent_routes import agents_router
from servus.modules.assistant.routes import assistant_router, memory_router
from servus.modules.automation.packages.routes import package_router
from servus.modules.automation.routes import automation_router
from servus.modules.chat.profile_routes import profiles_router
from servus.modules.chat.profiles import Profiles
from servus.modules.chat.routes import text_router
from servus.modules.connections.routes import connections_router
from servus.modules.dictation.routes import dictation_router
from servus.modules.documents.routes import document_router
from servus.modules.extensions.routes import extensions_router
from servus.modules.files.routes import files_router
from servus.modules.folders.routes import folder_router
from servus.modules.images.output_routes import output_actions_router
from servus.modules.images.repository import ImageRepository
from servus.modules.images.routes import images_router
from servus.modules.insights.routes import insights_router
from servus.modules.models.catalog.routes import catalog_router
from servus.modules.models.removal import ImageModelRemoval
from servus.modules.models.routes import models_router
from servus.modules.onboarding.routes import onboarding_router
from servus.modules.onboarding.service import Onboarding
from servus.modules.projects.routes import projects_router
from servus.modules.providers.routes import providers_router
from servus.modules.repositories.routes import repository_router
from servus.modules.sandboxes.routes import sandbox_router
from servus.modules.speaking.routes import speaking_router
from servus.modules.tasks.routes import task_router
from servus.modules.training.routes import training_router
from servus.modules.web_access.routes import web_router
from servus.modules.workspace.routes import operations_router
from servus.runtime.routes import jobs_router


def register_routes(app, services):
    app.include_router(change_router(services.store))
    app.include_router(everyday_router(services.store, services.chats, services.mcp_inputs))
    app.include_router(dictation_router(services.dictation))
    app.include_router(speaking_router(services.speaking))
    app.include_router(document_router(services.documents))
    app.include_router(task_router(services.tasks))
    app.include_router(repository_router(services.repositories))
    app.include_router(folder_router(services.folders))
    app.include_router(files_router(services.files))
    app.include_router(memory_router(services.memories))
    app.include_router(connections_router(services.connections))
    app.include_router(
        onboarding_router(
            Onboarding(
                services.store,
                services.jobs,
                services.hardware,
                services.text_models,
                services.text_engine,
                services.extensions,
            )
        )
    )
    app.include_router(web_router(services.web_access))
    app.include_router(providers_router(services.providers))
    app.include_router(sandbox_router(services.sandboxes))
    app.include_router(agents_router(services.agents))
    app.include_router(package_router(services.workflow_packages))
    app.include_router(system_router(services.store))
    app.include_router(projects_router(services.projects))
    app.include_router(images_router(services.generation, ImageRepository(services.store)))
    app.include_router(
        models_router(
            services.store,
            services.library,
            services.model_imports,
            ImageModelRemoval(
                services.store, services.jobs, services.library, services.engine, services.runtime.status
            ),
        )
    )
    app.include_router(jobs_router(services.store, services.jobs))
    app.include_router(output_actions_router(services.store, services.jobs))
    app.include_router(training_router(services.training))
    app.include_router(automation_router(services.automations))
    app.include_router(text_router(services.chats, services.text_models, services.model_imports))
    app.include_router(profiles_router(Profiles(services.store, services.chats, services.extensions)))
    app.include_router(
        operations_router(
            services.store,
            services.jobs,
            services.runtime,
            services.benchmarks,
            services.workspace_files,
            services.chats.residency,
            services.chats,
            services.text_models,
        )
    )
    app.include_router(
        assistant_router(
            services.app_tools,
            services.assistant_settings,
            services.text_models,
            services.jobs,
            services.extensions,
        )
    )
    app.include_router(insights_router(services.insights, services.hardware, services.hardware_benchmarks))
    app.include_router(catalog_router(services.catalog, services.model_imports))
    app.include_router(extensions_router(services.extensions))
