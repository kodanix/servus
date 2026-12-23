"""Current weather and a short forecast from Open-Meteo, which needs no account or key."""

import json
from urllib.parse import quote, urlencode

from servus.core.config import UserError
from servus.infrastructure.web.search import fetched

SKY = {
    0: "clear sky", 1: "mostly clear", 2: "partly cloudy", 3: "cloudy", 45: "fog", 48: "freezing fog",
    51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
    61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
    71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light showers", 81: "showers",
    82: "heavy showers", 85: "snow showers", 86: "heavy snow showers", 95: "thunderstorm",
    96: "thunderstorm with hail", 99: "thunderstorm with hail",
}  # fmt: skip


def second_source(client, place):
    """wttr.in, for when the first service is busy or blocked."""
    data = json.loads(fetched(client, f"https://wttr.in/{quote(place)}?format=j1"))
    now, spot = data["current_condition"][0], data["nearest_area"][0]
    return {
        "place": ", ".join((spot["areaName"][0]["value"], spot["country"][0]["value"])),
        "now": {
            "sky": now["weatherDesc"][0]["value"].strip().lower(),
            "celsius": float(now["temp_C"]),
            "feels_like": float(now["FeelsLikeC"]),
            "wind_kmh": float(now["windspeedKmph"]),
        },
        "days": [
            {
                "date": day["date"],
                "sky": day["hourly"][4]["weatherDesc"][0]["value"].strip().lower(),
                "low": float(day["mintempC"]),
                "high": float(day["maxtempC"]),
                "rain_chance_percent": max(int(hour["chanceofrain"]) for hour in day["hourly"]),
            }
            for day in data["weather"]
        ],
        "source": "wttr.in",
    }


def weather(client, place, days=5):
    try:
        return first_source(client, place, days)
    except NoPlace:
        raise UserError(f"No place called “{place}” was found. Use the name of a town.") from None
    except Exception:
        try:
            return second_source(client, place)
        except Exception:
            raise UserError("The weather services did not answer. Check the internet connection.") from None


class NoPlace(Exception):
    pass


def first_source(client, place, days):
    found = json.loads(
        fetched(
            client,
            "https://geocoding-api.open-meteo.com/v1/search?" + urlencode({"name": place, "count": 1}),
        )
    ).get("results")
    if not found and "," in place:
        return first_source(client, place.split(",")[0].strip(), days)
    if not found:
        raise NoPlace
    spot = found[0]
    data = json.loads(
        fetched(
            client,
            "https://api.open-meteo.com/v1/forecast?"
            + urlencode(
                {
                    "latitude": spot["latitude"],
                    "longitude": spot["longitude"],
                    "timezone": "auto",
                    "forecast_days": days,
                    "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
                    "daily": "weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max",
                }
            ),
        )
    )
    now, daily = data["current"], data["daily"]
    return {
        "place": ", ".join(filter(None, (spot["name"], spot.get("country")))),
        "now": {
            "sky": SKY.get(now["weather_code"], "unknown"),
            "celsius": now["temperature_2m"],
            "feels_like": now["apparent_temperature"],
            "wind_kmh": now["wind_speed_10m"],
        },
        "days": [
            {
                "date": daily["time"][i],
                "sky": SKY.get(daily["weather_code"][i], "unknown"),
                "low": daily["temperature_2m_min"][i],
                "high": daily["temperature_2m_max"][i],
                "rain_chance_percent": daily["precipitation_probability_max"][i],
            }
            for i in range(len(daily["time"]))
        ],
        "source": "open-meteo.com",
    }
