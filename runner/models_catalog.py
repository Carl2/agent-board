"""Read the OpenCode V2 model catalog for the agent configuration editor.

Each cost is a list of price tiers in USD per million tokens, or None when
unavailable. The first tier is the base price; later tiers can specify a
context threshold. A zero price is not the same as an unavailable price.
"""
import json
import subprocess


def parse(output):
    """Convert the /api/model response to the small public catalog shape."""
    data = json.loads(output)
    if not isinstance(data, dict) or not isinstance(data.get("data"), list):
        raise ValueError("unexpected model catalog response")
    models = []
    for model in data["data"]:
        if not isinstance(model, dict):
            raise ValueError("invalid model catalog entry")
        provider, model_id = model.get("providerID"), model.get("id")
        if not isinstance(provider, str) or not provider or not isinstance(model_id, str) or not model_id:
            raise ValueError("model catalog entry has no provider or id")
        # Non-chat models cannot be used for agent runs. Some custom chat
        # models omit type, and must remain selectable.
        if model.get("type") not in (None, "chat"):
            continue
        cost = model.get("cost")
        models.append({"id": f"{provider}/{model_id}", "provider": provider,
                       "name": model.get("name") or model_id,
                       "cost": cost if cost else None})
    return sorted(models, key=lambda model: model["id"])


def listing():
    """Return catalog or an error and an empty list for the free-text fallback."""
    try:
        proc = subprocess.run(["opencode", "api", "get", "/api/model"], capture_output=True,
                              text=True, timeout=8, check=True)
        models = parse(proc.stdout)
        if not models:
            raise ValueError("model catalog is empty")
        return {"ok": True, "models": models}
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        # Do not echo CLI output: it can include server configuration or secrets.
        return {"ok": False, "models": [], "error": f"Model catalog unavailable: {type(exc).__name__}"}
