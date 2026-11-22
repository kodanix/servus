from servus.core.contracts import HTTP_CONTRACTS


def test_public_response_contracts_are_registered_in_openapi(client):
    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    assert {contract.__name__ for contract in HTTP_CONTRACTS} <= schemas.keys()


def test_project_contract_preserves_extensible_metadata_without_injecting_defaults(client, app):
    response = client.post("/api/projects", json={"name": "Contract fixture"})
    assert response.status_code == 201
    record = response.json()
    record["future_metadata"] = {"version": 2}
    record.pop("favorite_ids", None)
    app.state.store.put("project", record)
    actual = next(item for item in client.get("/api/projects").json() if item["id"] == record["id"])
    assert actual["future_metadata"] == {"version": 2}
    assert "favorite_ids" not in actual
