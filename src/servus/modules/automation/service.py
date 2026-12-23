"""Previewable local workflows, serialized through the existing model worker."""

import copy
import hashlib
import json
import logging
import time
from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace

from pydantic import ValidationError

from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.modules.automation.actions import matches, transform
from servus.modules.automation.graph import TITLES, compile_graph, union
from servus.modules.automation.nodes import NodeState, execute_node
from servus.modules.automation.schemas import CONFIGS, Workflow
from servus.modules.images.service import Generation

logger = logging.getLogger(__name__)


class Automations:
    def __init__(self, store, jobs, engine, text_engine=None):
        self.store, self.jobs, self.engine = store, jobs, engine
        self.generation = Generation(store, jobs, engine)
        self.text_engine = text_engine
        self.run_agent = None
        self.execute_workspace = None
        self.validate_agent = None
        self.validate_workspace = None
        self.validate_prepared = None
        self.environments = None
        self.root = store.settings.data_dir / "automations"
        (self.root / "workflows").mkdir(parents=True, exist_ok=True)

    def save(self, workflow, workflow_id=None):
        # Draft graphs may be disconnected, but their settings must still be safe to edit.
        ids = {node.id for node in workflow.nodes}
        if len(ids) != len(workflow.nodes):
            raise UserError("Each step needs a unique ID.")
        if len({edge.id for edge in workflow.edges}) != len(workflow.edges):
            raise UserError("Each arrow needs a unique ID.")
        if any(edge.source not in ids or edge.target not in ids for edge in workflow.edges):
            raise UserError("An arrow points to a step that no longer exists.")
        for node in workflow.nodes:
            try:
                CONFIGS[node.kind].model_validate(node.config)
            except ValidationError as exc:
                raise UserError(f"{TITLES[node.kind]}: {exc.errors()[0]['msg']}") from exc
        with (
            self.jobs.lock,
            self.environments.lock if self.environments else nullcontext(),
            self.store.transaction(flush=True),
        ):
            previous = self.store.get("workflow", workflow_id) if workflow_id else {}
            record = {
                **workflow.model_dump(),
                "id": workflow_id or uid(),
                "created_at": previous.get("created_at", now()),
                "updated_at": now(),
                "archived": False,
            }
            for key in ("package_id", "package_digest"):
                if key in previous:
                    record[key] = previous[key]
            if self.environments:
                record = self.environments.bind(record, previous)
            return self.store.persist("workflow", record, self.root / "workflows" / f"{record['id']}.json")

    def archive(self, workflow_id):
        with self.jobs.lock, self.store.lock:
            record = self.store.get("workflow", workflow_id)
            record.update(archived=True, updated_at=now())
            return self.store.persist("workflow", record, self.root / "workflows" / f"{record['id']}.json")

    def definition(self, record):
        return Workflow.model_validate({key: record[key] for key in Workflow.model_fields if key in record})

    def generation_config(self, config):
        if not config["project_id"] or not config["model_id"]:
            raise UserError("Generate images: choose a project and a base model.")
        return self.generation.check(
            config["project_id"],
            SimpleNamespace(model_id=config["model_id"], lora_id=config.get("lora_id")),
            require_files=True,
        )

    def preview(self, workflow):
        ordered, incoming, config = compile_graph(workflow)
        virtual = {model["id"]: copy.deepcopy(model) for model in self.store.list("model")}
        outputs, steps, projects = {}, [], set()
        image_count = 0
        text_count = 0
        file_count = 0
        touched = set()
        source_ids = []
        for node in ordered:
            settings = config[node.id]
            values = (
                [value for parent in incoming[node.id] for value in outputs[parent]]
                if node.kind in {"generate", "template", "text", "save_text", "agent", "workspace"}
                else union(outputs[parent] for parent in incoming[node.id])
            )
            if node.kind == "models":
                values = settings["ids"] or list(virtual)
                if any(value not in virtual for value in values):
                    raise UserError("A selected model is no longer in the library.")
                source_ids = values
            elif node.kind == "prompts":
                values = settings["prompts"]
                if not values:
                    raise UserError("Add at least one prompt to Prompt list.")
            elif node.kind == "filter":
                values = [value for value in values if matches(virtual[value], settings)]
            elif node.kind in {"labels", "groups", "tag", "collection"}:
                if node.kind == "tag" and not settings["labels"]:
                    raise UserError("Add labels: enter at least one label.")
                if node.kind == "collection" and not settings["name"].strip():
                    raise UserError("Add to collection: enter a collection name.")
                for value in values:
                    virtual[value] = transform(virtual[value], node.kind, settings)
                    touched.add(value)
            elif node.kind == "generate":
                project = self.generation_config(settings)
                projects.add(project["id"])
                count = len(values) * settings["count"]
                image_count += count
                values = [f"preview:{node.id}:{index}" for index in range(count)]
            elif node.kind == "template":
                values = [settings["template"].replace("{input}", value) for value in values]
                if any(len(v) > 8000 for v in values):
                    raise UserError(
                        "A rendered prompt exceeds 8,000 characters. Shorten the template or input."
                    )
            elif node.kind == "text":
                self.text_model(settings)
                text_count += len(values)
                values = [f"Text result {i + 1}" for i in range(len(values))]
            elif node.kind == "save_text":
                project = self.text_project(settings)
                projects.add(project["id"])
                file_count += len(values)
            elif node.kind in {"agent", "workspace"}:
                callback = self.run_agent if node.kind == "agent" else self.execute_workspace
                if callback is None:
                    raise UserError("This workspace has no executor for that step yet.")
                key = "agent_id" if node.kind == "agent" else "workspace_id"
                if not settings.get(key):
                    raise UserError("Choose an agent or workspace for this step.")
                validator = self.validate_agent if node.kind == "agent" else self.validate_workspace
                if validator:
                    validator(settings)
                if settings.get("project_id"):
                    projects.add(self.text_project(settings)["id"])
                text_count += len(values)
                values = [f"Result {i + 1}" for i in range(len(values))]
            steps.append({"id": node.id, "title": TITLES[node.kind], "count": len(values), "kind": node.kind})
            outputs[node.id] = values
        if image_count > 40:
            raise UserError(
                "This beta supports at most 40 generated images per run. Reduce prompts, image counts or branches."
            )
        if text_count > 40 or file_count > 80:
            raise UserError("Keep an automation to at most 40 text replies and 80 text files.")
        if len(projects) > 1:
            raise UserError("Use the same project in every generation and save step in this beta.")
        groups = {}
        for model_id in touched:
            for group in virtual[model_id].get("auto_groups", []):
                groups.setdefault(group["id"], {**group, "count": 0})["count"] += 1
        return {
            "valid": True,
            "steps": steps,
            "model_count": len(touched),
            "image_count": image_count,
            "text_count": text_count,
            "file_count": file_count,
            "groups": list(groups.values()),
            "source_model_ids": source_ids,
            "project_id": next(iter(projects), None),
            "note": "Models are organized through metadata; weight files stay in place."
            if source_ids or ordered[0].kind == "models"
            else "Generated files are saved in the selected project. Text steps use isolated prompts without Assistant tools or shared chats.",
        }

    def text_model(self, config):
        if (
            config.get("context_mode", "auto") == "manual"
            and config["max_tokens"] > config["context_window"] - 256
        ):
            raise UserError("Choose a larger context window or a shorter reply length for the text step.")
        if self.text_engine and hasattr(self.text_engine, "resolve"):
            model = self.text_engine.resolve(config.get("model_id"), config.get("model_ref"))
            if config.get("context_mode") == "manual":
                from servus.modules.chat.memory import model_limits

                if config["context_window"] > model_limits(model)[0]:
                    raise UserError("The automation context exceeds this model's declared limit.")
            return model
        if not config["model_id"]:
            raise UserError("Write with a model: choose an installed text model.")
        model = self.store.get("text_model", config["model_id"])
        if not Path(model["path"]).exists():
            raise UserError("The selected text model folder is unavailable.")
        return model

    def text_project(self, config):
        if not config["project_id"]:
            raise UserError("Save text to project: choose a project.")
        project = self.store.get("project", config["project_id"])
        if project.get("archived") or not Path(project["folder"]).is_dir():
            raise UserError("Restore the selected project before saving text.")
        return project

    def save_result(self, run_id, node_id, index, text, filename="result", **metadata):
        with self.store.lock:
            run = self.store.get("automation_run", run_id)
            attempt = next(
                (step.get("attempt_id", "initial") for step in run["steps"] if step["id"] == node_id),
                "initial",
            )
            path = Path(run["folder"]) / "text" / node_id / attempt / f"{filename}-{index + 1:03d}.md"
            result = {"node_id": node_id, "index": index, "content": text, "path": str(path), **metadata}
            run["text_results"] = [*run.get("text_results", []), result]
            self.store.persist_documents(
                "automation_run", run, [(path, text), (Path(run["folder"]) / "run.json", run)]
            )
        return result

    def update(self, run_id, **changes):
        with self.store.lock:
            record = self.store.get("automation_run", run_id)
            record.update(changes, updated_at=now())
            return self.store.persist("automation_run", record, Path(record["folder"]) / "run.json")

    def get_run(self, run_id):
        # A poll must not overwrite a newer worker update with an older step list.
        with self.jobs.lock, self.store.lock:
            record = self.store.get("automation_run", run_id)
            if record["status"] in {"queued", "running"}:
                job = self.jobs.outcome(record.get("job_id"))
                if job["status"] in {"failed", "cancelled", "outcome_unknown"}:
                    uncertain = any(
                        step.get("status") == "running"
                        and (
                            step.get("kind") == "agent"
                            or (
                                step.get("job_id")
                                and self.jobs.outcome(step["job_id"])["status"] == "outcome_unknown"
                            )
                        )
                        for step in record["steps"]
                    )
                    if uncertain:
                        job = {
                            **job,
                            "status": "outcome_unknown",
                            "message": "An interrupted external step may have completed. Review its provider or workspace result before starting another run.",
                        }
                    states = [
                        {**step, "status": "skipped" if step["status"] == "pending" else job["status"]}
                        if step["status"] in {"running", "pending"}
                        else step
                        for step in record["steps"]
                    ]
                    record = self.update(
                        run_id, status=job["status"], message=job["message"], steps=states, finished_at=now()
                    )
            return record

    def runs(self, workflow_id=None):
        records = [
            self.get_run(item["id"])
            for item in self.store.list("automation_run")
            if not workflow_id or item["workflow_id"] == workflow_id
        ]
        return sorted(records, key=lambda item: item["created_at"], reverse=True)[:50]

    def start(self, workflow_id, snapshot=None, source_ids=None):
        with self.jobs.lock:
            record = self.store.get("workflow", workflow_id)
            if record.get("archived"):
                raise UserError("This automation is archived. Create a new copy to run it.")
            if self.validate_prepared:
                self.validate_prepared(record)
            workflow = Workflow.model_validate(snapshot) if snapshot else self.definition(record)
            if record.get("environment_binding"):
                with self.environments.lock:
                    bound = self.environments.bind({**workflow.model_dump(), "id": record["id"]}, record)
                    workflow = self.definition(bound)
            plan = self.preview(workflow)
            if record.get("environment_binding"):
                plan["project_id"] = record["environment_binding"]["project_id"]
            if source_ids is not None:
                for model_id in source_ids:
                    self.store.get("model", model_id)
                plan["source_model_ids"] = source_ids
            run_id = uid()
            project_id = plan["project_id"]
            root = (
                Path(self.store.get("project", project_id)["folder"]) / "automations"
                if project_id
                else self.root / "runs"
            )
            folder = root / run_id
            folder.mkdir(parents=True)
            run = {
                "id": run_id,
                "workflow_id": workflow_id,
                "name": workflow.name,
                "project_id": project_id,
                "environment_binding": record.get("environment_binding"),
                "workflow": workflow.model_dump(),
                "source_model_ids": plan["source_model_ids"],
                "folder": str(folder),
                "created_at": now(),
                "status": "queued",
                "progress": 0,
                "message": "Waiting to start the automation",
                "output_ids": [],
                "model_ids": [],
                "text_results": [],
                "artifacts": [],
                "node_outputs": {},
                "package_digest": record.get("package_digest"),
                "steps": [{**step, "status": "pending"} for step in plan["steps"]],
            }
            self.store.persist_documents(
                "automation_run",
                run,
                [
                    (folder / "workflow.json", workflow.model_dump()),
                    (folder / "run.json", run),
                ],
            )
            try:
                job = self.jobs.submit(
                    "automation",
                    workflow.name,
                    lambda context: self.execute(run_id, context),
                    project_id,
                    lane="workflow",
                    payload={
                        "workflow_id": workflow_id,
                        "run_id": run_id,
                        "workflow": workflow.model_dump(),
                        "source_model_ids": plan["source_model_ids"],
                    },
                )
            except UserError as exc:
                self.update(run_id, status="failed", message=str(exc), finished_at=now())
                raise
            return self.update(run_id, job_id=job["id"])

    def resume(self, run_id):
        """Manual retry keeps completed node checkpoints and refuses uncertain external effects."""
        with self.jobs.lock:
            run = self.get_run(run_id)
            if run["status"] == "outcome_unknown":
                raise UserError(
                    "This run has an unknown external outcome. Review the provider or workspace before making a new run; it cannot be resumed automatically."
                )
            if run["status"] not in {"failed", "cancelled"} or "node_outputs" not in run:
                raise UserError("Only a stopped or failed run with saved checkpoints can be resumed.")
            if any(
                step.get("kind") == "agent" and step["status"] not in {"completed", "pending", "skipped"}
                for step in run["steps"]
            ):
                raise UserError(
                    "Review this agent's completed actions before starting a new run. A partial agent task cannot be replayed safely."
                )
            run = self._recover_child_checkpoints(run)
            workflow = self.store.get("workflow", run["workflow_id"])
            if workflow.get("archived"):
                raise UserError("This automation is archived.")
            if self.validate_prepared:
                self.validate_prepared(workflow)
            self.preview(Workflow.model_validate(run["workflow"]))
            steps = [
                {**step, "status": "completed" if step["status"] == "completed" else "pending"}
                for step in run["steps"]
            ]
            job = self.jobs.submit(
                "automation",
                run["name"],
                lambda context: self.execute(run_id, context),
                run.get("project_id"),
                lane="workflow",
                payload={
                    "run_id": run_id,
                    "workflow_id": run["workflow_id"],
                    "workflow": run["workflow"],
                    "source_model_ids": run["source_model_ids"],
                },
            )
            return self.update(
                run_id, status="queued", steps=steps, job_id=job["id"], message="Resuming unfinished steps"
            )

    def _recover_child_checkpoints(self, run):
        outputs = copy.deepcopy(run["node_outputs"])
        steps = copy.deepcopy(run["steps"])
        children = [
            job for job in self.store.list("job") if (job.get("payload") or {}).get("run_id") == run["id"]
        ]
        for step in steps:
            if step["status"] == "completed":
                continue
            if not step.get("job_id"):
                matches = [
                    job
                    for job in children
                    if (job.get("payload") or {}).get("attempt_id") == step.get("attempt_id")
                    and (job.get("payload") or {}).get("node_id") == step["id"]
                ]
                if len(matches) > 1:
                    raise UserError(
                        "Multiple children exist for this attempt. Review their results before making a new run."
                    )
                if not matches:
                    continue
                step["job_id"] = matches[0]["id"]
            child = self.store.get("job", step["job_id"])
            external = child.get("lane") in {"provider", "container"}
            if child["status"] in {"queued", "running", "reconciling", "outcome_unknown"}:
                raise UserError(
                    "A previous child task is still running or has an unknown outcome. Review it before retrying this automation."
                )
            if child["status"] == "completed":
                payload = child.get("payload", {})
                values = child.get("result", {}).get("values")
                expected = {
                    "run_id": run["id"],
                    "node_id": step["id"],
                    "attempt_id": step.get("attempt_id"),
                    "input_hash": step.get("input_hash"),
                }
                if any(payload.get(key) != value for key, value in expected.items()) or not isinstance(
                    values, list
                ):
                    raise UserError(
                        "A completed child has no matching saved checkpoint. Review its result before making a new run."
                    )
                outputs[step["id"]] = values
                step.update(
                    status="completed", count=len(values), finished_at=child.get("finished_at", now())
                )
            elif external and any(
                result.get("node_id") == step["id"]
                for result in [*run.get("text_results", []), *run.get("artifacts", [])]
            ):
                raise UserError(
                    "This external step has partial saved results. Review them before making a new run; retry would repeat its completed work."
                )
        return self.update(run["id"], node_outputs=outputs, steps=steps)

    def execute(self, run_id, context):
        run = self.update(run_id, status="running", job_id=context.record["id"], started_at=now())
        workflow = Workflow.model_validate(run["workflow"])
        ordered, incoming, config = compile_graph(workflow)
        steps = copy.deepcopy(run["steps"])
        outputs = copy.deepcopy(run.get("node_outputs", {}))
        image_ids, model_ids = list(run.get("output_ids", [])), list(run.get("model_ids", []))
        index = 0
        try:
            if self.validate_prepared:
                self.validate_prepared(self.store.get("workflow", run["workflow_id"]), context)
            for index, node in enumerate(ordered):
                context.check()
                if steps[index]["status"] == "completed" and node.id in outputs:
                    continue
                steps[index].update(status="running")
                self.update(run_id, steps=steps, active_node=node.id, message=TITLES[node.kind])
                context.update(100 * index / len(ordered), TITLES[node.kind])
                settings = config[node.id]
                values = (
                    [value for parent in incoming[node.id] for value in outputs[parent]]
                    if node.kind in {"generate", "template", "text", "save_text", "agent", "workspace"}
                    else union(outputs[parent] for parent in incoming[node.id])
                )
                input_hash = hashlib.sha256(
                    json.dumps([settings, values], sort_keys=True).encode()
                ).hexdigest()
                steps[index].update(attempt_id=uid(), input_hash=input_hash, started_at=now())
                self.update(run_id, steps=steps)

                def work(child_context, n=node, options=settings, inputs=values, i=index):
                    return {
                        "values": execute_node(
                            n,
                            options,
                            inputs,
                            NodeState(self, run, child_context, i, len(ordered), image_ids, model_ids),
                        )
                    }

                if node.kind in {"generate", "text", "workspace"}:
                    lane = "container" if node.kind == "workspace" else "compute"
                    if node.kind == "text" and self.text_model(settings).get("execution") == "provider":
                        lane = "provider"
                    with self.jobs.child_scope(context.record["id"]):
                        child = self.jobs.submit(
                            "workflow-node",
                            TITLES[node.kind],
                            work,
                            run.get("project_id"),
                            lane=lane,
                            payload={
                                "run_id": run_id,
                                "node_id": node.id,
                                "attempt_id": steps[index]["attempt_id"],
                                "input_hash": input_hash,
                            },
                        )
                    steps[index]["job_id"] = child["id"]
                    self.update(run_id, steps=steps)
                    values = self.wait_child(child["id"], context)["values"]
                else:
                    values = work(context)["values"]
                outputs[node.id] = values
                steps[index].update(status="completed", count=len(values), finished_at=now())
                self.update(
                    run_id,
                    steps=steps,
                    output_ids=image_ids,
                    model_ids=model_ids,
                    node_outputs=outputs,
                    progress=round(100 * (index + 1) / len(ordered)),
                )
            context.check()
            self.update(
                run_id,
                status="completed",
                progress=100,
                active_node=None,
                finished_at=now(),
                message="Automation completed",
            )
            return {
                "automation_run_id": run_id,
                "output_ids": image_ids,
                "model_ids": model_ids,
                "text_count": len(self.store.get("automation_run", run_id).get("text_results", [])),
            }
        except Exception as exc:
            cancelled = isinstance(exc, Cancelled)
            status = (
                "cancelled"
                if cancelled
                else "outcome_unknown"
                if isinstance(exc, OutcomeUnknown)
                else "failed"
            )
            message = (
                "Stopped. Completed changes, images and text files are kept."
                if cancelled
                else str(exc)
                if isinstance(exc, UserError)
                else "This automation could not finish. Details are in data/servus.log."
            )
            if not cancelled:
                logger.exception("Automation %s failed", run_id)
            for step in steps:
                if step["status"] == "running":
                    step["status"] = status
                elif step["status"] == "pending":
                    step["status"] = "skipped"
            self.update(
                run_id,
                status=status,
                steps=steps,
                output_ids=image_ids,
                model_ids=model_ids,
                message=message,
                finished_at=now(),
                active_node=None,
            )
            if cancelled or isinstance(exc, OutcomeUnknown):
                raise
            raise UserError(message) from exc

    def cancel(self, run_id):
        run = self.get_run(run_id)
        if run["status"] not in {"queued", "running"}:
            raise UserError("This automation has already finished.")
        return self.jobs.cancel(run["job_id"])

    def wait_child(self, job_id, context):
        """Wait outside the child's executor; cancellation reaches the owned child."""
        deadline = time.monotonic() + 3600
        try:
            while time.monotonic() < deadline:
                context.check()
                job = self.store.get("job", job_id)
                if job["status"] == "completed":
                    return job.get("result", {})
                if job["status"] == "outcome_unknown":
                    raise OutcomeUnknown(
                        job.get(
                            "message", "The operation may have completed. Inspect its result before retrying."
                        )
                    )
                if job["status"] in {"failed", "cancelled"}:
                    if job["status"] == "cancelled":
                        raise Cancelled()
                    raise UserError(job.get("message", "An automation step failed."))
                time.sleep(0.05)
            raise UserError("The automation step exceeded its wait limit.")
        except (Cancelled, UserError):
            self.jobs.cancel(job_id)
            raise
