"""Application operations for manually curated model organization."""

from servus.modules.models.grouping import clean_names
from servus.modules.models.labels import annotate


def organize_model(store, model_id, labels, collections):
    with store.transaction():
        model = store.get("model", model_id)
        model.update(custom_labels=clean_names(labels), collections=clean_names(collections))
        return store.put("model", annotate(model))
