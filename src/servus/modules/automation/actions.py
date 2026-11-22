from servus.core.config import UserError
from servus.modules.models.grouping import clean_names, organize
from servus.modules.models.labels import annotate


def matches(record, config):
    for field in ("family", "kind", "source"):
        if config[field] and record.get(field) != config[field]:
            return False
    tag = config["tag"].strip().casefold()
    return not tag or any(label["name"].casefold() == tag for label in record.get("labels", []))


def transform(record, kind, config):
    if kind == "labels":
        return annotate(record)
    if kind == "groups":
        return organize({**record, "group_dimensions": list(dict.fromkeys(config["dimensions"]))})
    if kind == "tag":
        names = clean_names([*record.get("custom_labels", []), *config["labels"]], limit=1000)
        if len(names) > 24:
            raise UserError(
                f"{record['name']} would have more than 24 custom labels. Remove some before adding more."
            )
        return annotate({**record, "custom_labels": names})
    if kind == "collection":
        names = clean_names([*record.get("collections", []), config["name"]], limit=1000)
        if len(names) > 24:
            raise UserError(f"{record['name']} would belong to more than 24 custom collections.")
        return organize({**record, "collections": names})
    return record
