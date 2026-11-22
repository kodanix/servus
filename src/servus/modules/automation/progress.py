"""Map model progress into its owning workflow node."""

from servus.modules.automation.graph import union


class GenerationContext:
    """Map diffusion progress into its node, retaining every completed output."""

    def __init__(
        self,
        service,
        run_id,
        context,
        node_index,
        node_count,
        prompt_index,
        prompt_count,
        output_ids,
        provenance,
    ):
        self.service, self.run_id, self.context = service, run_id, context
        self.node_index, self.node_count = node_index, node_count
        self.prompt_index, self.prompt_count = prompt_index, prompt_count
        self.output_ids = output_ids
        self.provenance = provenance

    @property
    def record(self):
        return self.context.record

    def check(self):
        self.context.check()

    def update(self, progress, message, **changes):
        self.output_ids[:] = union([self.output_ids, changes.get("output_ids", [])])
        overall = (
            100
            * (self.node_index + (self.prompt_index + progress / 100) / max(self.prompt_count, 1))
            / self.node_count
        )
        self.service.update(
            self.run_id, progress=round(overall, 1), message=message, output_ids=self.output_ids
        )
        self.context.update(overall, message, output_ids=self.output_ids)
